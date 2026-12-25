---
outline: deep
---

# 请求限速

有人用脚本把同一个接口打满，或登录页被短时间撞很多次时，你希望这个客户端在一小段时间里最多来 N 次，超了就返回 **429**。`@aomex/rate-limit` 在 HTTP 上按标识计数，窗口内超限就拒绝。WebSocket 入站消息限速见 [请求限速（WebSocket）](/zh/websocket/rate-limit)。

按 IP / 连接的全站限流，生产优先用 Nginx（例如 `limit_req`）：请求还没进 Node 就被挡住，多副本也不用先上 Redis。应用里的 `rateLimit()` 更适合：按用户 / API Key 等业务键计数、给登录或发短信这类单条路由收紧，或本地没有反代时先顶一阵。

计数落在必填的 [`Caching`](/zh/core/cache) 上。本地用 memory；多副本必须共享同一份挂了 Redis 的 `Caching`，否则每个进程各算各的，总限额大约等于 `limit × 实例数`。脚手架通常已在 `src/services/cache.service.ts` 导出 `cache`；还没有时先按 [缓存](/zh/core/cache) 建好。限速、登录会话应传同一份实例。

限速默认按 `ctx.request.ip` 分桶。这个 IP 从哪来，取决于 [Web 应用入口](/zh/web/#proxyip) 里的 `proxyIP`。本机调试可用 `{ mode: 'detect' }`；公网生产应改成 `specify`，只信自家反代写的头，否则客户端能伪造 IP。HTTP 服务还没跑起来时，先看 [Web 应用入口](/zh/web/)。

## 装包

在项目根目录执行：

```bash
pnpm add @aomex/rate-limit
```

限速还依赖缓存包。若项目里还没有：

```bash
pnpm add @aomex/cache
```

多实例共享计数时再装 Redis 适配器，见 [缓存](/zh/core/cache)。HTTP 入口是 `import { rateLimit } from '@aomex/rate-limit'`。

## 挂上全站限速

边缘已经按 IP 限过的话，应用里不必再挂一层很紧的全站 `rateLimit()`。需要按业务键、或本地直连时，把 `rateLimit()` 放在 `src/web.ts` 的 `mount` 里，并且放在 `routers` 前面：窗口内超限直接 429，不必在每个 action 里自己数次数。

`store` 必填——传入组合根那份 `Caching`：

```typescript
// src/web.ts
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:8]
    rateLimit({
      store: cache,
      limit: 100,
      window: '1 minute',
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`window` 是计数窗口，可写毫秒数或 `'1 minute'`、`'30s'`、`'1 hour'` 这类可读时长，单位见 [缓存：时长 DurationInput](/zh/core/cache#时长-durationinput)。`limit` 是这个窗口内、同一个标识允许的次数。

什么都不配时：按 IP、一小时 2500 次。本地排障建议像上面这样先收成「一分钟 100 次」，既容易测到超限，又不容易把自己锁死太久。

启动后连续请求同一个接口：

```bash
curl -i http://localhost:3000/
```

未超限时，响应头里能看到：

| 响应头 | 含义 |
| --- | --- |
| `X-RateLimit-Limit` | 窗口内允许的总次数，等于你配的 `limit` |
| `X-RateLimit-Remaining` | 这一次之后还剩几次 |
| `X-RateLimit-Reset` | 窗口重置时刻，单位是 UTC 秒（不是毫秒） |

把 `limit` 临时改成 `2`，同一 IP 连打第三次，应看到 **429**，并且多一个 `Retry-After`（建议等待的秒数）。窗口过完后再请求，会重新放行。memory 适配器的数据在进程内存里，重启就清空。

多副本仍各用一份 memory 时，打到不同进程的请求各算各的，你会以为限速没生效。生产请换成共享 Redis 的同一份 `Caching`。

## store

请求计数存在哪。必须是一份 [`Caching`](/zh/core/cache) 实例。从组合根导入已经建好的 `cache`，不要在限速这里再 `new Caching(...)`。

```typescript
rateLimit({
  store: cache, // [!code highlight]
  limit: 100,
  window: '1 minute',
});
```

漏传 `store` 时 TypeScript 会报错。每个插件自己 `new` 一份 memory，登录会话和限速就对不上，多进程也共享不了计数。

## window

计数窗口有多长。窗口走完后，同一个标识的次数重新算。默认 `'1 hour'`。

防刷登录可写成 `'1 minute'` 或 `'15 minutes'`；全站软限制可保持小时级。写太短，正常用户刷新几下就 429；写太长，误伤后要等很久。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute', // [!code highlight]
});
```

也可以写毫秒：`window: 60_000`。非法时长（例如负数、没有单位的字符串）会在创建中间件时抛错，应用起不来。

## limit

一个窗口内，同一个 `id` 最多允许多少次请求。默认 `2500`。

全站可松一些；登录、发短信这类热点路由应明显收紧，见下文「只限单条路由」。

```typescript
rateLimit({
  store: cache,
  window: '1 minute',
  limit: 10, // [!code highlight]
});
```

第一次成功请求后，`X-RateLimit-Remaining` 应是 `9`（若 `limit` 为 10）。把 `limit` 配得比健康检查频率还低，探活也会 429。

## id

决定「按谁计数」。返回一个字符串，相同字符串共用一个桶。返回 `false` 表示这一次请求不计数、也不限速。不传时用 `ctx.request.ip`。`id` 必须同步返回，不能写成 `async`。

登录后的接口更适合按用户 ID 或 API Key 分桶。NAT 后面整栋办公楼共用一个出口 IP，只按 IP 限容易误伤。健康检查可以返回 `false` 跳过。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => { // [!code focus:10]
    if (ctx.request.pathname === '/health') {
      return false;
    }
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string' && key.length > 0) {
      return key;
    }
    return ctx.request.ip;
  },
});
```

这时 `/health` 连续请求不应出现 429；带不同 `x-api-key` 的请求应分开计数。

若鉴权已经跑过，也可以按登录身份分桶，但要保证 `rateLimit` 挂在鉴权后面，否则 `ctx.auth` 还是空的。更常见的做法是：全站仍按 IP，热点路由再按用户收紧。API Key 场景也可对照 [API Key 策略](/zh/web/auth/auth-api-key-strategy)。

`id` 写成固定字符串（例如永远返回 `'all'`），全站所有人共用一个桶，一个人刷接口全站 429。返回空字符串会把不相干的请求算到一起。

## headers

要不要把限额写进响应头，以及三个头分别叫什么。不传或传 `{}` 时会写头，名字是 `X-RateLimit-Remaining`、`X-RateLimit-Reset`、`X-RateLimit-Limit`。

不想把限额细节暴露给客户端时，传 `false`。网关或前端已经约定别的头名时，用对象改名。

关掉响应头：

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: '1 minute',
  headers: false, // [!code highlight]
});
```

