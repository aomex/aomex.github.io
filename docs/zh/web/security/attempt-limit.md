---
outline: deep
---

# 尝试次数限制

登录时密码输错、换绑前校验旧口令：你希望一段时间里只许试几次，次数用完后再冷却一会儿。计数按业务键走：邮箱、用户 ID，或你自己拼的 `user:1`。按 IP / API Key 卡请求频率，见 [请求限速](/zh/web/security/rate-limit)。

`@aomex/attempt-limit` 只负责额度和冷却，数据落在共享的 [`Caching`](/zh/core/cache) 上。它不负责核对密码对不对。正确顺序必须是：**先 `consume` 扣一次额度 → 再比对密码 → 成功后 `clear`**。不要先核对密码，再按成败决定要不要 `consume`。

组合根里还没有 `cache` 时，先按 [缓存](/zh/core/cache) 建好 `src/services/cache.service.ts`。时长可以写 `'15m'`、`'30 minutes'` 或毫秒数，见 [缓存：时长 DurationInput](/zh/core/cache#时长-durationinput)。HTTP 服务还没跑起来时，先看 [Web 应用入口](/zh/web/)。

## 装包

在项目根目录执行：

```bash
pnpm add @aomex/attempt-limit
```

若还没有缓存包：

```bash
pnpm add @aomex/cache
```

## 在服务层建一份实例

`store`、`limit`、`window`、`lockout` 都必填，没有「先能跑的默认额度」。在 `src/services/` 下新建 `login-attempts.service.ts`：

```typescript
// src/services/login-attempts.service.ts
import { AttemptLimit } from '@aomex/attempt-limit';
import { cache } from '@/services/cache.service';

export const loginAttempts = new AttemptLimit({ // [!code focus:6]
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

- `limit: 5`：这个窗口里最多 `consume` 5 次
- `window`：这 5 次从什么时候开始算、怎么过期
- `lockout: '30m'`：第 5 次扣完后，冷却 30 分钟；冷却期间再 `consume` 会直接拒绝

全站登录共用这一份 `loginAttempts` 即可，不要在每个路由文件里再 `new` 一次。

## 登录：先 consume，再验密，成功后 clear

打开或新建 `src/routers/auth.router.ts`。下面用 `verifyPassword` 代表你自己的验密函数——请换成项目里真实的用户服务。键由你规范化后再传入：邮箱建议先转小写、去掉首尾空格；空字符串会抛错。

```typescript
// src/routers/auth.router.ts
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { loginAttempts } from '@/services/login-attempts.service';
import { verifyPassword } from '@/services/user.service';

export const router = new Router();

router.post('/auth/login', {
  mount: [
    body({
      email: rule.email(),
      password: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const email = ctx.body.email.trim().toLowerCase();
    const gate = await loginAttempts.consume(email); // [!code focus:17]
    if (!gate.allowed) {
      // retryAfter：建议再等待的毫秒数（冷却剩余时间）
      return ctx.throw(429, {
        code: 'LOGIN_LOCKED',
        message: '尝试过多，请稍后再试',
      });
    }

    const ok = await verifyPassword(email, ctx.body.password);
    if (!ok) {
      // 额度已在 consume 时扣过；对外不要返回 remaining，避免被试探出还剩几次
      return ctx.throw(401, { code: 'BAD_CREDENTIALS', message: '账号或密码错误' });
    }

    await loginAttempts.clear(email);
    ctx.send({ ok: true });
  },
});
```

启动应用后，用同一个邮箱连续提交错误密码：

1. 前几次应得到 **401**（账号或密码错误）
2. 第 5 次错误之后，再提交应得到 **429**
3. 冷却期间即使改对密码，也应继续 **429**，直到 `lockout` 结束
4. 在次数还没用完时输入正确密码，应登录成功；成功后再故意输错，额度应重新从满额算起（因为成功时调用了 `clear`）

`consume` 的返回值这样读：

| 字段 | 何时出现 | 含义 |
| --- | --- | --- |
| `allowed` | 总是有 | `true` 才能继续比对密码；`false` 时直接拒绝，不要再验密 |
| `remaining` | 仅 `allowed: true` | 扣掉本次之后还剩几次 |
| `count` | 仅 `allowed: true` | 已经消耗的次数（含本次） |
| `retryAfter` | 仅 `allowed: false` | 建议等待的毫秒数 |

已经在冷却中，或并发把次数耗穿：`allowed: false`。这时不要再比对密码。`count === limit` 的那一次消耗仍然 `allowed: true`（允许本轮比对），同时写入冷却。比对成功必须 `clear`，否则冷却会继续挡住后续登录；比对失败则冷却生效。失败路径不必再调一个「记失败」的方法——额度在 `consume` 时已经扣过。`clear` 除了登录成功，也可以用于改密成功、管理端解锁、OAuth 登录成功等，把该键的次数和冷却一起清掉。

memory 适配器重启即清空。多进程时必须共享同一份后端，否则换一台机器又能试满 5 次。

若先验密码再 `consume`，攻击者可以并行打出远超 `limit` 的猜测。务必先扣额度。冷却中的 429 响应里，不要把 `retryAfter` 以外的内部计数细节返回给浏览器。

## store

次数和冷却存在哪。必须是一份 [`Caching`](/zh/core/cache)。传入组合根那份 `cache`。

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache, // [!code highlight]
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

Session、限速、滥用防护用同一实例即可。不同业务各自有自己的键空间，不会和它们的数据搅在一起。

## limit

窗口内允许的 `consume` 次数上限。达到后进入 `lockout`。必须是正整数。登录口令常见 5 次；支付密码、二次验证可以更严，例如 3 次。

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 3, // [!code highlight]
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

写成 `0`、小数或负数，创建实例时就会抛错。配得太大（例如 100）挡不住撞库；配成 1 时，用户手滑一次就会进入冷却。

## window

消耗次数在多长时间内累计。对象里必填 `mode` 和 `duration`。

| `mode` | 行为 | 什么时候用 |
| --- | --- | --- |
| `fixed` | 第一次 `consume` 时开窗；窗内累加；到期整窗清零。中途再失败不会把窗口往后延 | 登录口令更常见：15 分钟内 5 次 |
| `sliding` | 每一次 `consume` 都把过期时间重新拨回 `duration` | 需要「只要还在试，窗口就一直往后顺延」 |

`duration` 可写 `'15m'`、`'15 minutes'` 或毫秒数。必须是正数时长，否则创建时抛错。

固定窗口（登录更常用）：

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

滑动窗口：

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'sliding', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

`mode` 写成别的字符串，创建时抛错。把登录窗口配成好几天，用户锁定期会被拉得很长；配成几秒，攻击者稍等就能再试一轮。`sliding` 下，攻击者只要间隔小于窗口就一直消耗，冷却触发会更黏。

## lockout

次数撞线之后，额外封禁多久。它和计数窗是分开的两段时间：15 分钟内错满 5 次，可以再冷却 30 分钟。必填，正数时长。冷却结束前，`consume` 都会返回 `allowed: false`。

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '1h', // [!code highlight]
});
```

`lockout` 写成 `'0'` 或负数，创建时抛错。冷却短于窗口时，窗口还没过完用户也可能已经能再试——这不一定错，但要和产品预期一致。登录成功却忘了 `clear`，用户会在冷却结束前一直 429。

## keyPrefix

缓存里用来区分不同业务尝试次数的前缀。默认 `attempt-limit`。

同一份 `Caching` 上要同时跑「登录试错」和「支付 PIN 试错」两套互不相关的计数时，各用各的前缀：

```typescript
export const payPinAttempts = new AttemptLimit({
  store: cache,
  limit: 3,
  window: { mode: 'fixed', duration: '10m' },
  lockout: '1h',
  keyPrefix: 'pay-pin-attempts', // [!code highlight]
});
```

改前缀等于换了一套数据：旧前缀下尚未过期的次数，新实例读不到。上线改名时，要么当迁移处理，要么等旧冷却自然结束。

## onLock

第一次写入冷却时触发的回调。参数是你传入的业务键，以及 `{ count, lockoutMs }`：`count` 是当时的消耗次数，`lockoutMs` 是冷却时长（毫秒）。不传时，撞线时什么额外的事也不做。

打审计日志、发告警时用它。次数和冷却在回调之前已经写好；回调里抛错不会改变 `consume` 的返回值。不要在回调里再决定「这次到底锁不锁」。并发时只有成功写下冷却的那一方会调用。

```typescript
import { logger } from '@/services/logger.service';

export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
  onLock: async (key, detail) => { // [!code focus:6]
    logger.warn(
      { key, count: detail.count, lockoutMs: detail.lockoutMs },
      'account locked',
    );
  },
});
```

连续输错触发冷却后，日志里应出现这条 warn。若回调里去调外部告警失败，用户侧仍应看到 429，而不是 500——请在回调内部自己接住告警错误。

## consume

业务校验之前先扣一次额度。传入你规范化后的业务键，返回是否允许继续。登录路由里已经演示过。支付 PIN 可以复用同一模式，只是换一份实例和键：

```typescript
const gate = await payPinAttempts.consume(`user:${userId}`);
if (!gate.allowed) {
  return ctx.throw(429, {
    code: 'PIN_LOCKED',
    message: '尝试过多，请稍后再试',
  });
}
```

`allowed: true` 才能继续验 PIN；次数用尽或还在冷却时走上面的 429。键为空或纯空白会抛错。不要把未规范化的邮箱直接当键：`Ada@example.com` 和 `ada@example.com` 会被当成两个人。

## clear

清掉该键当前的消耗计数和冷却。登录成功后的主路径必须调用；管理端「解锁这个账号」也可以直接调。

```typescript
router.post('/admin/users/:id/unlock-login', {
  action: async (ctx) => {
    const email = await loadUserEmail(ctx.params.id);
    await loginAttempts.clear(email.trim().toLowerCase()); // [!code highlight]
    ctx.send({ ok: true });
  },
});
```

解锁后再用该邮箱登录，不应再立刻 429。`clear` 一个本来就没有计数的键，不会报错。键同样不能为空。把 `loadUserEmail` 换成你项目里真正按用户 ID 取邮箱的函数。

## 和限速、额度、验证码怎么分工

| 场景 | 用什么 |
| --- | --- |
| 接口被刷、按 IP / API Key 卡请求次数 | [请求限速](/zh/web/security/rate-limit) |
| 同一账号密码试错、撞线冷却 | 本页 `AttemptLimit` |
| 业务时段额度（每天发几条短信、试用积分） | [时段业务额度](/zh/web/security/quota) |
| 短信 / 邮件验证码挑战 | [一次性验证码挑战](/zh/web/security/otp-challenge) |

它们都依赖共享 `Caching`，可以挂同一实例。登录接口常常同时挂一层较松的 HTTP 限速，再用本页按账号冷却。
