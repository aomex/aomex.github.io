---
outline: deep
---

# OTP challenge

Flows like sign-up, password reset, or rebinding a phone need SMS or email verification codes: register a challenge, issue a plaintext code to send, then verify and consume it. `@aomex/otp-challenge` only manages **challenge state** (cache registration, cooldown, failure counts, HMAC)—it does **not** send mail or SMS; you wire that yourself.

```bash
pnpm add @aomex/otp-challenge
```

You need shared [`Caching`](/en/core/cache) (Redis in production is typical) and a server-side **pepper** (HMAC secret): only code hashes live in the cache; plaintext codes are returned once from a successful `issue`.

## One instance at the composition root

Create it once in the service layer (or `src/services`) and reuse site-wide. The smallest working setup needs only **`store` + `pepper`**; everything else has defaults—configure each option in the section below.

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

`payload` must distinguish scenarios with an `action` field; at `verify`, narrow types using the `expected.action` you pass.

## Three steps: create → issue → verify

1. **`create`**: register a challenge (no usable code yet, `status: 'pending'`), get `challengeId`
2. **`issue`**: take the destination cooldown slot, generate a numeric code and store its hash; on success only, return plaintext `code` (only at this moment)
3. **`verify`**: compare code and `expected`; on success consume the challenge (key deleted)

Sending a registration code:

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
      // cooling_down / challenge_not_found: tell clients "try later"; countdown via issued.cooldown
      ctx.throw(429, {
        code: 'OTP_COOLDOWN',
        message: 'Please try again later',
      });
    }

    await sendMail(ctx.body.email, issued.code); // never log plaintext codes
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

Verification:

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
        ip: ctx.request.ip, // if IP was bound at create, must match here
      },
    });

    if (!result.ok) {
      // reason for logs / branching; do not expose raw reasons to clients (anti-enumeration)
      ctx.throw(400, {
        code: 'OTP_INVALID',
        message: 'Invalid verification code',
      });
    }

    // result.payload.action is narrowed to 'register'
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

Without a browser IP (queue, CLI), pass `ip: null` at `create`; then do **not** pass `ip` in `verify` `expected`, or you get `ip_mismatch`.

The second argument to `verify`: `code` is the user’s plaintext input (string); `expected.action` is required; `expected.destination` / `expected.ip` are optional—when passed they must match `create` registration (same destination normalization). Omitting destination skips comparison; on success you still get `result.destination`.

## Fake success without sending: touchCooldown

When risk controls block sending for the day or you skip real SMS in tests, still write cooldown for that destination to limit abuse. Use **`touchCooldown`**: like `issue`, it uses `setIfNotExists` for cooldown—**no** code is issued and failure counts are **not** cleared. If already cooling down, remaining time is kept (repeated calls do not extend it).

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

Query cooldown: `isCoolingDown(destination)` / `cooldownRemaining(destination)`; `otp.cooldown` / `otp.ttl` on the instance are default millisecond values for aligning fake-success responses.

`view(challengeId)` is a read-only challenge view (no hash; `null` if missing or expired)—does not issue, verify, or consume. `delete(challengeId)` removes the challenge and failure counter, **not** destination cooldown.

## Constructor options, one by one

### store (required)

**What it does:** Challenges, failure counts, and destination cooldown all live on this shared [`Caching`](/en/core/cache). Multi-process / multi-replica deployments must use the same backend (Redis is typical); otherwise cooldown and one-time use only apply on one machine.

**How to set it:** `new Caching(adapter)` at the composition root, then pass it as `store`—the **same instance** as Session / Abuse, not a separate in-memory cache.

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

In-memory is fine for local unit tests; if you ship production without Redis but expect cluster-wide cooldown, you will think rate limiting is broken.

### pepper (required)

**What it does:** Server-side HMAC secret. The cache holds code hashes, not plaintext. Even if Redis leaks, attackers struggle to offline-brute short codes while pepper stays secret.