关掉后，成功响应里不应再出现 `X-RateLimit-*`。超限时仍是 429；`Retry-After` 仍会带上，方便客户端等待。

改成自定义头名：

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: '1 minute',
  headers: {
    remaining: 'X-Quota-Remaining', // [!code highlight]
    reset: 'X-Quota-Reset',
    total: 'X-Quota-Limit',
  },
});
```

对象里某个字段不写，就继续用该字段的默认头名。改名后，前端或监控要改读新名字，否则会以为限速没生效。

## errorMessage

超限返回 429 时，响应正文里的说明文字。不传时用 HTTP 标准文案，一般是 `Too Many Requests`。

你希望 429 正文对用户更具体时再写。若全站已经挂了 [错误格式](/zh/web/errors)，最终 JSON 形状仍由那一层决定。

```typescript
rateLimit({
  store: cache,
  limit: 10,
  window: '1 minute',
  errorMessage: '请求过于频繁，请稍后再试', // [!code highlight]
});
```

超限后再 `curl -i`，429 的正文应能看到你写的这句话（未挂自定义错误信封时）。

## allowList

白名单。函数返回 `true` 时，这一次请求不做频率限制。可以同步返回，也可以返回 Promise。不传时谁也不在白名单里。

内网探活、本机调试 IP、已经在边缘限过流的健康检查适合放进来。和 `id` 返回 `false` 的效果类似，但 `allowList` 更适合按 IP / 网段整段放过。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  allowList: (ctx) => {
    return ctx.request.ip === '127.0.0.1'; // [!code highlight]
  },
});
```

