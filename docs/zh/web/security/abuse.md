---
outline: deep
---

# 滥用防护

扫目录、撞蜜罐、短时间刷 404、用假 token 试探退出——这些往往不是「正常超限」，而是在摸你的边界。`@aomex/abuse` 按策略**计数**，满额后**封 IP**（或回调你去封账号），和 [请求限速](/zh/web/security/rate-limit) 互补：限速挡突发 QPS，滥用挡探测与业务侧上报的恶意行为。

计数与封禁态落在共享的 [`Caching`](/zh/core/cache) 上（memory / Redis 等），多实例共享时换 Redis。依赖 `ctx.request.ip`，生产请配 `proxyIP: { mode: 'detect' }`（或固定信任链），否则全站可能只看到反代 IP。

```bash
pnpm add @aomex/abuse
# 还需已有的 @aomex/cache（及生产用的 Redis 适配器）
```

## 创建并挂上 `.web()`

`new Abuse(...)` 得到的是一份**服务**（上面有 `ipAbuse` / `blockIP` 等 API），不是直接能塞进 mount 的中间件。HTTP 侧用 `.web()` 挂到 `WebApp.mount`。业务代码里继续拿同一个 `abuse` 实例调 API，**不要**指望它出现在 `ctx` 上。

下面这份配置先挂两条常见策略：`http-honeypot` 蜜罐路径（碰一下就封）和 `http-error` 错误状态码累计（短时间刷 401 / 404 才封）。

```typescript
import { Abuse } from '@aomex/abuse';
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const cache = new Caching(new CacheMemoryAdapter());

const abuse = new Abuse({
  // [!code focus:18]
  store: cache,
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env', '/wp-admin/**'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 month',
    },
    {
      strategy: 'http-error',
      statusCodes: [401, 404],
      limit: 30,
      window: '10 minutes',
      blockFor: '1 week',
    },
  ],
});

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [abuse.web(), routers('./src/routers')], // [!code highlight]
});
```

