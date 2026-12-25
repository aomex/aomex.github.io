---
outline: deep
---

# 一次性验证码挑战

注册、找回密码、换绑手机这类流程要发短信 / 邮件验证码：先登记挑战，再签发明文码发出去，最后校验并消费。`@aomex/otp-challenge` 只管**挑战态**（缓存里的登记、冷却、错误次数、HMAC），**不负责**发信——邮件 / 短信由你自己接。

```bash
pnpm add @aomex/otp-challenge
```

依赖一份共享的 [`Caching`](/zh/core/cache)（生产多用 Redis），以及服务器侧的 **pepper**（HMAC 密钥）：缓存里只存码的哈希，明文码只在 `issue` 成功时返回一次。

## 组合根建一份实例

在服务层（或 `src/services`）创建一次，全站共用。先能跑的最小配置只要 **`store` + `pepper`**；其余选项有默认值，下面一节再逐项配。

```typescript
// src/services/otp.service.ts
import { OtpChallenge } from '@aomex/otp-challenge';
import { cache } from '@/services/cache.service';

type OtpPayload =
  { action: 'register' } | { action: 'reset-password'; userId: number };

// [!code focus:4]
export const otp = new OtpChallenge<OtpPayload>({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

`payload` 必须以 `action` 字段区分场景；`verify` 时按传入的 `expected.action` 收窄类型。

## 三步：create → issue → verify

1. **`create`**：登记挑战（此时还没有可用码，`status: 'pending'`），得到 `challengeId`
2. **`issue`**：占住该 destination 的冷却，生成数字码并写入哈希；成功才返回明文 `code`（只此刻有）
3. **`verify`**：比对码与 `expected`，成功则消费挑战（键删除）

发注册码：

```typescript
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
    // [!code focus:18]
    const { challengeId } = await otp.create({
      destination: ctx.body.email,
      ip: ctx.request.ip,
      payload: { action: 'register' },
    });

    const issued = await otp.issue(challengeId);
    if (!issued.ok) {
      // cooling_down / challenge_not_found：对外统一「稍后重试」，倒计时用 issued.cooldown
      ctx.throw(429, { code: 'OTP_COOLDOWN', message: '请稍后再试' });
    }

    await sendMail(ctx.body.email, issued.code); // 明文码勿写进日志
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

校验：

```typescript
router.post('/auth/register/verify-code', {
  mount: [
    body({
      challengeId: rule.string(),
      code: rule.string(),
    }),
  ],
  action: async (ctx) => {
    // [!code focus:12]
    const result = await otp.verify(ctx.body.challengeId, {
      code: ctx.body.code,
      expected: {
        action: 'register',
        ip: ctx.request.ip, // 登记时绑了 IP，这里必须相同
      },
    });

    if (!result.ok) {
      // reason 供日志 / 分支；对外别枚举，防探测
      ctx.throw(400, { code: 'OTP_INVALID', message: '验证码无效' });
    }

    // result.payload.action 已收窄为 'register'
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

无浏览器 IP 的场景（队列、CLI）在 `create` 时显式传 `ip: null`；那时 `verify` 的 `expected` **不要**带 `ip`，否则会 `ip_mismatch`。

`verify` 第二个参数：`code` 是用户输入的明文码（字符串）；`expected.action` 必填；`expected.destination` / `expected.ip` 可选——传了须与 `create` 登记一致（destination 同一套规范化）。省略 destination 时跳过比对，成功结果里仍有 `result.destination`。

## 不想发信时的假成功：touchCooldown

风控判定「今天额度用完」或测试环境跳过真实短信时，仍应对该 destination 写入冷却，避免被刷。用 **`touchCooldown`**：与 `issue` 一样用 `setIfNotExists` 占冷却，**不会**签发码，也不会把失败次数清掉。已在冷却中则保持原剩余时间，不会被反复调用续期。

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

查询冷却：`isCoolingDown(destination)` / `cooldownRemaining(destination)`；实例上的 `otp.cooldown` / `otp.ttl` 是默认毫秒值，方便假成功响应对齐倒计时。

`view(challengeId)` 只读挑战视图（不含哈希；不存在或已过期为 `null`）——不签发、不校验、不消费。`delete(challengeId)` 删挑战与失败计数，**不**动 destination 冷却。

## 构造参数：逐项怎么配

### store（必填）

**是干什么的：** 挑战、失败次数、destination 冷却都落在这份 [`Caching`](/zh/core/cache) 上。多进程 / 多副本必须共享同一套后端（常见 Redis），否则冷却与「一码一用」只在本机生效。

**怎么写：** 组合根先 `new Caching(adapter)`，再传给 `store`——和 Session / Abuse 用**同一实例**，别另起一份 memory。

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';
import { OtpChallenge } from '@aomex/otp-challenge';

const cache = new Caching(new CacheRedisAdapter({/* … */}));

export const otp = new OtpChallenge({
  store: cache, // [!code highlight]
  pepper: process.env['OTP_PEPPER']!,
});
```

