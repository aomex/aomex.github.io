---
outline: deep
---

# One-time code challenge

On register, password reset, or phone rebind, you usually send an SMS or email code: register the challenge on the server, generate the code and send it, then have the user type it back. After a successful check, that code cannot be used again.

`@aomex/otp-challenge` only keeps challenge state: registration, cooldown, failed-attempt count, and the verify material stored in cache. It does not send mail or SMS — you wire those channels yourself. Data lives on shared [`Caching`](/en/core/cache). The cache does not store the code in plaintext; it stores a verify value computed with a server key. The plaintext code is returned once, on a successful issue, so you can send it.

If the composition root has no `cache` yet, set it up from [Cache](/en/core/cache). Production usually uses Redis so several machines share cooldown and “a code can be used once.” Prepare a server-side key; this page calls it **pepper**. Put it in an environment variable, for example `OTP_PEPPER` in `.env`. Do not commit it, and do not use a guessable value such as `123456`. Client IP comes from `ctx.request.ip`; configure [proxyIP](/en/web/#proxyip) first. Durations can be `'10 minutes'`, `'90s'`, or milliseconds; see [Cache: DurationInput](/en/core/cache#durationinput). If the HTTP server is not running yet, see [Web app entry](/en/web/).

## Install

In the project root:

```bash
pnpm add @aomex/otp-challenge
```

If you do not have the cache package yet:

```bash
pnpm add @aomex/cache
```

## Create one instance in the service layer

Create it once in `src/services/otp.service.ts` and share it site-wide. The minimum config is **`store` + `pepper`**. Other options have defaults; you change them later one by one.

`payload` must include an `action` field, to tell “register” from “reset password.” After a successful verify, you get a narrowed type from the `action` you passed.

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

Before you start locally, confirm the process can read `OTP_PEPPER`. Scaffolds often use `--env-file-if-exists=.env`; if you run Node directly, export the variable in the current shell first. An empty or whitespace-only pepper throws when the instance is created, and the app will not start.

Defaults: a challenge lives **10 minutes**, the same email / phone must wait at least **90 seconds** between issues, a challenge allows at most **5** wrong tries, and the code is **6** digits.

## Three steps: create → issue → verify

`create` registers the challenge. There is no usable code yet; you get a `challengeId`. `issue` occupies cooldown for this destination and generates a numeric code. Only on success does it return the plaintext `code` (you can get it only this once). `verify` checks the code and the scene. After success the challenge is consumed and cannot be used a second time.

First, “send a register code.” Create `src/routers/auth.router.ts`. Replace `sendMail` with your own mail function:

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
      // cooling_down / challenge_not_found: tell the client “try later”
      // countdown uses issued.cooldown (milliseconds)
      return ctx.throw(429, { code: 'OTP_COOLDOWN', message: 'Try again later' });
    }

    await sendMail(email, issued.code); // do not write the plaintext code to logs
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

Then “submit the code”:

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
        ip: ctx.request.ip, // create bound an IP; it must match here
      },
    });

    if (!result.ok) {
      // reason is for logs and branching; do not return each case, or probes can learn more
      return ctx.throw(400, { code: 'OTP_INVALID', message: 'Invalid code' });
    }

    // result.payload.action is typed as 'register' here
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

Replace `registerUser` with your register logic. If mail is not wired yet locally, you can log the code to a dev log only you can see; do not return the plaintext code to the browser.

Check it like this:

1. `POST /auth/register/send-code` on success has `challengeId` and `cooldown` in the JSON (default about `90000` milliseconds)
2. Send again to the same email within 90 seconds; you should get **429**
3. Submit a wrong code; you should get **400**
4. Submit the correct code; it should succeed. Submit the same `challengeId` again; it should fail (already used)
5. Submit after the default 10 minutes; it should also fail

When `issue` fails: `reason` `'cooling_down'` means still in cooldown; `'challenge_not_found'` means the challenge is missing or expired. Both failures include `cooldown` in milliseconds so the frontend can count down.

Scenes with no browser IP (queues, CLI) pass `ip: null` explicitly on `create`. Then `verify`’s `expected` should not include `ip`, or it fails.

`verify`’s second argument:

| Field | Required | What it does |
| --- | --- | --- |
| `code` | Yes | The plaintext code the user typed; a string |
| `expected.action` | Yes | Must match `payload.action` from `create` |
| `expected.destination` | No | When present, must match the registered destination (same normalization) |
| `expected.ip` | No | When an IP was registered, you must pass the same value; omitting it also fails |

If you omit `destination`, the destination is not compared, but a successful result still has `result.destination`.

## view

Read-only look at a challenge. Does not issue, verify, or consume. The return value has no code and no verify material from the cache. Missing or expired challenges return `null`.

```typescript
router.get('/auth/otp/:challengeId', {
  action: async (ctx) => {
    const view = await otp.view(ctx.params.challengeId); // [!code highlight]
    if (!view) {
      return ctx.throw(404, 'Challenge missing or expired');
    }
    ctx.send({
      status: view.status,
      destination: view.destination,
      action: view.payload.action,
    });
  },
});
```

`status` `'pending'` means `create` ran but `issue` has not succeeded yet; `'issued'` means a usable code was issued. In production, do not expose this read-only API to anonymous users, or others can probe destinations with a `challengeId`. While debugging you can call `view` on the server without making it a public route.

## isCoolingDown and cooldownRemaining

Ask whether a destination is still in send cooldown, and how many milliseconds remain. When not in cooldown, remaining time is `0`.

```typescript
const cooling = await otp.isCoolingDown(email);
const remainMs = await otp.cooldownRemaining(email);
ctx.send({ cooling, remainMs });
```

Query right after a successful send: `cooling` should be `true`, and `remainMs` should be close to `otp.cooldown`.

## cooldown and ttl

On the instance, `otp.cooldown` and `otp.ttl` are parsed milliseconds. If you passed `'90s'`, you read `90000` here. Fake sends and frontend countdowns can use these two numbers directly.

```typescript
ctx.send({
  cooldown: otp.cooldown,
  ttl: otp.ttl,
});
```

## touchCooldown

Does not issue a code; only writes cooldown for this destination. Use it when risk control says “no more sends today,” or when tests skip real SMS, so the send API cannot be flooded. Calling it while already in cooldown does not lengthen cooldown; it only returns the remaining milliseconds.

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

A fake-success path that neither `issue`s nor `touchCooldown`s lets an attacker keep hitting the send API. `touchCooldown` does not clear existing failed-attempt counts.

## delete

Deletes this challenge and its failed-attempt count. It does not lift cooldown for that destination. Call it when the user cancels, or when you confirm the challenge is void.

```typescript
await otp.delete(challengeId);
const view = await otp.view(challengeId);
// view should be null; the same email may still be in cooldown if a code was just sent
```

## store

Challenges, failed-attempt counts, and send cooldown all live on this [`Caching`](/en/core/cache). Pass the composition-root `cache`. Several processes must share one backend, or a code issued on machine A cannot be verified on machine B, and cooldown only applies on one machine.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

Local unit tests can use memory. Production still on memory, while you debug as if cooldown were cluster-wide, looks like rate limit is broken.

## pepper

Server-side key. If the cache leaks but pepper does not, an attacker has a hard time brute-forcing a short code offline. Inject it from an environment variable or a secret manager. `issue` always writes new verify material with the current pepper.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

Do not hard-code pepper in the repo. When you rotate the key, do not change only this one without setting `previousPeppers` below, or every unexpired code the user has not typed yet fails.

## previousPeppers

Old keys while you rotate pepper. Only `verify` tries “current pepper → old keys”; `issue` still uses only the current key. If you omit it, only the current pepper can verify.

You already replaced `OTP_PEPPER`, but production still has unexpired challenges issued with the old key: put the old key in the list. After the transition, remove it.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

Every item in the list must not be empty or whitespace-only. Items equal to the current `pepper` are ignored. Switching to a new key without the old keys makes old challenges fail immediately.

## ttl

How long a challenge lives in the cache. After expiry, `view` is `null` and `verify` fails. Default `'10 minutes'` (`otp.ttl` on the instance is `600000`). Must be a positive duration.

If SMS is slow or users type slowly, you can raise it a bit to `'15 minutes'`; if codes should die sooner, lower it a bit.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

A single `create` can also pass its own `ttl`, which affects only that challenge; see later.

## cooldown

