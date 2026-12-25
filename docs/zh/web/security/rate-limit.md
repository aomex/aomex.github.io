---
outline: deep
---

# 请求限流

在时间窗内按客户端标识计数，超限返回 **429**，用来挡刷接口和突发流量。

**按 IP / 连接的全站限流，生产优先用 Nginx**（如 `limit_req_zone` / `limit_req`）：请求还没进 Node 就被挡住，多副本也不用先上 Redis。`@aomex/rate-limit` 更适合：**按用户 / API Key 等业务键**、登录短信等单路由收紧，或本地没有反代时先顶一阵。

计数落在必填的 [`Caching`](/zh/core/cache) 上（滑动窗口用原子有序集合）。本地用 memory；多副本共享同一份挂了 Redis 的 `Caching`，否则总限额约等于 `limit × 实例数`。

```bash
pnpm add @aomex/rate-limit
```

## 挂上全站

边缘已经按 IP 限过的话，应用里不必再挂一层全站 `rateLimit()`。需要按业务键、或本地直连时，把 `rateLimit()` 放在 mount 靠前：窗口内超限直接 **429**，不必在每个 action 里数次数。

`store` **必填**——传组合根那份 [`Caching`](/zh/core/cache)（本地 memory / 生产 Redis 都由组合根决定）：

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

`window` 是计数窗口（毫秒数或 `'1 hour'`、`'30s'` 这类可读时长，默认 1 小时）；`limit` 是窗口内允许次数（默认 2500）。不配时就是「按 IP、一小时 2500 次」——本地直连可以松一点，避免排障时把自己锁死。

普通 WebMiddleware；超限抛 HTTP 错误，状态 **429**。响应里默认带 `X-RateLimit-*` 头。不想把限额细节暴露给客户端时关掉：

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: 60_000,
  headers: false, // [!code highlight]
});
```

## 按 Key / 用户计，放过健康检查

默认 `id` 用 `ctx.request.ip`。想按 API Key 或登录用户分桶，自己写 `id`；返回 `false` 表示本条不计数（健康检查常用）。内网要整段跳过，用 `allowList`；要直接挡掉某些 IP / 探针，用 **`denyList`**（命中抛 **403**，不走计数窗口）。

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

只按 IP 限流时，NAT 后面整栋办公楼共用一个键，容易误伤；登录、发短信这类更适合按用户或 API Key。全站限额过紧时，热点路由单独 mount 更常见。

## 只限单条路由

登录、验证码这类接口，全站限额往往太松。把 `rateLimit()` 挂到该路由的 mount 上，和 `body()` 并列即可。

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

密码撞库更适合按账号的尝试次数 + 撞线冷却，见 [尝试次数限制](/zh/web/security/attempt-limit)。

## 生产多副本：共享 Caching

多 Pod 仍各用一份 memory，总配额会翻倍。把组合根挂了 Redis 的同一份 [`Caching`](/zh/core/cache) 传给 `store`——和 Session / Abuse / OTP 共用即可；限流键前缀是 `aomex-rate-limit:…`，不会和别的业务键混在一起。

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

本地组合根用 memory 适配器即可；多副本换成 Redis。

::: tip
生产有 Nginx 时：**优先** `limit_req` 等做 IP / 连接限流；应用层留给登录、短信、按 Key 的配额。别和网关用同一套过紧的 IP 限额叠到误伤。
:::

## 下一步

- 登录口令撞库冷却：[尝试次数限制](/zh/web/security/attempt-limit)
- 业务时段额度：[时段业务额度](/zh/web/security/quota)
- 蜜罐 / 错误累计 / 封 IP：[滥用防护](/zh/web/security/abuse)
- WebSocket 入站消息限速：[请求限速（WebSocket）](/zh/websocket/rate-limit)
- 共享存储：[缓存](/zh/core/cache)
- 真实 IP（限流键）：[Web 应用入口](/zh/web/) 里 proxyIP
- 身份维度：[Auth](/zh/web/auth/)
- 错误形态：[错误格式](/zh/web/errors)