本地单测可用 memory；生产漏换成 Redis、却按「全集群冷却」预期排障，会以为限流坏了。

### pepper（必填）

**是干什么的：** 服务器侧 HMAC 密钥。缓存里存的是码的哈希，不是明文。即便 Redis 泄露，只要 pepper 没丢，攻击者也很难离线穷举短验证码。

**怎么写：** 从环境变量或密钥管理注入（`process.env` 用下标）。空串 / 纯空白会在构造时抛错。`issue` **始终**用当前 `pepper` 写新哈希。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!, // [!code highlight]
});
```

::: warning
禁止把 pepper 写死在仓库或用可猜的弱值。轮换时不要直接改掉唯一一把钥而不配 `previousPeppers`，否则过渡期内已发出、尚未验证的码会全部验不过。
:::

### previousPeppers

**是干什么的：** pepper 轮换时的**过渡期旧钥列表**。仅 `verify` 会按「当前 pepper → 旧钥」顺序尝试；`issue` 仍只写当前钥。条目不能为空或纯空白；与当前 `pepper` 相同的项会被忽略。比对会跑完全部钥再返回，降低「第几把钥命中」的计时差异。

**什么时候用：** 你更换了 `OTP_PEPPER`，但线上还有未过期挑战是用旧钥签发的。过渡期结束后可从列表拿掉旧钥。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

不配则只有当前钥能验过——密钥一换，旧挑战立刻全部失败。

### ttl

**是干什么的：** 挑战在缓存里能活多久（登记后到自动消失）。默认 **`10 minutes`**，可写毫秒或 `'10m'` / `'15 minutes'` 这类 [`DurationInput`](/zh/core/cache#时长-durationinput)。必须大于 0，否则构造抛错。

**什么时候改：** 短信延迟大、用户填码慢 → 略加大（如 `'15 minutes'`）；安全要求更紧、码应尽快作废 → 略减小。实例上的 `otp.ttl` 是解析后的毫秒数。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

单次 `create` 还可以传自己的 `ttl`，只影响这一次挑战，见下文 [create 入参](#create-入参)。

### cooldown

**是干什么的：** 同一 `destination`（邮箱 / 手机号）两次**发码**之间的最短间隔。`issue` 与 `touchCooldown` 都用 `setIfNotExists` 占冷却键——**占住后不可续期**，已在冷却中再调只会读到剩余时间。默认 **`90s`**，必须大于 0。

**什么时候改：** 运营商限流严、怕刷信 → 加大（如 `'2 minutes'`）；产品要「60 秒可重发」→ 写成 `'60s'`，并与前端倒计时用 `issued.cooldown` / `otp.cooldown` 对齐。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

冷却按 destination 计，**不是**按 `challengeId`。用户狂点「重新发送」会拿到 `cooling_down`；假发送路径务必走 `touchCooldown`，否则额度耗尽时仍可能被刷真实短信通道。

### maxAttempts

**是干什么的：** **单次挑战**允许的错误校验次数上限（按 `challengeId` 计数，不是按 destination）。默认 **`5`**，须为正整数。占座在哈希比对**之前**完成：超额请求直接 `too_many_attempts`，不再耗比对算力。成功 `issue` 会清掉该挑战的失败计数（便于冷却结束后重签）。

**什么时候改：** 6 位码暴力空间仍不小，默认 5 通常够用；若 `codeLength` 降到 4，应**收紧**次数或配合更短 `ttl`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

次数用尽后该挑战再验只会 `too_many_attempts`；用户要重来须重新 `create` + `issue`（并受 cooldown 约束）。别把 maxAttempts 理解成「每个手机号每天总共几次」——日额度要你自己在业务层做。

### codeLength

**是干什么的：** 数字验证码位数。默认 **`6`**，允许范围 **4～12**（整数）。默认不带前导零（首位 1～9，均匀取自 `10^(n-1) … 10^n - 1`），避免 JSON / 数字校验把 `000042` 收成 `42`。若必须固定含前导零的 n 位串，再开下面的 `leadingZero`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

位数越短越要配更严的 `maxAttempts` / `cooldown` / `ttl`。超出 4～12 会在构造时抛错。

### leadingZero

**是干什么的：** 是否允许前导零。默认 **`false`**：码恒为 n 位且首位非 0。设为 **`true`** 时均匀取自 `0 … 10^n - 1` 再左补零（如 `000042`）——路由上请用 `rule.string()` 收码，别用 number，也别 `Number(code)`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

多数短信 / 邮件场景保持默认即可；只有产品强制「始终显示 n 位、含前导零」时再打开。

### keyPrefix

**是干什么的：** 缓存键的前缀片段，默认 **`otp-challenge`**。内部会再拼 `challenge` / `attempts` / `cooldown` 等段。同一 `Caching` 上若跑多套互不相关的验证码业务（或担心与其它模块键冲突），换成自己的前缀。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

改前缀等于换了一套键空间：旧前缀下未过期的挑战不会被新实例读到。上线改名要当迁移做，或等旧 TTL 自然掉光。

## create 入参

`create` 登记一条尚未签发的挑战（`pending`），返回 `{ challengeId }`。

### destination

投递目标（邮箱 / 手机号等），由**你**先规范化再传入（大小写、区号、去空格）。空串会抛错。冷却键按 destination 的哈希计——同一逻辑目标请始终传同一规范化字符串，否则冷却形同虚设。`verify` 时可再传 `expected.destination` 做二次确认；不一致则 `destination_mismatch`，省略则跳过比对。

### payload

业务载荷，**必须**带可判别的 `action`（建议用字面量联合）。`verify` 时传入 `expected.action`，成功结果里的 `payload` 会按该 action 收窄。别把密码等敏感字段塞进 payload——它会进缓存。

### ip

客户端 IP 绑定。有浏览器请求时传 `ctx.request.ip`（先配好 [`proxyIP`](/zh/web/#proxyip)）；队列 / CLI 等无 IP 场景显式传 **`null`**。登记了 IP 后，`verify` 的 `expected.ip` 必须相同（漏传也失败）；登记为 `null` 时若仍传 `expected.ip` 会 `ip_mismatch`。

### ttl（可选，覆盖实例默认）

只拉长 / 缩短**这一次**挑战的存活，不影响实例默认，也不影响 cooldown。

```typescript
const { challengeId } = await otp.create({
  // [!code focus:8]
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // 本次更久；省略则用构造时的 ttl
});
```

## verify 的 reason（对内用）

失败结果是 `{ ok: false, reason }`。**别把 reason 原样返回给终端用户**（反枚举时对外统一成验证失败即可）：

| reason                                                     | 含义                                                                 |
| ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `challenge_not_found`                                      | 不存在、已过期，或成功后已被消费                                     |
| `code_not_issued`                                          | 还在 `pending`（create 后尚未成功 issue；或只 touchCooldown 假成功） |
| `invalid`                                                  | 码错，且尚未达 `maxAttempts`                                         |
| `action_mismatch` / `destination_mismatch` / `ip_mismatch` | 与登记不一致                                                         |
| `too_many_attempts`                                        | 错误次数已满（占座在哈希比对前完成，超额不再耗比对算力）             |

未签发前即使 action / IP 不对，也先返回 `code_not_issued`，避免用 reason 探测挑战内容。

## 下一步

- 共享缓存：[缓存](/zh/core/cache)（`setIfNotExists` / `setIfExists`）
- 登录会话：[Session 策略](/zh/web/auth/auth-session-strategy)
- 统一鉴权入口：[Auth](/zh/web/auth/)
- 错误信封：[错误格式](/zh/web/errors)
