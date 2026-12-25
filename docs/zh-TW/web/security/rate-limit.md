---
outline: deep
---

# 請求限流

在時間窗內按客戶端標識計數，超限返回 **429**，用來擋刷介面和突發流量。

**按 IP / 連線的全站限流，生產優先用 Nginx**（如 `limit_req_zone` / `limit_req`）：請求還沒進 Node 就被擋住，多副本也不用先上 Redis。`@aomex/rate-limit` 更適合：**按使用者 / API Key 等業務鍵**、登入簡訊等單路由收緊，或本地沒有反代時先頂一陣。

計數落在必填的 [`Caching`](/zh-TW/core/cache) 上（滑動視窗用原子有序集合）。本地用 memory；多副本共享同一份掛了 Redis 的 `Caching`，否則總限額約等於 `limit × 实例数`。

```bash
pnpm add @aomex/rate-limit
```

## 掛上全站

邊緣已經按 IP 限過的話，應用裡不必再掛一層全站 `rateLimit()`。需要按業務鍵、或本地直連時，把 `rateLimit()` 放在 mount 靠前：視窗內超限直接 **429**，不必在每個 action 裡數次數。

`store` **必填**——傳組合根那份 [`Caching`](/zh-TW/core/cache)（本地 memory / 生產 Redis 都由組合根決定）：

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

`window` 是計數視窗（毫秒數或 `'1 hour'`、`'30s'` 這類可讀時長，預設 1 小時）；`limit` 是視窗內允許次數（預設 2500）。不配時就是「按 IP、一小時 2500 次」——本地直連可以松一點，避免排障時把自己鎖死。

普通 WebMiddleware；超限拋 HTTP 錯誤，狀態 **429**。響應裡預設帶 `X-RateLimit-*` 頭。不想把限額細節暴露給客戶端時關掉：

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: 60_000,
  headers: false, // [!code highlight]
});
```

## 按 Key / 使用者計，放過健康檢查

預設 `id` 用 `ctx.request.ip`。想按 API Key 或登入使用者分桶，自己寫 `id`；返回 `false` 表示本條不計數（健康檢查常用）。內網要整段跳過，用 `allowList`；要直接擋掉某些 IP / 探針，用 **`denyList`**（命中拋 **403**，不走計數視窗）。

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

只按 IP 限流時，NAT 後面整棟辦公樓共用一個鍵，容易誤傷；登入、發簡訊這類更適合按使用者或 API Key。全站限額過緊時，熱點路由單獨 mount 更常見。

## 只限單條路由

登入、驗證碼這類介面，全站限額往往太鬆。把 `rateLimit()` 掛到該路由的 mount 上，和 `body()` 並列即可。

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

密碼撞庫更適合按賬號的嘗試次數 + 撞線冷卻，見 [嘗試次數限制](/zh-TW/web/security/attempt-limit)。

## 生產多副本：共享 Caching

多 Pod 仍各用一份 memory，總配額會翻倍。把組合根掛了 Redis 的同一份 [`Caching`](/zh-TW/core/cache) 傳給 `store`——和 Session / Abuse / OTP 共用即可；限流鍵字首是 `aomex-rate-limit:…`，不會和別的業務鍵混在一起。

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

本地組合根用 memory 介面卡即可；多副本換成 Redis。

::: tip
生產有 Nginx 時：**優先** `limit_req` 等做 IP / 連線限流；應用層留給登入、簡訊、按 Key 的配額。別和閘道器用同一套過緊的 IP 限額疊到誤傷。
:::

## 下一步

- 登入口令撞庫冷卻：[嘗試次數限制](/zh-TW/web/security/attempt-limit)
- 業務時段額度：[時段業務額度](/zh-TW/web/security/quota)
- 蜜罐 / 錯誤累計 / 封 IP：[濫用防護](/zh-TW/web/security/abuse)
- WebSocket 入站訊息限速：[請求限速（WebSocket）](/zh-TW/websocket/rate-limit)
- 共享儲存：[快取](/zh-TW/core/cache)
- 真實 IP（限流鍵）：[Web 應用入口](/zh-TW/web/) 裡 proxyIP
- 身份維度：[Auth](/zh-TW/web/auth/)
- 錯誤形態：[錯誤格式](/zh-TW/web/errors)