**How to set it:** Inject from env or a secrets manager (use bracket access on `process.env`). Empty or whitespace-only values throw at construction. `issue` **always** writes hashes with the current `pepper`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!, // [!code highlight]
});
```

::: warning
Do not hard-code pepper in the repo or use weak guessable values. When rotating, do not replace the only key without `previousPeppers`, or every code already issued but not yet verified will fail during the transition.
:::

### previousPeppers

**What it does:** **Transition old keys** when rotating pepper. Only `verify` tries current pepper then old keys; `issue` still writes only with the current key. Entries cannot be empty or whitespace; items identical to current `pepper` are ignored. Comparison runs through all keys before returning, reducing timing leaks about which key matched.

**When to use:** You changed `OTP_PEPPER` but still have unexpired challenges issued with the old key. Remove old keys from the list after the transition ends.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

Without this, only the current key verifies—after rotation, old challenges fail immediately.

### ttl

**What it does:** How long a challenge stays in the cache (from registration until it disappears). Default **`10 minutes`**; accepts milliseconds or [`DurationInput`](/en/core/cache#durationinput) strings like `'10m'` / `'15 minutes'`. Must be greater than 0 or construction throws.

**When to change:** Slow SMS or slow users typing → increase slightly (e.g. `'15 minutes'`); tighter security, codes should expire sooner → decrease. `otp.ttl` on the instance is the resolved milliseconds.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

A single `create` can pass its own `ttl` for that challenge only—see [create arguments](#create-arguments) below.

### cooldown

**What it does:** Minimum gap between **sends** for the same `destination` (email / phone). Both `issue` and `touchCooldown` use `setIfNotExists` on the cooldown key—**once set it cannot be extended**; calling again while cooling only reads remaining time. Default **`90s`**; must be greater than 0.

**When to change:** Carrier rate limits or abuse worries → increase (e.g. `'2 minutes'`); product wants “resend in 60s” → use `'60s'` and align the UI countdown with `issued.cooldown` / `otp.cooldown`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

Cooldown is per destination, **not** per `challengeId`. Hammering “resend” yields `cooling_down`; on fake-send paths use `touchCooldown`, or quota exhaustion may still let someone hammer your real SMS channel.

### maxAttempts

**What it does:** Max failed **verify** attempts per challenge (counted by `challengeId`, not destination). Default **`5`**; must be a positive integer. The check runs **before** hash compare: over limit returns `too_many_attempts` without spending compare work. A successful `issue` clears failure count for that challenge (so you can re-issue after cooldown).

**When to change:** Six-digit codes have large space; default 5 is usually enough. If `codeLength` drops to 4, **tighten** attempts and/or shorten `ttl`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

After exhaustion, further verify on that challenge only returns `too_many_attempts`; the user must `create` + `issue` again (subject to cooldown). Do not treat `maxAttempts` as “per phone per day”—daily quotas are your business layer.

### codeLength

**What it does:** Digits in the numeric code. Default **`6`**, allowed **4–12** (integer). By default codes have **no leading zeros** (first digit 1–9, uniform in `10^(n-1) … 10^n - 1`), avoiding JSON / numeric validation turning `000042` into `42`. Enable `leadingZero` below if you need a fixed n-digit string with leading zeros.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

Shorter codes need stricter `maxAttempts` / `cooldown` / `ttl`. Outside 4–12 throws at construction.

### leadingZero

**What it does:** Whether leading zeros are allowed. Default **`false`**: codes are always n digits with a non-zero first digit. When **`true`**, values are uniform in `0 … 10^n - 1` then left-padded (e.g. `000042`)—collect codes with `rule.string()` on routes, not as numbers, and do not use `Number(code)`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

For most SMS / email flows keep the default; turn this on only when the product requires “always n digits, including leading zeros.”

### keyPrefix

**What it does:** Prefix segment for cache keys, default **`otp-challenge`**. Internally appends `challenge` / `attempts` / `cooldown` segments. On one `Caching` instance, if you run unrelated OTP flows or fear clashes with other modules, use your own prefix.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

Changing prefix is a new key namespace: challenges under the old prefix are invisible to the new instance. Treat renames as migration or wait for old TTL to expire.

## create arguments

`create` registers a challenge that is not issued yet (`pending`) and returns `{ challengeId }`.

### destination

Delivery target (email, phone, etc.)—**you** normalize before passing (case, country code, strip spaces). Empty string throws. Cooldown keys hash `destination`; always pass the same normalized string for the same logical target or cooldown is ineffective. At `verify` you may pass `expected.destination` for a double-check; mismatch yields `destination_mismatch`, omitting it skips comparison.

### payload

Business payload; **must** include a discriminable `action` (literal union recommended). Pass `expected.action` at `verify`; on success, `payload` narrows to that action. Do not put passwords or other secrets in `payload`—it goes to the cache.

### ip

Client IP binding. For browser requests pass `ctx.request.ip` (configure [`proxyIP`](/en/web/#proxyip) first); for queue / CLI with no IP pass **`null`**. If you bound IP at create, `expected.ip` at verify must match (omitting it also fails); if create used `null`, passing `expected.ip` yields `ip_mismatch`.

### ttl (optional, overrides instance default)

Lengthen or shorten **this** challenge only; does not change the instance default or cooldown.

```typescript
const { challengeId } = await otp.create({
  // [!code focus:8]
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // longer this time; omit to use constructor ttl
});
```

## `verify` reasons (internal)

Failures are `{ ok: false, reason }`. **Do not return `reason` verbatim to end users** (use a generic failure message when hardening against enumeration):

| reason                                                     | Meaning                                                                                |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `challenge_not_found`                                      | Missing, expired, or already consumed after success                                    |
| `code_not_issued`                                          | Still `pending` (no successful issue after create; or touchCooldown-only fake success) |
| `invalid`                                                  | Wrong code, under `maxAttempts`                                                        |
| `action_mismatch` / `destination_mismatch` / `ip_mismatch` | Does not match registration                                                            |
| `too_many_attempts`                                        | Failure budget exhausted (checked before hash compare to save work)                    |

Before a code is issued, mismatched action/IP still yield `code_not_issued` so reasons cannot probe challenge contents.

## Next steps

- Shared cache: [Cache](/en/core/cache) (`setIfNotExists` / `setIfExists`)
- Login sessions: [Session strategy](/en/web/auth/auth-session-strategy)
- Auth entry point: [Auth](/en/web/auth/)
- Error envelope: [Error format](/en/web/errors)