本地 / 单测用 memory；生产多副本把 `store` 换成挂了 Redis 适配器的同一份 `Caching`，否则封禁只在本机生效。`window` / `blockFor` 等时长接受毫秒数或可读字符串（如 `'1 hour'`、`'30m'`），与 [缓存](/zh/core/cache#时长-durationinput) 同一套 `DurationInput`。

请求进来时：若 IP 已封禁 → 默认 **403**；命中蜜罐且满额 → 当场封禁并 403。`http-error` 在响应结束后计数，**撞线当次仍返回原状态码**，下一请求才因封禁变 403。

WebSocket 侧用同一份 `abuse` 挂 `.socket()`（事件蜜罐等），见 [滥用防护（WebSocket）](/zh/websocket/abuse)，本页不重复。

## 蜜罐路径（`http-honeypot`）

策略名是 **`http-honeypot`**，只在 `.web()` 里按请求匹配计数。故意放一些「正常用户不会访问」的路径（`/.env`、`/wp-admin/**` 等）。有人扫到了就按 IP 计数，满额封禁。路径字符串支持精确匹配、简单 glob；也可以直接写正则。正则会对 `pathname + search` 检测，便于抓带奇怪 query 的探测。`methods` 可选，未配则不限方法。

```typescript
{
  strategy: 'http-honeypot',
  paths: ['/.env', '/.env*', '/.git/**', '/wp-*.php', /^\/admin\?.*dump=/],
  methods: ['GET'],
  limit: 1,
  window: '1 hour',
  blockFor: '1 day',
}
```

写法对照：

| 写法             | 匹配范围                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------- |
| 精确串（无 `*`） | 整段 pathname 完全相等，如 `'/.env'` 不命中 `'/.env.local'`                                  |
| `*`              | **单段内**任意字符，**不跨** `/`。`'/wp-*.php'` 命中 `/wp-login.php`，不命中 `/wp/admin.php` |
| `**`             | **可跨多段**。`'/a/**/c'` 命中 `/a/b/d/c`，不命中 `/a/c`（中间至少还要有一段）               |
| 末尾 `/**`       | 目录自身 + 任意深层子路径。`'/.git/**'` 命中 `/.git`、`/.git/config`，不误伤 `/.github`      |
| `RegExp`         | 测 `pathname + search`，例如 `/^\/admin\?.*dump=/`                                           |

glob 只看 pathname，query 不影响；要连 query 一起判用正则。`paths` 不能为空；创建时就会校验。花括号等不是扩展语法，按字面量匹配。

## 按错误状态码累计

短时间刷出大量 404 / 401，往往是在扫接口或撞凭证。用 `http-error`：同一策略内多个 `statusCodes` **混合累计**。可再限 `paths` / `methods`；未配则全站该状态码都算。

```typescript
{
  strategy: 'http-error',
  statusCodes: [404],
  paths: ['/api/**'],
  limit: 50,
  window: '15 minutes',
  blockFor: '2 hours',
}
```

适合挡扫接口；登录接口上的 401 若也想严管，可单独再挂一条带 `paths` 的策略，别和全站 404 混在一个桶里。

## 业务上报：假 token 试探

响应本身可能是成功（如 logout 无论 token 在不在都 204），但仍想按 IP 记「可疑试探」时，用 `ip-abuse` + 路由里调用。`reason` 用字符串即可；须与策略里声明的一致，未知 reason 运行时抛错。同一 reason 只能配一条。

```typescript
const abuse = new Abuse({
  store,
  strategies: [
    {
      strategy: 'ip-abuse',
      reason: 'logout-miss',
      limit: 5,
      window: '1 hour',
      blockFor: '6 hours',
    },
  ],
});

router.post('/logout', {
  action: async (ctx) => {
    const hit = await services.user.deleteLoginToken(token);
    if (!hit) {
      await abuse.ipAbuse(ctx.request.ip, 'logout-miss'); // [!code highlight]
    }
    ctx.send(204);
  },
});
```

业务 reason 多了之后，也可以用 TypeScript `enum`（字符串或数字成员都行）收拢，避免魔法字符串散落。策略与 `ipAbuse` 都传枚举成员；这时第二参会收成「策略里出现过的成员」，未配置的成员、以及裸 `'logout-miss'` 都会被类型拦住。

```typescript
enum IpAbuseReason {
  LogoutMiss = 'logout-miss',
  TokenProbe = 'token-probe',
}

// strategies 里：reason: IpAbuseReason.LogoutMiss
await abuse.ipAbuse(ctx.request.ip, IpAbuseReason.LogoutMiss);
```

## 业务上报：账号维度

账号级滥用（刷优惠、撞库后的用户维度等）用 `user-abuse`。包内**不写用户库**——满额只调 `onBanUser`，你在回调里改库、踢 session。配置了任一 `user-abuse` 时 **`onBanUser` 必填**，创建阶段就会检查。`reason` 同样可以是字符串，也可以是 enum。

```typescript
const abuse = new Abuse({
  store,
  strategies: [
    {
      strategy: 'user-abuse',
      reason: 'order-probe',
      limit: 10,
      window: '1 day',
      banFor: '7 days', // 建议封禁时长，经回调传出
    },
  ],
  // [!code focus:6]
  onBanUser: async (id, reason, detail) => {
    await db.user.update({
      where: { id: Number(id) },
      data: { bannedUntil: new Date(Date.now() + (detail.banFor ?? 0)) },
    });
  },
});

await abuse.userAbuse(userId, 'order-probe');
```

用 enum 时写法与 IP 相同：策略写 `UserAbuseReason.OrderProbe`，上报与 `onBanUser` 的 `reason` 都会收成联合成员。数字 enum（如 `OrderProbe = 1`）也行；存储前会 `String(reason)`，分桶键是字符串形式。

`detail` 含 `count` / `limit`，以及解析成毫秒的 `banFor`（策略未配则为 `undefined`）。同一用户同一 reason 在窗口内只会成功触发一次 `onBanUser`（用缓存占位防并发重复）；回调抛错会放开占位，允许窗口内重试。

## 健康检查绕过与手动封禁

探针路径不该被封禁逻辑挡住：给 `.web()` 传 `bypass`。运维要临时封 / 解封某个 IP，直接调 `blockIP` / `unblockIP`；`isIPBlocked` 用来查询。想打审计日志，挂 `onBlockIP`——策略撞线、`ipAbuse` 满额或手动 `blockIP` 时都会进回调。

被封时默认抛 **403**；要对齐限速语义改成 429，传 `blockedError`。

```typescript
import { logger } from '@/services/logger.service';

const abuse = new Abuse({
  store,
  strategies: [/* ... */],
  onBlockIP: async (ip, reason, detail) => {
    await logger.withBindings({ ip, reason, ...detail }, async () => {
      logger.warn('abuse.block');
    });
  },
});

mount: ([
  // [!code focus:6]
  abuse.web({
    bypass: (ctx) => {
      return ctx.request.pathname === '/health';
    },
    blockedError: new HttpError(429, 'blocked', { code: 'ABUSE_BLOCKED' }),
  }),
  routers('./src/routers'),
],
  await abuse.blockIP('203.0.113.8', '1 day'));
await abuse.unblockIP('203.0.113.8');
```

`onBlockIP` 的 `reason` 在 HTTP 侧常见为 `'http-honeypot' | 'http-error' | 'ip-abuse' | 'manual'`；若同一实例还挂了 WebSocket 事件蜜罐，还会出现 `'socket-events'`（见 [滥用防护（WebSocket）](/zh/websocket/abuse)）。`detail.blockFor` 单位是毫秒；已封则再调 `blockIP` 会跳过（不刷新 TTL、不重复回调）。

::: tip
滥用封禁偏「抓到了就关一阵」；全站软限流仍看 [请求限速](/zh/web/security/rate-limit)。两者可以同时挂：限速靠前挡毛刺，滥用按策略累计后再封。
:::

## 相关

- [请求限速](/zh/web/security/rate-limit)
- [滥用防护（WebSocket）](/zh/websocket/abuse)
- [缓存](/zh/core/cache)（共享 `Caching` 与 `DurationInput`）
- [CSRF 防护](/zh/web/security/csrf)
