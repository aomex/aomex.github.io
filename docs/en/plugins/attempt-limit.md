---
outline: deep
---

# Attempt limit

Wrong password on login, checking the old PIN before rebinding—cases where you allow only a few tries in a window, then cool down for a while, keyed by a **business key** (email, user id, `user:1:ip:…`). This is not HTTP QPS limiting ([rate limit](/en/plugins/rate-limit)).

`@aomex/attempt-limit` only tracks quota and lockout on shared [`Caching`](/en/core/cache). It does **not** verify credentials. Flow: `consume` before verify → compare → `clear` on success.

```bash
pnpm add @aomex/attempt-limit
```

## Create one instance at the composition root

Create once in the service layer. `store`, `limit`, `window`, and `lockout` are all required—there is no “minimal default quota.”

```typescript
// src/services/login-attempts.service.ts
import { AttemptLimit } from '@aomex/attempt-limit';
import { cache } from '@/cache';

export const loginAttempts = new AttemptLimit({
  // [!code focus:6]
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

`limit` is how many **`consume` calls** are allowed in the window (positive integer). `window.duration` / `lockout` accept [`DurationInput`](/en/core/cache#duration-durationinput); fractional milliseconds are **ceiled** (atomic expiry needs positive integers).

## Login: consume → verify → clear

**You** normalize the key before passing (email case, phone country code, etc.); empty string throws. Call `consume` first: only then compare the password; on success you must `clear`, or the lockout written on the last consume stays in the way.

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
      // retryAfter: suggested wait in ms (lockout remaining)
      ctx.throw(429, {
        code: 'LOGIN_LOCKED',
        message: 'Too many attempts, try again later',
      });
    }

    const ok = await verifyPassword(ctx.body.email, ctx.body.password);
    if (!ok) {
      // Quota already consumed; do not expose remaining (anti-enumeration)
      ctx.throw(401, {
        code: 'BAD_CREDENTIALS',
        message: 'Invalid account or password',
      });
    }

    await loginAttempts.clear(ctx.body.email);
    ctx.send({ ok: true });
  },
});
```

Semantics:

- Already in lockout, or concurrency exhausted the quota: `allowed: false` with `retryAfter`—do **not** compare the password.
- The consume that reaches `count === limit` is still `allowed: true` (this round may compare) and writes lockout; success must `clear`, failure leaves cooldown in effect.
- On failure you do **not** call a separate “record failure”—quota was already taken in `consume`.

## Read-only probe: check

`check(key)` does not write cache: whether you can still try, remaining count, or lockout remaining. For server logs / trusted admin UIs; do **not** return `remaining` to anonymous clients, and it **cannot** replace `consume` as the gate.

```typescript
const snapshot = await loginAttempts.check(email);
if (!snapshot.allowed) {
  logger.info({ email, retryAfter: snapshot.retryAfter }, 'login locked');
}
```

## Constructor options

### store

Counts and lockout live on this [`Caching`](/en/core/cache). Multi-process / multi-replica must share one backend (often Redis), or quotas only apply on one machine. Same instance as Session / Abuse / rate limit is fine.

### limit

Max consumes in the window; after that, `lockout`. Must be a positive integer.

### window

Consume counting window:

| `mode`    | Behavior                                                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `fixed`   | First `consume` opens the window; counts accumulate; whole window clears when it expires (mid-window consumes do **not** renew TTL) |
| `sliding` | Every `consume` resets expiry to `duration`                                                                                         |

```typescript
new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'sliding', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

Password login usually uses `fixed` (e.g. 5 tries / 15 minutes); use `sliding` when “as long as they keep trying, keep extending the window.”

### lockout

Ban duration after hitting the limit, separate from the count window. While lockout is active, `consume` / `check` deny.

### keyPrefix

Cache key prefix fragment, default **`attempt-limit`**. Change it when several unrelated attempt businesses share one `Caching` (login vs payment PIN).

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

Fires when lockout is **first** written (only the winner under concurrency). Count and ban are already committed; throwing in the callback does **not** change `consume`’s result. Good for audit logs / alerts—do not reinvent the gate here.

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

## vs rate limit and OTP

| Scenario                                | Use                                        |
| --------------------------------------- | ------------------------------------------ |
| Interface flooding, QPS by IP / API Key | [Rate limit](/en/plugins/rate-limit)       |
| Password tries per account + lockout    | **This page** `AttemptLimit`               |
| SMS / email OTP challenge               | [OTP challenge](/en/plugins/otp-challenge) |

All three need shared `Caching`; key spaces differ, so one instance is fine.

## Next

- [Rate limit](/en/plugins/rate-limit)
- [OTP challenge](/en/plugins/otp-challenge)
- [Cache](/en/core/cache)
- [Auth](/en/plugins/auth)