本机用 `127.0.0.1` 访问时，连续请求不应 429；换一个不在名单里的 IP（或改掉判断）应重新受限。

白名单写成「所有请求都返回 `true`」，限速等于没挂。生产把办公网整段放进白名单前，先确认这些 IP 不会被伪造；`proxyIP` 配错时，白名单会对错人。

## denyList

黑名单。函数返回 `true` 时，直接 **403**，不再走计数窗口。可以同步返回，也可以返回 Promise。不传时谁也不直接拒绝。

已经确认要挡掉的 IP、或明显的扫描探针用它。黑名单表示「不准来」；限速表示窗口内次数用完，返回 429。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  denyList: (ctx) => {
    return ctx.request.ip === '203.0.113.9'; // [!code highlight]
  },
});
```

用被列入的 IP 访问（或在测试里把判断改成 `true`），应看到 **403**，而不是 429。正文默认是 `denied`。

检查顺序是：先看黑名单，再看 `id` / 白名单，最后才计数。同一个请求既在黑名单又在白名单时，黑名单优先。

把普通超限也写进 `denyList`，用户会看到 403，客户端按「没权限」处理，而不是「稍后再试」。黑名单依赖 `ctx.request.ip`，`proxyIP` 配错会封错人或封不到人。

## 只限单条路由

登录、发验证码这类接口，全站限额往往太松。把 `rateLimit()` 挂到该路由的 `mount` 上，和 `body()` 并列即可。全站若已经挂了较松的限速，路由上可以再挂更紧的一层；两层都会数自己的次数。

打开或新建 `src/routers/auth.router.ts`：

```typescript
// src/routers/auth.router.ts
import { rateLimit } from '@aomex/rate-limit';
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { cache } from '@/services/cache.service';

export const router = new Router();

router.post('/login', {
  mount: [ // [!code focus:8]
    rateLimit({
      store: cache,
      limit: 10,
      window: '1 minute',
    }),
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

对 `/login` 在一分钟内打超过 10 次，应看到 429；其它路由不受这层 `limit: 10` 影响（除非你在全站也挂了限速）。

密码试错、撞线后再冷却一段时间，更适合按账号计数的 [尝试次数限制](/zh/web/security/attempt-limit)，不要只靠 HTTP 限速。按时段扣业务额度（每天发几条短信）见 [时段业务额度](/zh/web/security/quota)。

## 生产多副本

多 Pod 仍各用一份 memory，总配额会翻倍。把组合根挂了 Redis 的同一份 [`Caching`](/zh/core/cache) 传给 `store`——和 Session、滥用防护、验证码共用即可。

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { cache } from '@/services/cache.service';

rateLimit({ // [!code focus:12]
  store: cache,
  limit: 500,
  window: '1 hour',
  id: (ctx) => {
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string' && key.length > 0) {
      return key;
    }
    return ctx.request.ip;
  },
});
```

本地组合根用 memory 适配器即可；多副本换成 Redis。换适配器的写法见 [缓存](/zh/core/cache)。

生产有 Nginx 时：优先用网关做 IP / 连接限流；应用层留给登录、短信、按 Key 的配额。不要和网关用同一套过紧的 IP 限额叠在一起，否则正常用户很容易被误伤。

登录口令撞库冷却见 [尝试次数限制](/zh/web/security/attempt-limit)。蜜罐与错误累计见 [滥用防护](/zh/web/security/abuse)。真实 IP 见 [proxyIP](/zh/web/#proxyip)。
