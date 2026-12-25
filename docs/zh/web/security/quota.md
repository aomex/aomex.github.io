---
outline: deep
---

# 时段业务额度

「每个用户每天最多发 10 条短信」「试用账号 1 小时内只能调 100 次业务接口」——按业务键在一段时间内扣额度，用完就等到这一窗或这一天过完再放开。按 IP 卡请求频率见 [请求限速](/zh/web/security/rate-limit)，登录输错后冷却见 [尝试次数限制](/zh/web/security/attempt-limit)。

`@aomex/quota` 只负责计数，数据落在共享的 [`Caching`](/zh/core/cache) 上。它不负责真正发短信或调用下游。流程是：先 `consume` 扣额 → 再做业务；业务失败时用返回值上的 `refund()` 把这一笔退回去。要在页面上展示「今天还剩几次」，用只读的 `usage`，不要拿它当闸门。

组合根里还没有 `cache` 时，先按 [缓存](/zh/core/cache) 建好 `src/services/cache.service.ts`。时长可写 `'1h'`、`'1 hour'` 或毫秒数，见 [缓存：时长 DurationInput](/zh/core/cache#时长-durationinput)。登录后才能发短信的话，先接好 [身份认证](/zh/web/auth/)。本页 demo 为了先跑通，用手机号本身当业务键。HTTP 服务还没跑起来时，先看 [Web 应用入口](/zh/web/)。

## 装包

在项目根目录执行：

```bash
pnpm add @aomex/quota
```

若还没有缓存包：

```bash
pnpm add @aomex/cache
```

## 在服务层建一份实例

`store`、`limit`、`window` 都必填。在 `src/services/` 下新建 `sms-quota.service.ts`。

先用相对窗口：从该键第一次 `consume` 起算，窗内再消耗不会把窗口往后延，到期整窗清零。适合「从第一次调用起算 N 分钟 / 小时」：

```typescript
// src/services/sms-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

export const smsQuota = new Quota({ // [!code focus:5]
  store: cache,
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

`limit: 10` 表示这一窗里最多消耗 10。全站发短信共用这一份实例即可。

## 发短信：先 consume，失败再 refund

键由你规范化后传入（用户 ID、手机号等）。空字符串会抛错。默认一次扣 1；额度不够时整次拒绝，不会只扣一部分。

新建 `src/routers/sms.router.ts`。`sendSms` 代表你自己的短信通道，请换成真实实现：

```typescript
// src/routers/sms.router.ts
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { smsQuota } from '@/services/sms-quota.service';
import { sendSms } from '@/services/sms.service';

export const router = new Router();

router.post('/sms/send', {
  mount: [
    body({
      phone: rule.string(),
      text: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const phone = ctx.body.phone.trim();
    const gate = await smsQuota.consume(phone); // [!code focus:17]
    if (!gate.allowed) {
      // retryAfter：当前窗还要再等多久，单位毫秒
      return ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: '发送次数已用完',
      });
    }

    try {
      await sendSms(phone, ctx.body.text);
    } catch (err) {
      await gate.refund();
      throw err;
    }

    ctx.send({ remaining: gate.remaining });
  },
});
```

启动后，用同一个手机号连续调用 `/sms/send`：

1. 前 10 次应成功，响应里的 `remaining` 从 9 降到 0
2. 第 11 次应得到 **429**
3. 若某一次 `sendSms` 抛错，这一笔应被退回；随后再发，不应白白少一次

`consume` 成功时返回：

| 字段 | 含义 |
| --- | --- |
| `allowed: true` | 已经扣额，可以做业务 |
| `remaining` | 扣掉本次之后还剩多少 |
| `count` | 已经消耗多少（含本次） |
| `refund` | 退回这一笔的函数 |

失败时返回 `{ allowed: false, retryAfter }`。这时不要再打下游。

`refund()` 只退这一笔凭证：不会把整个键删掉，也不会把窗口重新开始计时。窗口已经换过之后再退，当前计数也不会被改乱。同一张凭证再调一次 `refund()`，什么都不做。成功路径不必调用 `refund`。

不要先调用 `usage` 看还剩几次，再决定要不要 `consume`。两个请求并发时都会看到「还剩 1」，然后一起去做业务。闸门只看 `consume` 的返回值。

## 一次扣多份

默认 `consume(key)` 扣 1。一次接口要扣 3 个积分时，传第二个参数 `amount`。它必须是正整数，并且不能大于 `limit`，否则抛错。剩余额度不够扣这么多时，整次拒绝、一点都不扣。

```typescript
const gate = await smsQuota.consume(userId, 3);
if (!gate.allowed) {
  return ctx.throw(429, {
    code: 'POINTS_QUOTA',
    message: '积分不足',
  });
}
```

若 `limit` 是 10、当前已用 8，再 `consume(userId, 3)` 会得到 `allowed: false`，已用次数仍是 8。

## 按自然日或整点小时：calendar

要和时区日历对齐（例如「上海时区每天 0 点换新额度」）时，把 `window.mode` 改成 `'calendar'`。

| 字段 | 做什么 |
| --- | --- |
| `unit: 'day'` | 该时区自然日 0:00 分桶，次日 0:00 换新额度 |
| `unit: 'hour'` | 该时区当前整点小时分桶，下一整点换新额度 |
| `timeZone` | IANA 时区名，例如 `'Asia/Shanghai'`。省略则固定为创建这份 Quota 时进程所在的时区 |

```typescript
// src/services/daily-api-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

export const dailyApiQuota = new Quota({
  store: cache,
  limit: 1000,
  window: { // [!code focus:5]
    mode: 'calendar',
    unit: 'day',
    timeZone: 'Asia/Shanghai',
  },
});
```

部署到不同机器时，请显式写出 `timeZone`，不要依赖服务器系统时区。时区名写错（例如 `'Shanghai'`）时，创建实例就会抛错。

按小时限额把 `unit` 换成 `'hour'` 即可。日历模式到点自动换新额度，你不必自己写定时清零。

## 展示剩余：usage

只读查看当前窗（或当前日历日 / 小时）已经用了多少、还剩多少、多久后清零。不扣额。设置页展示「今日还可发 N 条」、管理端查看用量时用它。不能代替 `consume`。

GET 用 query 收手机号。无论从哪读入，调用方式都是 `await smsQuota.usage(phone)`。把下面这条加进 `src/routers/sms.router.ts`：

```typescript
// src/routers/sms.router.ts
import { query, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { smsQuota } from '@/services/sms-quota.service';

export const router = new Router();

router.get('/sms/quota', {
  mount: [
    query({
      phone: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const view = await smsQuota.usage(ctx.query.phone.trim()); // [!code focus:6]
    ctx.send({
      count: view.count,
      remaining: view.remaining,
      resetAfter: view.resetAfter,
    });
  },
});
```

返回字段：

| 字段 | 含义 |
| --- | --- |
| `count` | 当前窗 / 当前日历桶内已经消耗的次数 |
| `remaining` | 剩余可消耗次数（`limit - count`，最少为 0） |
| `resetAfter` | 预计清零前还剩多少毫秒。相对窗尚未有人 consume 过时为 `0`；日历窗则是当前桶还剩多久 |

返回值里没有 `allowed`。要不要放行，只看 `consume`。

先 `consume` 一次再调 `usage`，`count` 应至少为 1，`remaining` 应等于 `limit - count`。相对窗从未开过时，`count` 为 0、`resetAfter` 为 0。

也可以直接把 `usage` 的返回值整份 `ctx.send(view)`：

```typescript
router.get('/sms/quota', {
  mount: [
    query({
      phone: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const view = await smsQuota.usage(ctx.query.phone.trim()); // [!code highlight]
    ctx.send(view);
  },
});
```

## 管理端清零：reset

清掉该键当前这一窗（或当前日历桶）的计数。用于客服解锁、运营补发额度。

```typescript
await dailyApiQuota.reset(userId);
```

`reset` 之后立刻 `usage`，`count` 应为 0，`remaining` 应回到 `limit`。它不管已经过去的历史窗。键为空会抛错。

管理端路由示例：

```typescript
router.post('/admin/quota/reset', {
  mount: [
    body({
      userId: rule.string(),
    }),
  ],
  action: async (ctx) => {
    await dailyApiQuota.reset(ctx.body.userId); // [!code highlight]
    const view = await dailyApiQuota.usage(ctx.body.userId);
    ctx.send(view);
  },
});
```

清零后 `view.remaining` 应等于当初配置的 `limit`。生产环境请给这条路由加上管理员鉴权，见 [身份认证](/zh/web/auth/)。

## store

额度计数存在哪。必须是一份 [`Caching`](/zh/core/cache)。

```typescript
export const smsQuota = new Quota({
  store: cache, // [!code highlight]
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

多进程、多副本必须共享同一后端（常见 Redis），否则每个进程各有一份「每天 10 条」，总额度会被放大。和限速、验证码用同一实例即可。

## limit

窗口内允许消耗的总量。`consume` 按 `amount` 累加，默认每次加 1。必须是正整数。

```typescript
export const smsQuota = new Quota({
  store: cache,
  limit: 20, // [!code highlight]
  window: { mode: 'relative', duration: '1h' },
});
```

写成 0、小数或负数时，创建实例会抛错。`limit` 小于业务一次要扣的 `amount` 时，带 `amount` 的 `consume` 会直接抛错，而不是返回 `allowed: false`。

## window

额度在什么时间范围内累计、何时清零。

| `mode` | 什么时候用 |
| --- | --- |
| `relative` | 从该键第一次消耗起算一段固定时长，窗内不续期 |
| `calendar` | 对齐某个时区的自然日或整点小时 |

相对窗口必填 `duration`：

```typescript
export const trialQuota = new Quota({
  store: cache,
  limit: 100,
  window: { mode: 'relative', duration: '1 hour' }, // [!code highlight]
});
```

日历窗口必填 `unit`，`timeZone` 建议显式写上，见上一节日历 demo。

`mode` 写错、相对窗时长不是正数、日历 `unit` 不是 `'hour'` / `'day'`，创建时都会失败。产品说「每天 10 条」却配了 `relative` + `'1h'`，用户一小时后又能再发 10 条，和「自然日」不是一回事。

## keyPrefix

缓存里用来区分不同业务额度的前缀。默认 `quota`。

同一份 `Caching` 上同时跑「短信日额度」和「试用 API 额度」时，各用各的前缀：

```typescript
export const trialApiQuota = new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

改前缀等于换了一套数据：旧前缀下尚未清零的用量，新实例读不到。上线改名要当迁移做，或等旧窗口自然结束。

## 和限速、尝试次数怎么分工

| 场景 | 用什么 |
| --- | --- |
| 接口被刷、按 IP / API Key 卡请求次数 | [请求限速](/zh/web/security/rate-limit) |
| 同一账号密码试错、撞线冷却 | [尝试次数限制](/zh/web/security/attempt-limit) |
| 业务时段额度（日发信、试用积分） | 本页 `Quota` |

三者都依赖共享 `Caching`，可以挂同一实例。发短信接口常常：HTTP 限速挡刷接口，Quota 挡「这个手机号今天发太多」，验证码挑战见 [一次性验证码挑战](/zh/web/security/otp-challenge)。
