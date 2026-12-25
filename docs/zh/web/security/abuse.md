---
outline: deep
---

# 滥用防护

有人扫目录、去碰你故意放的诱饵路径、短时间刷出大量 404、或拿着假 token 反复试探退出——这些多半是在摸你的边界。`@aomex/abuse` 按策略计数，次数满了就封 IP，或者回调你去封账号。

它和 [请求限速](/zh/web/security/rate-limit) 互补：限速挡的是突发请求次数；滥用挡的是探测，以及业务代码主动上报的恶意行为。本页只写 HTTP。WebSocket 上的事件蜜罐见 [滥用防护（WebSocket）](/zh/websocket/abuse)。

计数和封禁状态落在共享的 [`Caching`](/zh/core/cache) 上。多实例要共享封禁时，组合根换成 Redis。封禁按 `ctx.request.ip` 认定是谁，所以生产必须配好 [proxyIP](/zh/web/#proxyip)，否则全站可能只看到反代的 IP。本机调试可用 `{ mode: 'detect' }`。脚手架通常已在 `src/services/cache.service.ts` 导出 `cache`；还没有时先按 [缓存](/zh/core/cache) 建好。时长可写 `'1 hour'`、`'1 day'` 或毫秒数，见 [缓存：时长 DurationInput](/zh/core/cache#时长-durationinput)。HTTP 服务还没跑起来时，先看 [Web 应用入口](/zh/web/)。

## 装包

在项目根目录执行：

```bash
pnpm add @aomex/abuse
```

若还没有缓存包：

```bash
pnpm add @aomex/cache
```

多实例共享封禁时再装 Redis 适配器，见 [缓存](/zh/core/cache)。

## 先创建服务，再挂上 `.web()`

`new Abuse(...)` 得到的是一份服务：上面有 `ipAbuse`、`blockIP` 等方法，但不能直接塞进 `mount`。HTTP 侧要再调用 `abuse.web()`，得到中间件后挂到 `WebApp` 的 `mount` 里，并且放在 `routers` 前面。

业务代码里继续拿同一个 `abuse` 实例调方法。它不会出现在 `ctx` 上，需要时从服务文件 `import`。

建议把实例放在 `src/services/abuse.service.ts`（没有就新建），`src/web.ts` 只负责挂载。先配两条最常见的 HTTP 策略：

- `http-honeypot`：蜜罐路径。正常用户不会访问 `/.env`、`/wp-admin` 这类地址，扫到就按 IP 计数，满额封禁
- `http-error`：错误状态码累计。短时间刷出大量 401 / 404 才封

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({ // [!code focus:19]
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
```

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { abuse } from '@/services/abuse.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:5]
    abuse.web(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`limit: 1` 表示这个蜜罐策略命中 1 次就封。启动后访问：

```bash
curl -i http://localhost:3000/.env
```

你会看到 **403**。再用同一个客户端访问一个本来存在的接口，也应继续 **403**——因为这个 IP 已经被封。`http-error` 是在响应结束之后才计数：撞线的那一次仍返回原来的 401 / 404，下一次请求才会因为封禁变成 403。

memory 适配器的数据在进程内存里，重启即清空。多副本若各用一份 memory，封禁只在本机生效。

`window`、`blockFor` 从该 IP 第一次命中这条策略时开始算；窗口到期后计数清零，可以重新累计。

`.web()` 必须挂在 `routers` 前，并且健康检查路径要用后面的 `bypass` 放行。否则负载均衡探活一旦被算进 404 累计，可能把探活 IP 封掉，实例会被摘掉。

## store

计数和封禁状态存在哪。必须是一份 [`Caching`](/zh/core/cache)。

```typescript
export const abuse = new Abuse({
  store: cache, // [!code highlight]
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
});
```

漏传 `store` 时 TypeScript 会报错。生产多副本却仍用 memory，你会看到「这台 403、那台还能访问」。

## strategies

声明有哪些滥用规则。可以同时配多条；每条用 `strategy` 字段区分种类。本页用到的 HTTP 相关种类：

| `strategy` | 谁来触发 | 满额之后 |
| --- | --- | --- |
| `http-honeypot` | `.web()` 按请求路径匹配 | 封 IP |
| `http-error` | `.web()` 按响应状态码累计 | 封 IP |
| `ip-abuse` | 你在业务里调用 `ipAbuse` | 封 IP |
| `user-abuse` | 你在业务里调用 `userAbuse` | 只回调 `onBanUser`，不自动封 IP |

`.web()` 不会跑 WebSocket 策略。后面按种类逐项教怎么写。

`strategies` 可以是空数组：这时 `.web()` 仍会检查 IP 是否已被手动封禁，只是不会按蜜罐或错误码自动累计。

## onBlockIP

IP 刚刚被封上时调用。策略撞线、`ipAbuse` 满额、或你手动 `blockIP`，都会进这个回调。适合打审计日志。不传时，封禁照常生效，只是没有额外日志。

| 参数 | 含义 |
| --- | --- |
| `ip` | 被封的 IP |
| `reason` | HTTP 侧常见为 `'http-honeypot'`、`'http-error'`、`'ip-abuse'`、`'manual'` |
| `detail.count` / `detail.limit` | 当时的计数和上限；手动 `blockIP` 时这两个都是 `1` |
| `detail.blockFor` | 封禁时长，单位毫秒 |

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';
import { logger } from '@/services/logger.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
  onBlockIP: async (ip, reason, detail) => { // [!code focus:3]
    logger.warn({ ip, reason, ...detail }, 'abuse.block');
  },
});
```

访问蜜罐被封后，日志里应出现 `abuse.block`。已经处于封禁中的 IP 再被 `blockIP`，会跳过：不刷新剩余时间，也不再次回调。

## onBanUser

某用户在某条 `user-abuse` 策略上次数满额时调用。包内不会写用户库，封号、踢会话要你在回调里自己做。

`strategies` 里只要出现任意一条 `user-abuse`，就必须提供 `onBanUser`，否则创建实例时抛错。没有 `user-abuse` 时可以不传。具体写法见下文「业务上报：账号维度」。

## 蜜罐路径：http-honeypot

故意放一些正常用户不会访问的路径。请求打中后按 IP 计数，满额封禁。只在 `.web()` 里生效。

| 字段 | 必填 | 做什么 |
| --- | --- | --- |
| `strategy` | 是 | 固定写 `'http-honeypot'` |
| `paths` | 是 | 蜜罐路径，不能为空 |
| `methods` | 否 | 只统计这些 HTTP 方法；不配则不限方法 |
| `limit` | 是 | 窗口内累计上限，正整数 |
| `window` | 是 | 计数窗口，正数时长 |
| `blockFor` | 是 | 撞线后封 IP 多久，正数时长 |

```typescript
{
  strategy: 'http-honeypot',
  paths: ['/.env', '/.env*', '/.git/**', '/wp-*.php', /^\/admin\?.*dump=/], // [!code highlight]
  methods: ['GET'],
  limit: 1,
  window: '1 hour',
  blockFor: '1 day',
}
```

`paths` 可以写精确字符串、简单 glob，或正则：

| 写法 | 匹配范围 |
| --- | --- |
| 精确串（没有 `*`） | 整段路径完全相等。`'/.env'` 不会命中 `'/.env.local'` |
| `*` | 单段内任意字符，不跨 `/`。`'/wp-*.php'` 命中 `/wp-login.php`，不命中 `/wp/admin.php` |
| `**` | 可以跨多段。`'/a/**/c'` 命中 `/a/b/d/c`，不命中 `/a/c` |
| 末尾 `/**` | 目录自身以及任意深层子路径。`'/.git/**'` 命中 `/.git`、`/.git/config`，不会误伤 `/.github` |
| 正则 | 拿「路径 + 查询串」去测，例如 `/^\/admin\?.*dump=/` |

glob 只看路径，查询串不影响；要连查询串一起判断时用正则。花括号不是扩展语法，按字面量匹配。`paths` 为空时，创建实例就会抛错。

只想统计 GET 时加上 `methods: ['GET']`。不配 `methods` 时，POST 打到蜜罐路径也会计数。

把真实存在的业务路径写进蜜罐（例如 `'/admin'`），管理员一打开后台就被封。`limit` 写成 0 或小数，创建时抛错。

## 按错误状态码累计：http-error

短时间刷出大量 404 / 401，往往是在扫接口或撞凭证。同一条策略里的多个 `statusCodes` 混在一起累计。只在 `.web()` 里、并且在响应结束之后计数。

| 字段 | 必填 | 做什么 |
| --- | --- | --- |
| `strategy` | 是 | 固定写 `'http-error'` |
| `statusCodes` | 是 | 计入的状态码，不能为空 |
| `paths` | 否 | 只统计这些路径；写法与蜜罐相同。不配则全站该状态码都算 |
| `methods` | 否 | 只统计这些方法；不配则不限 |
| `limit` / `window` / `blockFor` | 是 | 与蜜罐相同 |

```typescript
{
  strategy: 'http-error',
  statusCodes: [404], // [!code highlight]
  paths: ['/api/**'],
  methods: ['GET', 'POST'],
  limit: 50,
  window: '15 minutes',
  blockFor: '2 hours',
}
```

适合挡扫接口。登录接口上的 401 若也想严管，请另写一条带 `paths: ['/auth/login']` 的策略，不要和全站 404 放进同一个 `statusCodes` 数组里混加。

把 `limit` 临时改成 `3`，连续请求三个不存在的 `/api/...` 地址：前三次仍是 404，第四次起同一 IP 应变 **403**。

全站把 401 和 404 放进同一条、且 `limit` 很小，用户输错一次密码、再点几个失效链接，就可能被封。`statusCodes` 写成空数组，创建时抛错。

## 业务上报：假 token 试探（ip-abuse）

有的接口无论成功失败都返回同一个状态码。例如退出登录：token 在不在都返回 204。这时 HTTP 状态码帮不上忙，需要你在业务里主动报告「这次很可疑」。用 `ip-abuse` 策略，并在路由里调用 `abuse.ipAbuse`。

`reason` 是分桶名字，用字符串即可，必须和策略里声明的一致。写了一个没配置过的 `reason`，运行时会抛错。同一个 `reason` 只能配一条策略。

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({
  store: cache,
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
```

```typescript
// src/routers/auth.router.ts
import { Router } from '@aomex/web';
import { abuse } from '@/services/abuse.service';

export const router = new Router();

router.post('/logout', {
  action: async (ctx) => {
    const token = ctx.request.headers['authorization'];
    const hit = await deleteLoginToken(token);
    if (!hit) { // [!code focus:3]
      await abuse.ipAbuse(ctx.request.ip, 'logout-miss');
    }
    ctx.send(204);
  },
});
```

把上面的 `deleteLoginToken` 换成你项目里真正删登录态的函数。同一 IP 连续 5 次「token 对不上仍走退出」之后，第 6 次请求应因封禁得到 403。上报当次仍返回你原来的 204。

`reason` 多了之后，可以用 TypeScript `enum` 收拢，避免魔法字符串散落。策略和 `ipAbuse` 都传枚举成员；没配过的成员、以及随手写的 `'logout-miss'`，会被类型拦住。

```typescript
enum IpAbuseReason {
  LogoutMiss = 'logout-miss',
  TokenProbe = 'token-probe',
}

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'ip-abuse',
      reason: IpAbuseReason.LogoutMiss,
      limit: 5,
      window: '1 hour',
      blockFor: '6 hours',
    },
  ],
});

await abuse.ipAbuse(ctx.request.ip, IpAbuseReason.LogoutMiss);
```

数字枚举也可以。写入前会先收成字符串，所以 `1` 和 `'1'` 会进同一个桶。

## 业务上报：账号维度（user-abuse）

刷优惠、撞库之后的「这个用户很可疑」，应按用户计。用 `user-abuse`。满额后只调用 `onBanUser`，由你改库、踢掉登录态。

| 字段 | 必填 | 做什么 |
| --- | --- | --- |
| `strategy` | 是 | 固定写 `'user-abuse'` |
| `reason` | 是 | 与 `userAbuse` 的第二参对应 |
| `limit` / `window` | 是 | 与其它策略相同 |
| `banFor` | 否 | 建议封禁多久，经回调传出；包内不执行封号 |

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'user-abuse',
      reason: 'order-probe',
      limit: 10,
      window: '1 day',
      banFor: '7 days',
    },
  ],
  onBanUser: async (id, reason, detail) => { // [!code focus:7]
    await banUserInDatabase({
      userId: Number(id),
      reason,
      bannedUntil: new Date(Date.now() + (detail.banFor ?? 0)),
    });
  },
});
```

把 `banUserInDatabase` 换成你自己的写库函数。`detail` 里有 `count`、`limit`，以及换成毫秒后的 `banFor`（策略没配则为 `undefined`）。

在业务路由里上报：

```typescript
await abuse.userAbuse(userId, 'order-probe');
```

`userId` 可以是字符串或数字。同一用户、同一 `reason`，在窗口内只会成功触发一次 `onBanUser`。若回调抛错，这次不算封成功，窗口内允许再触发，方便你重试写库。

用 `enum` 时，策略、`userAbuse`、`onBanUser` 的 `reason` 都会收成你声明过的成员。

配了 `user-abuse` 却忘了 `onBanUser`，进程创建服务时就会抛错。只在回调里打日志、不写库，用户看起来「没被封」。`userAbuse` 传入未配置的 `reason` 会在运行时抛错。

## `.web()` 的选项

`abuse.web()` 可以不传参数。需要放行探活、或改掉默认 403 时，再传入对象。

### bypass

返回 `true` 时，这一次请求跳过封禁检查，也不做蜜罐 / 错误码累计。可以同步返回，也可以返回 Promise。不传时谁也不跳过。

```typescript
abuse.web({
  bypass: (ctx) => {
    return ctx.request.pathname === '/health'; // [!code highlight]
  },
});
```

把这层重新挂回 `src/web.ts` 的 `mount`。某个 IP 已被封之后，访问 `/health` 仍应成功；访问其它路径仍是 403。

健康检查没放行，探活 IP 被 404 累计封掉。`bypass` 写得太宽，滥用防护等于没挂。

### blockedError

IP 已被封时抛出的错误，用来改状态码和响应内容。不传时抛 **403**。

你希望和限速一样让客户端按「稍后再试」处理时，改成 429。需要自定义 JSON 时，传入 `HttpError`。

```typescript
import { HttpError } from '@aomex/web';

mount: [
  abuse.web({
    blockedError: new HttpError(429, 'blocked', { code: 'ABUSE_BLOCKED' }), // [!code highlight]
  }),
  routers('./src/routers'),
],
```

被封 IP 再访问时，状态码应变成 429，而不是 403。若全站挂了 [错误格式](/zh/web/errors)，最终 JSON 形状仍由那一层决定。

## 手动封禁、解封、查询

运维要临时封某个 IP，不必等策略撞线。三个方法都在同一个 `abuse` 实例上：

| 方法 | 做什么 |
| --- | --- |
| `blockIP(ip, duration)` | 手动封禁。尚未封禁时写入并触发 `onBlockIP`；已经封禁则跳过 |
| `unblockIP(ip)` | 解除封禁 |
| `isIPBlocked(ip)` | 查询是否仍在封禁中，返回 `true` / `false` |

`duration` 同样是 `'1 day'` 或毫秒数，必须为正。

```typescript
await abuse.blockIP('203.0.113.8', '1 day');

const blocked = await abuse.isIPBlocked('203.0.113.8');
if (blocked) {
  await abuse.unblockIP('203.0.113.8');
}
```

你可以在管理端路由里调用这些方法。手动封禁后，该 IP 访问业务接口应 403；`unblockIP` 之后应恢复。对已经封禁的 IP 再 `blockIP`，剩余时间不会被刷新。

```typescript
router.post('/admin/abuse/block', {
  action: async (ctx) => {
    await abuse.blockIP('203.0.113.8', '1 day'); // [!code highlight]
    const blocked = await abuse.isIPBlocked('203.0.113.8');
    ctx.send({ blocked });
  },
});
```

生产环境请给管理端路由加上管理员鉴权，见 [身份认证](/zh/web/auth/)。

滥用封禁偏「抓到了就关一阵」；全站软限制仍看 [请求限速](/zh/web/security/rate-limit)。两者可以同时挂：限速靠前挡毛刺，滥用按策略累计后再封。真实 IP 见 [proxyIP](/zh/web/#proxyip)。
