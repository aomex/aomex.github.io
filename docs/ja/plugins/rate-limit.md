---
outline: deep
---

# リクエストレート制限

時間窓内でクライアント識別子ごとにカウントし、超過時 **429**。インターフェースの刷りやバーストを抑える。

**IP / 接続単位のサイト全体制限は本番では Nginx を優先**（`limit_req_zone` / `limit_req` など）：リクエストが Node に入る前に遮断し、複数レプリカでも先に Redis は不要。`@aomex/rate-limit` が向くのは **ユーザー / API Key など業務キー**、ログイン SMS などルート単位の締め、またはローカルにプロキシが無いときの暫定対策。

既定は**プロセス内メモリ**カウント——単機なら足りる。複数レプリカでアプリ内カウントが必須なら Redis に換える。そうしないと合計上限はだいたい `limit × インスタンス数`。

```bash
pnpm add @aomex/rate-limit
# 複数インスタンスでアプリ内共有カウントが必須なら：
pnpm add @aomex/rate-limit-redis-store
```

## サイト全体に載せる

エッジで既に IP 制限しているなら、アプリでサイト全体 `rateLimit()` を重ねない。業務キーやローカル直結では `rateLimit()` を mount の手前に。窓内超過はその場で **429**。各 action で数えなくてよい。

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:7]
    rateLimit({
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
  limit: 100,
  window: 60_000,
  headers: false, // [!code highlight]
});
```

## Key / ユーザー単位、ヘルスチェック除外

既定 `id` は `ctx.request.ip`。API Key やログインユーザーでバケット分けするなら `id` を自前で。`false` を返すとそのリクエストはカウントしない（ヘルスチェックでよく使う）。社内をまとめてスキップは `allowList`；特定 IP / プローブを直ちに遮断は **`denyList`**（ヒット時 **403**、カウント窓は通らない）。

```typescript
rateLimit({
  // [!code focus:18]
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

router.post('/login', {
  mount: [
    rateLimit({ limit: 10, window: 60_000 }), // [!code highlight]
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    /* ... */
  },
});
```

## 本番・複数レプリカ：Redis

複数 Pod で既定メモリ store のままだと各インスタンスが別カウントし、合計クォータが倍になる。共有カウントは `@aomex/rate-limit-redis-store`。

構築時は `RedisOptions`（`host` / `port` など。型は本パッケージから）だけ渡す。既存 `Redis` インスタンスは渡さない。`ioredis` は同梱。別途依存は不要。store は内部で `lazyConnect`。`rateLimit()` が [`registerLifecycle`](/ja/core/service#ライフサイクルフック) 経由でプロセス側の接続／切断を扱う。

```typescript
import { RateLimitRedisStore } from '@aomex/rate-limit-redis-store';

rateLimit({
  store: new RateLimitRedisStore({
    // [!code highlight]
    host: '127.0.0.1',
    port: 6379,
  }),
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

既定メモリ store は `@aomex/rate-limit/memory` から明示 import も可。シャットダウン時にプロセス内カウントをクリア。自前ストアはパッケージ内 `RateLimitStore` のアトミック `getAndSet` を実装。DB 接続が要るときは `onInit` / `onDestroy` を上書き（`rateLimit()` が自動登録）。署名は型定義どおり。

::: tip
本番で Nginx があるとき：**優先**して `limit_req` 等で IP / 接続制限。アプリ層はログイン、SMS、Key 単位クォータに。ゲートウェイと同じ厳しい IP 上限を重ねて誤爆しない。
:::

## 次のステップ

- ハニーポット / エラー累計 / IP ブロック：[悪用対策](/ja/plugins/abuse)
- WebSocket 入站メッセージ制限：[レート制限（WebSocket）](/ja/websocket/rate-limit)
- 実 IP（制限キー）：[Web アプリ入口](/ja/web/) の proxyIP
- 認証の次元：[Auth](/ja/plugins/auth)
- エラー形：[エラー形式](/ja/web/errors)