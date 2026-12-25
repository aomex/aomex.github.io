---
outline: deep
---

# Attempt limit

Wrong password at login, old password check before rebinding: you want only a few tries in a window, then a cooldown when the tries are used up. Counts follow a business key: email, user id, or a key you compose such as `user:1`. Capping request rate by IP / API Key is on [Rate limit](/en/web/security/rate-limit).

`@aomex/attempt-limit` only handles quota and cooldown; data lives on shared [`Caching`](/en/core/cache). It does not check whether the password is right. The order must be: **`consume` one try first → then compare the password → `clear` on success**. Do not check the password first, then decide whether to `consume` from the result.

If the composition root has no `cache` yet, set up `src/services/cache.service.ts` from [Cache](/en/core/cache). Durations can be `'15m'`, `'30 minutes'`, or milliseconds; see [Cache: DurationInput](/en/core/cache#durationinput). If the HTTP server is not running yet, see [Web app entry](/en/web/).

## Install

In the project root:

```bash
pnpm add @aomex/attempt-limit
```

If you do not have the cache package yet:

```bash
pnpm add @aomex/cache
```

## Create one instance in the service layer

`store`, `limit`, `window`, and `lockout` are all required; there is no “runnable default quota.” Create `login-attempts.service.ts` under `src/services/`:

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

- `limit: 5`: at most 5 `consume` calls in this window
- `window`: when those 5 start counting, and how they expire
- `lockout: '30m'`: after the 5th consume, cool down 30 minutes; another `consume` during cooldown is rejected

Share this one `loginAttempts` across site login; do not `new` it again in every route file.

## Login: consume first, then check the password, clear on success

Open or create `src/routers/auth.router.ts`. `verifyPassword` below stands for your own password check — replace it with the real user service. Normalize the key before you pass it: lowercase the email and trim spaces. An empty string throws.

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
      // retryAfter: suggested wait in milliseconds (remaining cooldown)
      return ctx.throw(429, {
        code: 'LOGIN_LOCKED',
        message: 'Too many attempts, try again later',
      });
    }

    const ok = await verifyPassword(email, ctx.body.password);
    if (!ok) {
      // The try was already spent in consume; do not return remaining, or probes can see how many tries are left
      return ctx.throw(401, { code: 'BAD_CREDENTIALS', message: 'Wrong account or password' });
    }

    await loginAttempts.clear(email);
    ctx.send({ ok: true });
  },
});
```

After the app starts, submit the wrong password for the same email in a row:

1. The first tries should return **401** (wrong account or password)
2. After the 5th failure, the next submit should return **429**
3. During cooldown, even the correct password should stay **429** until `lockout` ends
4. With tries still left, the correct password should log in; after success, a deliberate wrong password should start from a full quota again (because success called `clear`)

Read `consume`’s return value like this:

| Field | When it appears | Meaning |
| --- | --- | --- |
| `allowed` | Always | Continue password compare only when `true`; reject at once when `false`, and do not check the password |
| `remaining` | Only when `allowed: true` | Tries left after this consume |
| `count` | Only when `allowed: true` | Tries already spent (including this one) |
| `retryAfter` | Only when `allowed: false` | Suggested wait in milliseconds |

Already in cooldown, or concurrent requests spent the quota: `allowed: false`. Do not compare the password then. The consume that makes `count === limit` is still `allowed: true` (this round may compare) and writes cooldown at the same time. A successful compare must `clear`, or cooldown keeps blocking later logins; a failed compare leaves cooldown in place. The failure path does not need another “record failure” call — the try was already spent in `consume`. Besides a successful login, `clear` can also run after a successful password change, an admin unlock, a successful OAuth login, and similar, clearing both the count and the cooldown for that key.

The memory adapter clears on restart. Several processes must share one backend, or switching machines lets the attacker try 5 more times.

If you check the password first and then `consume`, an attacker can fire far more guesses than `limit` in parallel. Spend the quota first. On a cooldown 429, do not return internal count details other than `retryAfter` to the browser.

## store

Where counts and cooldown live. Must be a [`Caching`](/en/core/cache). Pass the composition-root `cache`.

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache, // [!code highlight]
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

Session, rate limit, and abuse protection can share the same instance. Different businesses have their own key spaces and do not mix data.

## limit

Maximum `consume` calls allowed in the window. After that, `lockout` starts. Must be a positive integer. Login passwords often use 5; payment passwords and second-factor can be tighter, for example 3.

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 3, // [!code highlight]
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

`0`, a fraction, or a negative throws when the instance is created. Too large (for example 100) does not stop credential stuffing; `1` puts the user in cooldown after one slip.

## window

How long spent tries accumulate. The object requires `mode` and `duration`.

| `mode` | Behavior | When to use |
| --- | --- | --- |
| `fixed` | The window opens on the first `consume`; counts add inside the window; the whole window clears when it ends. A later failure does not extend the window | More common for login passwords: 5 tries in 15 minutes |
| `sliding` | Every `consume` pushes expiry back by `duration` | You need “as long as they keep trying, the window keeps sliding” |

`duration` can be `'15m'`, `'15 minutes'`, or milliseconds. Must be a positive duration, or creation throws.

Fixed window (more common for login):

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

Sliding window:

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'sliding', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

Any other `mode` string throws when the instance is created. A login window of several days stretches the lock; a window of a few seconds lets an attacker wait a moment and try again. With `sliding`, as long as the gap is shorter than the window, tries keep counting, and cooldown sticks more readily.

## lockout

How long to lock after the count hits the line. This is separate from the count window: 5 failures in 15 minutes can then cool down 30 minutes. Required; a positive duration. Until cooldown ends, `consume` returns `allowed: false`.

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '1h', // [!code highlight]
});
```

