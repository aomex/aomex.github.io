---
outline: deep
---

# リクエストレート制限

時間窓内でクライアント識別子ごとにカウントし、超過時 **429**。インターフェースの刷りやバーストを抑える。

**IP / 接続単位のサイト全体制限は本番では Nginx を優先**（`limit_req_zone` / `limit_req` など）：リクエストが Node に入る前に遮断し、複数レプリカでも先に Redis は不要。`@aomex/rate-limit` が向くのは **ユーザー / API Key など業務キー**、ログイン SMS などルート単位の締め、またはローカルにプロキシが無いときの暫定対策。

カウントは必須の [`Caching`](/ja/core/cache) 上（スライディング窓はアトミックなソート済み集合）。ローカルは memory；複数レプリカでは Redis を載せた同じ `Caching` を共有しないと、合計上限はだいたい `limit × インスタンス数` になります。

```bash
pnpm add @aomex/rate-limit
```

## サイト全体に載せる

エッジで既に IP 制限しているなら、アプリでサイト全体 `rateLimit()` を重ねない必要はありません。業務キーやローカル直結では `rateLimit()` を mount の手前に。窓内超過はその場で **429**。各 action で数えなくてよい。

`store` は**必須**——コンポジションルートの [`Caching`](/ja/core/cache) を渡す（ローカル memory / 本番 Redis はルート側で決める）：

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:8]
  mount: [
    rateLimit({
      store: cache,
      limit: 100,
      window: 60_000, // [!code highlight]
    }),
    routers('./src/routers'),
  ],
});
```

`window` はカウント窓（ミリ秒、または `'1 hour'`、`'30s'` など。既定 1 時間）。`limit` は窓内許可数（既定 2500）。未設定なら「IP 単位・1 時間 2500 回」——ローカル直結では緩めにし、自分をロックアウトしない。

通常の WebMiddleware。超過時は HTTP エラー **429**。応答に既定で `X-RateLimit-*` ヘッダ。クライアントに上限詳細を見せたくないとき：

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: 60_000,
  headers: false, // [!code highlight]
});
```

## Key / ユーザー単位、ヘルスチェック除外

既定 `id` は `ctx.request.ip`。API Key やログインユーザーでバケット分けするなら `id` を自前で。`false` を返すとそのリクエストはカウントしない（ヘルスチェックでよく使う）。社内をまとめてスキップは `allowList`；特定 IP / プローブを直ちに遮断は **`denyList`**（ヒット時 **403**、カウント窓は通らない）。

```typescript
rateLimit({
  // [!code focus:19]
  store: cache,
  limit: 60,
  window: 60_000,
  id: (ctx) => {
    if (ctx.request.pathname === '/health') {
      return false;
    }
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string') {
      return key;
    }
    return ctx.request.ip;
  },
  allowList: (ctx) => {
    return ctx.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.request.ip === '203.0.113.9';
  },
});
```

IP だけの制限では NAT 裏のオフィスが 1 キーになり誤爆しやすい。ログインや SMS はユーザーまたは API Key が向く。サイト全体が厳しすぎるときはホットルートだけ mount に載せるのが一般的。

## 単一ルートだけ制限

ログインや認証コードはサイト全体上限が緩すぎることが多い。そのルートの mount に `rateLimit()` を `body()` と並べる。

```typescript
import { body } from '@aomex/web';
import { rule } from '@aomex/common';
import { cache } from '@/services/cache.service';

router.post('/login', {
  mount: [
    rateLimit({
      store: cache,
      limit: 10,
      window: 60_000,
    }), // [!code highlight]
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    /* ... */
  },
});
```

パスワード撞庫はアカウント単位の試行回数＋冷却向き。→ [試行回数制限](/ja/web/security/attempt-limit)。

## 本番・複数レプリカ：共有 Caching

複数 Pod がそれぞれ memory のままだと合計クォータが倍になる。コンポジションルートで Redis を載せた同じ [`Caching`](/ja/core/cache) を `store` に——Session / Abuse / OTP と共用で構いません。レート制限のキープレフィックスは `aomex-rate-limit:…` で、他業務キーと混ざりません。

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { cache } from '@/services/cache.service';

rateLimit({
  store: cache, // [!code highlight]
  limit: 500,
  window: 3_600_000,
  id: (ctx) => {
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string') {
      return key;
    }
    return ctx.request.ip;
  },
});
```

ローカルはコンポジションルートで memory アダプタ、複数レプリカは Redis。

::: tip
本番で Nginx があるとき：**優先**して `limit_req` 等で IP / 接続制限。アプリ層はログイン、SMS、Key 単位クォータに。ゲートウェイと同じ厳しい IP 上限を重ねて誤爆しない。
:::

## 次のステップ

- ログインパスワード撞庫の冷却：[試行回数制限](/ja/web/security/attempt-limit)
- 業務期間クォータ：[期間業務クォータ](/ja/web/security/quota)
- ハニーポット / エラー累計 / IP ブロック：[悪用対策](/ja/web/security/abuse)
- WebSocket 入站メッセージ制限：[レート制限（WebSocket）](/ja/websocket/rate-limit)
- 共有ストレージ：[キャッシュ](/ja/core/cache)
- 実 IP（制限キー）：[Web アプリ入口](/ja/web/) の proxyIP
- 認証の次元：[Auth](/ja/web/auth/)
- エラー形：[エラー形式](/ja/web/errors)
