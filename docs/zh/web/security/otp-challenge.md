---
outline: deep
---

# 一次性验证码挑战

注册、找回密码、换绑手机时，你通常要发一条短信或邮件验证码：先在服务端登记这次挑战，再生成验证码发出去，最后让用户填回来核对。核对成功后，这条验证码就不能再用。

`@aomex/otp-challenge` 只管挑战状态：登记、冷却、错误次数、以及缓存里保存的校验材料。它不负责发信——邮件和短信通道由你自己接。数据落在共享的 [`Caching`](/zh/core/cache) 上。缓存里不存验证码明文，只存用服务器密钥算出来的校验值；明文验证码只在签发成功时返回一次，给你拿去发信。

组合根里还没有 `cache` 时，先按 [缓存](/zh/core/cache) 建好。生产多用 Redis，这样多台机器共享冷却和「一条验证码只能用一次」。准备一个服务器侧密钥，下文叫 **pepper**。放到环境变量里，例如 `.env` 的 `OTP_PEPPER`。不要写进仓库，也不要用 `123456` 这种好猜的值。客户端 IP 来自 `ctx.request.ip`，先配好 [proxyIP](/zh/web/#proxyip)。时长可写 `'10 minutes'`、`'90s'` 或毫秒数，见 [缓存：时长 DurationInput](/zh/core/cache#时长-durationinput)。HTTP 服务还没跑起来时，先看 [Web 应用入口](/zh/web/)。

## 装包

在项目根目录执行：

```bash
pnpm add @aomex/otp-challenge
```

若还没有缓存包：

```bash
pnpm add @aomex/cache
```

## 在服务层建一份实例

在 `src/services/otp.service.ts` 创建一次，全站共用。最小配置只要 **`store` + `pepper`**。其余选项有默认值，后面再逐项改。

`payload` 必须带 `action` 字段，用来区分「注册」还是「重置密码」。校验成功后，你会按传入的 `action` 拿到收窄后的类型。

```typescript
// src/services/otp.service.ts
import { OtpChallenge } from '@aomex/otp-challenge';
import { cache } from '@/services/cache.service';

type OtpPayload =
  | { action: 'register' }
  | { action: 'reset-password'; userId: number };

export const otp = new OtpChallenge<OtpPayload>({ // [!code focus:4]
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

本地启动前，确认进程能读到 `OTP_PEPPER`。脚手架常用 `--env-file-if-exists=.env`；若你直接跑 Node，先在当前 shell 里导出该变量。pepper 为空或纯空白时，创建实例会抛错，应用起不来。

默认：挑战存活 **10 分钟**，同一邮箱 / 手机号两次发码至少间隔 **90 秒**，单次挑战最多填错 **5** 次，验证码 **6** 位数字。

## 三步走通：create → issue → verify

`create` 登记挑战。这时还没有可用验证码，得到 `challengeId`。`issue` 为这个投递目标占住冷却，生成数字码。成功才返回明文 `code`（只在这一次拿得到）。`verify` 核对验证码和场景。成功后这条挑战被消费掉，不能再用第二次。

先做「发送注册验证码」。新建 `src/routers/auth.router.ts`。`sendMail` 换成你自己的发信函数：

```typescript
// src/routers/auth.router.ts
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { otp } from '@/services/otp.service';
import { sendMail } from '@/services/mail.service';

export const router = new Router();

router.post('/auth/register/send-code', {
  mount: [
    body({
      email: rule.email(),
    }),
  ],
  action: async (ctx) => {
    const email = ctx.body.email.trim().toLowerCase();
    const { challengeId } = await otp.create({ // [!code focus:16]
      destination: email,
      ip: ctx.request.ip,
      payload: { action: 'register' },
    });

    const issued = await otp.issue(challengeId);
    if (!issued.ok) {
      // cooling_down / challenge_not_found：对外统一「稍后重试」
      // 倒计时用 issued.cooldown（毫秒）
      return ctx.throw(429, { code: 'OTP_COOLDOWN', message: '请稍后再试' });
    }

    await sendMail(email, issued.code); // 明文验证码不要写进日志
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

再做「提交验证码」：

```typescript
router.post('/auth/register/verify-code', {
  mount: [
    body({
      challengeId: rule.string(),
      code: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const result = await otp.verify(ctx.body.challengeId, { // [!code focus:16]
      code: ctx.body.code,
      expected: {
        action: 'register',
        ip: ctx.request.ip, // 登记时绑了 IP，这里必须相同
      },
    });

    if (!result.ok) {
      // reason 留给日志和分支；对外不要逐条返回，避免被试探
      return ctx.throw(400, { code: 'OTP_INVALID', message: '验证码无效' });
    }

    // 这时 result.payload.action 的类型已是 'register'
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

把 `registerUser` 换成你的注册逻辑。本地若还没接邮件，可以暂时把验证码打到仅自己能看的开发日志里，不要把明文码返回给浏览器。

建议这样验收：

1. `POST /auth/register/send-code` 成功时，JSON 里有 `challengeId` 和 `cooldown`（默认大约 `90000` 毫秒）
2. 90 秒内对同一邮箱再发一次，应 **429**
3. 用错误验证码提交，应 **400**
4. 用正确验证码提交，应成功；同一 `challengeId` 再提交一次，应失败（已经用过）
5. 超过默认 10 分钟再提交，也应失败

`issue` 失败时：`reason` 为 `'cooling_down'` 表示还在冷却；`'challenge_not_found'` 表示挑战不存在或已过期。两种失败都带 `cooldown` 毫秒数，方便前端做倒计时。

没有浏览器 IP 的场景（队列、命令行）在 `create` 时显式传 `ip: null`。这时 `verify` 的 `expected` 不要带 `ip`，否则会失败。

`verify` 的第二个参数：

| 字段 | 必填 | 做什么 |
| --- | --- | --- |
| `code` | 是 | 用户输入的明文验证码，用字符串 |
| `expected.action` | 是 | 必须和 `create` 时 `payload.action` 一致 |
| `expected.destination` | 否 | 传入时必须和登记的投递目标一致（同一套规范化） |
| `expected.ip` | 否 | 登记了 IP 时必须传入相同值；漏传也失败 |

省略 `destination` 时不做投递目标比对，但成功结果里仍有 `result.destination`。

## view

只读查看某条挑战。不签发、不校验、不消费。返回值不含验证码，也不含缓存里的校验材料。挑战不存在或已过期时返回 `null`。

```typescript
router.get('/auth/otp/:challengeId', {
  action: async (ctx) => {
    const view = await otp.view(ctx.params.challengeId); // [!code highlight]
    if (!view) {
      return ctx.throw(404, '挑战不存在或已过期');
    }
    ctx.send({
      status: view.status,
      destination: view.destination,
      action: view.payload.action,
    });
  },
});
```

`status` 为 `'pending'` 表示已经 `create`、还没成功 `issue`；`'issued'` 表示已经签发过可用验证码。生产环境不要把这个只读接口公开给匿名用户，否则别人可以拿 `challengeId` 探测投递目标。排障时也可以在服务端直接调 `view`，不必做成公开路由。

## isCoolingDown 与 cooldownRemaining

查询某个投递目标是否还在发码冷却中，以及还剩多少毫秒。未在冷却中时，剩余时间为 `0`。

```typescript
const cooling = await otp.isCoolingDown(email);
const remainMs = await otp.cooldownRemaining(email);
ctx.send({ cooling, remainMs });
```

发码成功后立刻查询，`cooling` 应为 `true`，`remainMs` 应接近 `otp.cooldown`。

## cooldown 与 ttl

实例上的 `otp.cooldown`、`otp.ttl` 是解析后的毫秒数。你传入 `'90s'` 时，这里读到的是 `90000`。假发送、前端倒计时可以直接用这两个数字。

```typescript
ctx.send({
  cooldown: otp.cooldown,
  ttl: otp.ttl,
});
```

## touchCooldown

不签发验证码，只给这个投递目标写入冷却。风控判定「今天不能再发」、或测试环境跳过真实短信时使用，避免接口被刷。已经在冷却中再调用，不会把冷却时间重新加长，只返回当前剩余毫秒。

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

假成功路径如果既不 `issue` 也不 `touchCooldown`，攻击者可以不停打发送接口。`touchCooldown` 不会清掉已有的填错次数。

## delete

删掉这条挑战和它的填错计数。不会解除该投递目标的冷却。用户取消流程、或你确认这条挑战作废时调用。

```typescript
await otp.delete(challengeId);
const view = await otp.view(challengeId);
// view 应为 null；同一邮箱若刚发过码，仍可能处于冷却中
```

## store

挑战、填错次数、发码冷却都存在这份 [`Caching`](/zh/core/cache) 上。传入组合根那份 `cache`。多进程必须共享同一后端，否则 A 机器发的码 B 机器验不过，冷却也只在本机生效。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

本地单测可以用 memory。生产仍用 memory、却按「全集群冷却」去排障，会以为限流坏了。

## pepper

服务器侧密钥。缓存泄露但 pepper 没泄露时，攻击者很难离线穷举短验证码。从环境变量或密钥管理注入。`issue` 始终用当前这把 pepper 写入新的校验值。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

不要把 pepper 写死在仓库里。轮换密钥时，不要只改这一把、却不配下面的 `previousPeppers`，否则已经发出、用户还没填的验证码会全部失败。

## previousPeppers

轮换 pepper 时的旧密钥列表。只有 `verify` 会按「当前 pepper → 旧钥」去试；`issue` 仍然只用当前钥。不传时，只能用当前 pepper 校验。

你已经更换了 `OTP_PEPPER`，但线上还有未过期、用旧钥签发的挑战时，把旧钥放进列表。过渡期结束后，从列表里拿掉。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

列表里的每一项都不能是空串或纯空白。与当前 `pepper` 相同的项会被忽略。不配旧钥就直接换新钥，旧挑战会立刻全部验不过。

## ttl

挑战在缓存里能活多久。到期后 `view` 为 `null`，`verify` 失败。默认 `'10 minutes'`（实例上的 `otp.ttl` 为 `600000`）。必须是正数时长。

短信延迟大、用户填码慢，可略加大到 `'15 minutes'`；希望验证码尽快作废，可略减小。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

单次 `create` 还可以传入自己的 `ttl`，只影响这一条挑战，见后文。

## cooldown

同一个投递目标两次发码之间的最短间隔。`issue` 和 `touchCooldown` 都会占用这段冷却，占住之后不能靠再次调用续期。默认 `'90s'`（`otp.cooldown` 为 `90000`）。必须是正数时长。

运营商限流严、怕刷信，可加大到 `'2 minutes'`；产品要求 60 秒可重发，写成 `'60s'`，并让前端倒计时跟 `issued.cooldown` 对齐。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

冷却按投递目标计算。用户连点「重新发送」会得到冷却失败。

## maxAttempts

这一条挑战允许填错多少次。按 `challengeId` 计数。默认 `5`，必须是正整数。

6 位码配 5 次通常够用。若把位数降到 4，应同时收紧次数，或缩短 `ttl`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

次数用尽后，再提交只会失败。用户要重来，需要重新 `create` + `issue`，并且仍受冷却限制。成功的 `issue` 会清掉该挑战上已有的填错次数，方便冷却结束后重发。不要把 `maxAttempts` 理解成「每个手机号每天总共几次」——日额度请用 [时段业务额度](/zh/web/security/quota)。

## codeLength

数字验证码有几位。默认 `6`。允许范围是 **4～12** 的整数，超出范围创建时抛错。

默认不带前导零（首位是 1～9），避免有人把验证码当数字处理时，把 `000042` 收成 `42`。若产品要求固定 n 位、允许前导零，再打开下面的 `leadingZero`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

位数越短，越要配合更严的 `maxAttempts`、`cooldown` 和 `ttl`。

## leadingZero

是否允许验证码以 `0` 开头。默认 `false`。这时 6 位码不会出现 `000042` 这种形态。

设为 `true` 后，可能得到带前导零的码。路由上请用 `rule.string()` 接收，不要用 number，也不要 `Number(code)`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

多数短信 / 邮件场景保持默认即可。

## keyPrefix

缓存里用来区分不同验证码业务的前缀。默认 `otp-challenge`。

同一份 `Caching` 上要跑两套互不相关的验证码业务（例如登录验证码和支付验证码）时，各用各的前缀：

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

改前缀等于换了一套数据：旧前缀下尚未过期的挑战，新实例读不到。上线改名要当迁移做，或等旧挑战自然过期。

## create 入参

`create` 登记一条尚未签发的挑战，返回 `{ challengeId }`。

### destination

投递目标（邮箱、手机号等）。由你先规范化再传入：邮箱转小写、去掉空格，手机号统一区号。空串或纯空白会抛错。冷却按投递目标计算——同一个逻辑目标必须始终传同一串规范化结果，否则冷却形同虚设。

### payload

业务载荷，必须带可判别的 `action`。不要把密码等敏感字段放进 payload，它会进入缓存。校验成功后，用 `result.payload` 取回你登记时写入的数据。

### ip

有浏览器请求时传 `ctx.request.ip`。队列、命令行等没有 IP 的场景显式传 `null`。登记了 IP 之后，`verify` 必须带相同的 `expected.ip`。

### ttl

可选。只改变这一条挑战的存活时间，不影响实例默认值，也不影响冷却。

```typescript
const { challengeId } = await otp.create({
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // [!code highlight]
});
```

省略 `ttl` 时，使用构造时的实例默认值。

## verify 失败原因（只给服务端看）

失败时返回 `{ ok: false, reason }`。不要把 `reason` 原样返回给终端用户；对外统一成「验证码无效」即可。

| reason | 含义 |
| --- | --- |
| `challenge_not_found` | 不存在、已过期，或成功后已被消费 |
| `code_not_issued` | 还在等待签发：只 `create` 了，或只做了 `touchCooldown` 假成功 |
| `invalid` | 验证码不对，且尚未达到 `maxAttempts` |
| `action_mismatch` | 场景和登记时不一致 |
| `destination_mismatch` | 传入了 `expected.destination`，但和登记不一致 |
| `ip_mismatch` | IP 绑定未通过 |
| `too_many_attempts` | 这条挑战的填错次数已满 |

挑战尚未签发时，即使 `action` 或 IP 不对，也会先返回 `code_not_issued`，避免别人靠不同的失败原因去探测挑战内容。

服务端日志可以记录 `reason`，方便你区分「用户填错」和「挑战过期」：

```typescript
if (!result.ok) {
  logger.info({ reason: result.reason }, 'otp verify failed');
  return ctx.throw(400, { code: 'OTP_INVALID', message: '验证码无效' });
}
```

每天发送上限见 [时段业务额度](/zh/web/security/quota)。登录会话见 [Session 策略](/zh/web/auth/auth-session-strategy)。真实 IP 见 [proxyIP](/zh/web/#proxyip)。