`lockout` of `'0'` or a negative throws when the instance is created. Cooldown shorter than the window means the user may try again before the window ends — not necessarily wrong, but it should match product expectations. A successful login that forgets `clear` keeps returning 429 until cooldown ends.

## keyPrefix

Prefix that separates attempt counts for different businesses in the cache. Default `attempt-limit`.

When the same `Caching` must run “login tries” and “payment PIN tries” as two unrelated counters, give each its own prefix:

```typescript
export const payPinAttempts = new AttemptLimit({
  store: cache,
  limit: 3,
  window: { mode: 'fixed', duration: '10m' },
  lockout: '1h',
  keyPrefix: 'pay-pin-attempts', // [!code highlight]
});
```

Changing the prefix is a new data set: tries still unexpired under the old prefix are invisible to the new instance. On a rename in production, treat it as a migration, or wait for old cooldowns to end.

## onLock

Callback the first time cooldown is written. Arguments are the business key you passed, and `{ count, lockoutMs }`: `count` is the consume count at that moment, `lockoutMs` is the cooldown length in milliseconds. If you omit it, nothing extra happens when the line is crossed.

Use it for audit logs and alerts. Count and cooldown are already written before the callback; a throw in the callback does not change `consume`’s return value. Do not decide “should this lock” again inside the callback. Under concurrency, only the side that successfully wrote cooldown calls it.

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

After repeated failures trigger cooldown, the log should contain this warn. If an external alert in the callback fails, the user should still see 429, not 500 — catch the alert error inside the callback.

## consume

Spend one try before business validation. Pass the normalized business key; the return value says whether you may continue. The login route already showed this. A payment PIN can reuse the same pattern with a different instance and key:

```typescript
const gate = await payPinAttempts.consume(`user:${userId}`);
if (!gate.allowed) {
  return ctx.throw(429, {
    code: 'PIN_LOCKED',
    message: 'Too many attempts, try again later',
  });
}
```

Continue checking the PIN only when `allowed: true`; when tries are used up or cooldown is still on, take the 429 above. An empty or whitespace-only key throws. Do not use an un-normalized email as the key: `Ada@example.com` and `ada@example.com` count as two people.

## clear

Clears the current consume count and cooldown for that key. The success path after login must call it; an admin “unlock this account” can call it too.

```typescript
router.post('/admin/users/:id/unlock-login', {
  action: async (ctx) => {
    const email = await loadUserEmail(ctx.params.id);
    await loginAttempts.clear(email.trim().toLowerCase()); // [!code highlight]
    ctx.send({ ok: true });
  },
});
```

After unlock, login with that email should not 429 immediately. `clear` on a key that has no count does not error. The key still cannot be empty. Replace `loadUserEmail` with the function that actually loads email by user id in your project.

## How this splits from rate limit, quota, and OTP

| Scenario | Use |
| --- | --- |
| API flood, cap requests by IP / API Key | [Rate limit](/en/web/security/rate-limit) |
| Same account password tries, then cooldown | `AttemptLimit` on this page |
| Business quota in a time window (SMS per day, trial credits) | [Quota](/en/web/security/quota) |
| SMS / email OTP challenge | [OTP challenge](/en/web/security/otp-challenge) |

All of them depend on shared `Caching` and can use the same instance. Login APIs often also mount a looser HTTP rate limit, then cool down by account on this page.
