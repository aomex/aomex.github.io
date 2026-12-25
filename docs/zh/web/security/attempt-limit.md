---
outline: deep
---

# 尝试次数限制

登录输错密码、换绑前校验旧口令这类场景：需要「窗口内只许试几次，撞线后再冷却一段时间」，并按**业务键**（邮箱、用户 ID、`user:1:ip:…`）计数——不是按 HTTP 请求刷接口的 [请求限速](/zh/web/security/rate-limit)。

`@aomex/attempt-limit` 只管额度与冷却（落在共享 [`Caching`](/zh/core/cache)），**不负责**验密码本身。顺序必须是 **`consume` → 业务比对 → 成功 `clear`**；禁止先验密码再按成败决定是否 `consume`。

```bash
pnpm add @aomex/attempt-limit
```

## 组合根建一份实例

在服务层创建一次。`store`、`limit`、`window`、`lockout` 都必填——没有「先能跑的默认额度」。

```typescript
// src/services/login-attempts.service.ts
import { AttemptLimit } from '@aomex/attempt-limit';
import { cache } from '@/services/cache.service';

// [!code focus:6]
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

`limit` 是窗口内允许的 **`consume` 次数**（正整数）。`window.duration` / `lockout` 接受 [`DurationInput`](/zh/core/cache#时长-durationinput)；内部会把毫秒小数**向上取整**（原子过期只要正整数）。

## 登录：consume → 验密 → clear

键由**你**规范化后传入（邮箱大小写、手机号区号等），空串会抛错。先 `consume`：允许才比对密码；成功必须 `clear`，否则最后一次消耗写上的 lockout 会一直挡着。

```typescript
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
    // [!code focus:18]
    const gate = await loginAttempts.consume(ctx.body.email);
    if (!gate.allowed) {
      // retryAfter：建议等待的毫秒数（lockout 剩余）
      ctx.throw(429, {
        code: 'LOGIN_LOCKED',
        message: '尝试过多，请稍后再试',
      });
    }

    const ok = await verifyPassword(ctx.body.email, ctx.body.password);
    if (!ok) {
      // 额度已在 consume 扣过；对外别暴露 remaining，防探测
      ctx.throw(401, { code: 'BAD_CREDENTIALS', message: '账号或密码错误' });
    }

    await loginAttempts.clear(ctx.body.email);
    ctx.send({ ok: true });
  },
});
```

语义要点：

- 已在 lockout，或并发把次数耗穿：`allowed: false`，带 `retryAfter`——此时**不要**再比对密码。
- `count === limit` 的那一次消耗仍 `allowed: true`（允许本轮比对），同时写入 lockout；比对成功就要 `clear`，失败则冷却生效。
- 失败路径**不必**再调什么「记失败」——额度在 `consume` 时已经扣过。
- `clear` 除登录成功外，也可用于改密、管理端解锁、OAuth 等跨通道主动重置。

## 构造选项

### store

挑战计数与 lockout 都落在这份 [`Caching`](/zh/core/cache)。多进程 / 多副本必须共享同一后端（常见 Redis），否则额度只在本机生效。和 Session / Abuse / 限流用同一实例即可。

### limit

窗口内允许的消耗次数上限；达到后进入 `lockout`。须为正整数。

### window

消耗计数窗口：

| `mode`    | 行为                                                              |
| --------- | ----------------------------------------------------------------- |
| `fixed`   | 首次 `consume` 开窗，窗内累加，到期整窗清零（中途消耗**不**续期） |
| `sliding` | 每次 `consume` 都把过期拨回 `duration`                            |

```typescript
new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'sliding', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

登录口令更常见 `fixed`（15 分钟内 5 次）；需要「只要还在试就一直顺延窗口」再用 `sliding`。

### lockout

撞线后的封禁时长，与计数窗**分开**。写上 lockout 后，在冷却结束前 `consume` 都会拒绝。

### keyPrefix

缓存键前缀片段，默认 **`attempt-limit`**。同一 `Caching` 上要跑多套互不相关的尝试业务（登录 vs 支付 PIN）时换成自己的前缀。

```typescript
new AttemptLimit({
  store: cache,
  limit: 3,
  window: { mode: 'fixed', duration: '10m' },
  lockout: '1h',
  keyPrefix: 'pay-pin-attempts', // [!code highlight]
});
```

### onLock

**首次**写入 lockout 时触发（并发下只有抢到键的一方会调）。次数与封禁已经提交；回调抛错**不会**改变 `consume` 的返回值。适合打审计日志、告警，别在这里再改闸门逻辑。

```typescript
new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
  onLock: async (key, detail) => {
    // [!code focus:4]
    logger.warn(
      { key, count: detail.count, lockoutMs: detail.lockoutMs },
      'account locked',
    );
  },
});
```

## 和限流、OTP 怎么分工

| 场景                             | 用什么                                        |
| -------------------------------- | --------------------------------------------- |
| 接口被刷、按 IP / API Key 卡 QPS | [请求限速](/zh/web/security/rate-limit)            |
| 同一账号密码试错、撞线冷却       | **本页** `AttemptLimit`                       |
| 业务时段额度（日发信、试用积分） | [时段业务额度](/zh/web/security/quota)             |
| 短信 / 邮件验证码挑战            | [一次性验证码挑战](/zh/web/security/otp-challenge) |

都依赖共享 `Caching`；键空间不同，可挂同一实例。

## 下一步

- [请求限速](/zh/web/security/rate-limit)
- [时段业务额度](/zh/web/security/quota)
- [一次性验证码挑战](/zh/web/security/otp-challenge)
- [缓存](/zh/core/cache)
- [统一入口 Auth](/zh/web/auth/)