Minimum gap between two issues for the same destination. Both `issue` and `touchCooldown` occupy this cooldown; once occupied, calling again does not extend it. Default `'90s'` (`otp.cooldown` is `90000`). Must be a positive duration.

If the carrier is strict and you fear flooding, raise it to `'2 minutes'`; if the product wants a resend at 60 seconds, write `'60s'` and keep the frontend countdown aligned with `issued.cooldown`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

Cooldown is per destination. A user tapping “resend” in a row gets a cooldown failure.

## maxAttempts

How many wrong tries this challenge allows. Counted by `challengeId`. Default `5`; must be a positive integer.

A 6-digit code with 5 tries is usually enough. If you drop the length to 4, tighten the attempt count too, or shorten `ttl`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

After the tries are used up, further submits only fail. The user must `create` + `issue` again, and cooldown still applies. A successful `issue` clears existing failed-attempt counts on that challenge, so a resend after cooldown can start fresh. Do not read `maxAttempts` as “total tries per phone per day” — daily quota is on [Quota](/en/web/security/quota).

## codeLength

How many digits the numeric code has. Default `6`. Allowed range is an integer **4～12**; outside that range, creation throws.

By default there is no leading zero (the first digit is 1–9), so someone who treats the code as a number does not turn `000042` into `42`. If the product needs a fixed n digits and allows leading zeros, turn on `leadingZero` below.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

Shorter codes need tighter `maxAttempts`, `cooldown`, and `ttl`.

## leadingZero

Whether the code may start with `0`. Default `false`. Then a 6-digit code never looks like `000042`.

Set `true` and you may get codes with leading zeros. On the route, receive with `rule.string()`; do not use number, and do not `Number(code)`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

Most SMS / email scenes can keep the default.

## keyPrefix

Prefix that separates OTP businesses in the cache. Default `otp-challenge`.

When the same `Caching` must run two unrelated OTP businesses (for example login codes and payment codes), give each its own prefix:

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

Changing the prefix is a new data set: unexpired challenges under the old prefix are invisible to the new instance. A rename in production is a migration, or wait for old challenges to expire.

## create arguments

`create` registers a challenge that is not issued yet, and returns `{ challengeId }`.

### destination

The destination (email, phone, and similar). Normalize first: lowercase the email and trim spaces; unify the country code on phones. An empty or whitespace-only string throws. Cooldown is per destination — the same logical destination must always pass the same normalized string, or cooldown does nothing.

### payload

Business payload; must include a discriminable `action`. Do not put passwords or other secrets in payload; it goes into the cache. After a successful verify, `result.payload` returns what you stored at create time.

### ip

When there is a browser request, pass `ctx.request.ip`. Queues, CLI, and other scenes with no IP pass `null` explicitly. After an IP is registered, `verify` must pass the same `expected.ip`.

### ttl

Optional. Changes only this challenge’s lifetime; it does not change the instance default, and it does not change cooldown.

```typescript
const { challengeId } = await otp.create({
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // [!code highlight]
});
```

If you omit `ttl`, the instance default from construction is used.

## verify failure reasons (server only)

On failure it returns `{ ok: false, reason }`. Do not return `reason` as-is to end users; tell them “invalid code.”

| reason | Meaning |
| --- | --- |
| `challenge_not_found` | Missing, expired, or already consumed after success |
| `code_not_issued` | Still waiting to issue: only `create` ran, or only a fake-success `touchCooldown` |
| `invalid` | Wrong code, and `maxAttempts` is not reached yet |
| `action_mismatch` | Scene does not match what was registered |
| `destination_mismatch` | `expected.destination` was passed and does not match registration |
| `ip_mismatch` | IP binding failed |
| `too_many_attempts` | This challenge has used up its wrong tries |

If the challenge is not issued yet, even a wrong `action` or IP returns `code_not_issued` first, so others cannot probe challenge contents from different failure reasons.

Server logs can record `reason`, so you can tell “user typed wrong” from “challenge expired”:

```typescript
if (!result.ok) {
  logger.info({ reason: result.reason }, 'otp verify failed');
  return ctx.throw(400, { code: 'OTP_INVALID', message: 'Invalid code' });
}
```

Daily send caps are on [Quota](/en/web/security/quota). Login sessions are on [Session strategy](/en/web/auth/auth-session-strategy). Real client IP is on [proxyIP](/en/web/#proxyip).
