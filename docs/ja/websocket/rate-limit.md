---
outline: deep
---

# レート制限

接続数ではなく**各入站メッセージ**を制限する——誰かが `send` を連打しているとき。`@aomex/rate-limit/websocket` の `websocketRateLimit()` を `channels()` の**前**に：超過時は `event: 'error'` を push し、業務には入らず、接続は開いたまま（即再接続の洪水を避ける）。

カウントは HTTP 側と同様、必須の [`Caching`](/ja/core/cache) 上。ローカルは memory；複数レプリカは Redis アダプタ付きの同じインスタンスを共有します。

```bash
pnpm add @aomex/rate-limit
```

## まず連打を止める

`store` は**必須**。時間窓は `window`（ミリ秒または `'10s'` / `'1 minute'` など）。回数は `limit`。既定は `ctx.client.request.ip` でカウント——同一 IP の複数接続でクォータ共有。`ctx.client.request` はハンドシェイク時からあるので空を心配しなくてよい：

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [
    // [!code focus:7]
    websocketRateLimit({
      store: cache,
      limit: 30,
      window: '10s', // [!code highlight]
    }),
    channels('./src/channels'),
  ],
});
```

省略時デフォルトは 1 時間 / 2500 回で多くのチャットには緩い。上の「10 秒 30 件」は bot 連打向け。

## ログインユーザー単位・ホワイトリスト

ユーザー単位は `id` を自前実装；`false` 返却でそのメッセージは無制限。社内デバッグは `allowList`；既バンは `denyList`。超過時の文言は `errorMessage`（デフォルトは i18n の「リクエストが多すぎます」相当）：

```typescript
// [!code focus:19]
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => {
    const userId = ctx.client.data['userId'];
    if (typeof userId === 'string') {
      return userId;
    }
    return ctx.client.request.ip;
  },
  allowList: (ctx) => {
    return ctx.client.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.client.data['banned'] === true;
  },
  errorMessage: '送信が多すぎます。しばらくしてから再度お試しください',
});
```

## 複数レプリカ：共有 Caching

HTTP 側と同じ [`Caching`](/ja/core/cache) を渡せば足ります。同じインスタンスでもキープレフィックスは別（`aomex-rate-limit:ws:…` vs `aomex-rate-limit:…`）で、HTTP 限流とクォータは食い合いません。実 IP は Web アプリの `proxyIP`（ハンドシェイクは同設定）。

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { cache } from '@/services/cache.service';

// [!code focus:5]
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
});
```

ローカルはコンポジションルートの memory `Caching`；複数レプリカは共有 Redis。

## 次のステップ

- [悪用対策](/ja/websocket/abuse)
- [HTTP リクエストレート制限](/ja/web/security/rate-limit)
- [アプリ入口](/ja/websocket/)
- [イベントルート](/ja/websocket/channel)
