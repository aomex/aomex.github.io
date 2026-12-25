---
outline: deep
---

# Time-window quota

“Each user may send at most 10 SMS a day,” “a trial account may call business APIs 100 times in an hour” — spend quota by business key over a window; when it is used up, wait until that window or day ends. Capping request rate by IP is on [Rate limit](/en/web/security/rate-limit); cooldown after failed logins is on [Attempt limit](/en/web/security/attempt-limit).

`@aomex/quota` only counts; data lives on shared [`Caching`](/en/core/cache). It does not send SMS or call downstream services. The flow is: `consume` first, then do the work; if the work fails, call `refund()` on the return value to put this spend back. To show “how many are left today,” use read-only `usage`; do not use it as the gate.

If the composition root has no `cache` yet, set up `src/services/cache.service.ts` from [Cache](/en/core/cache). Durations can be `'1h'`, `'1 hour'`, or milliseconds; see [Cache: DurationInput](/en/core/cache#durationinput). If SMS requires login, wire [Authentication](/en/web/auth/) first. Demos on this page use the phone number itself as the business key so you can run them first. If the HTTP server is not running yet, see [Web app entry](/en/web/).

## Install

In the project root:

```bash
pnpm add @aomex/quota
```

If you do not have the cache package yet:

```bash
pnpm add @aomex/cache
```

## Create one instance in the service layer

`store`, `limit`, and `window` are all required. Create `sms-quota.service.ts` under `src/services/`.

Start with a relative window: it starts from the first `consume` of that key; further spends in the window do not extend it; when it ends, the whole window clears. Fits “N minutes / hours from the first call”:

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

`limit: 10` means at most 10 spends in this window. Share this one instance for site-wide SMS.

## Send SMS: consume first, refund on failure

Normalize the key before you pass it (user id, phone number, and similar). An empty string throws. By default each call spends 1; if quota is not enough, the whole call is rejected; a partial spend never happens.

Create `src/routers/sms.router.ts`. `sendSms` stands for your SMS channel; replace it with the real implementation:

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
      // retryAfter: how long until the current window ends, in milliseconds
      return ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: 'Send quota used up',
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

After start, call `/sms/send` with the same phone in a row:

1. The first 10 should succeed; `remaining` in the response drops from 9 to 0
2. The 11th should return **429**
3. If some `sendSms` throws, that spend should be refunded; the next send should not lose a try for free

On success, `consume` returns:

| Field | Meaning |
| --- | --- |
| `allowed: true` | Quota already spent; you may do the work |
| `remaining` | How much is left after this spend |
| `count` | How much has been spent (including this call) |
| `refund` | Function that refunds this spend |

On failure it returns `{ allowed: false, retryAfter }`. Do not call downstream then.

`refund()` refunds only this receipt: it does not delete the whole key, and it does not restart the window. Refunding after the window has already rolled does not scramble the current count. Calling `refund()` again on the same receipt does nothing. The success path does not need `refund`.

Do not call `usage` first to see how many are left, then decide whether to `consume`. Two concurrent requests both see “1 left,” then both do the work. The gate is only `consume`’s return value.

## Spend several at once

By default `consume(key)` spends 1. When one API must spend 3 points, pass `amount` as the second argument. It must be a positive integer and cannot be larger than `limit`, or it throws. If remaining quota cannot cover that amount, the whole call is rejected and nothing is spent.

```typescript
const gate = await smsQuota.consume(userId, 3);
if (!gate.allowed) {
  return ctx.throw(429, {
    code: 'POINTS_QUOTA',
    message: 'Not enough points',
  });
}
```

If `limit` is 10 and 8 are already used, `consume(userId, 3)` returns `allowed: false`, and the used count stays 8.

## Calendar day or clock hour: calendar

When you need to match a timezone calendar (for example “new quota at midnight in Shanghai”), set `window.mode` to `'calendar'`.

| Field | What it does |
| --- | --- |
| `unit: 'day'` | Bucket by calendar day 0:00 in that timezone; new quota at next 0:00 |
| `unit: 'hour'` | Bucket by the current clock hour in that timezone; new quota at the next hour |
| `timeZone` | IANA timezone name, for example `'Asia/Shanghai'`. Omit to pin the process timezone at the moment this Quota is created |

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

When you deploy to different machines, write `timeZone` explicitly; do not rely on the server system timezone. A wrong timezone name (for example `'Shanghai'`) throws when the instance is created.

For an hourly cap, change `unit` to `'hour'`. Calendar mode rolls to a new quota on the hour; you do not write a scheduled reset.

## Show remaining: usage

Read-only view of how much the current window (or current calendar day / hour) has used, how much is left, and how long until reset. It does not spend quota. Use it on a settings page (“N SMS left today”) or an admin usage view. It cannot replace `consume`.

GET takes the phone from query. However you read it, the call is `await smsQuota.usage(phone)`. Add this route to `src/routers/sms.router.ts`:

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

Return fields:

| Field | Meaning |
| --- | --- |
| `count` | Spends already used in the current window / calendar bucket |
| `remaining` | Spends still available (`limit - count`, never below 0) |
| `resetAfter` | Milliseconds until the expected reset. A relative window that nobody has consumed yet is `0`; a calendar window is how long the current bucket still has |

The return value has no `allowed`. Whether to allow the work is only `consume`.

`consume` once, then call `usage`; `count` should be at least 1, and `remaining` should equal `limit - count`. A relative window that never opened has `count` 0 and `resetAfter` 0.

You can also `ctx.send(view)` the whole `usage` result:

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

## Admin reset: reset

Clears the count for that key in the current window (or current calendar bucket). Used for support unlocks and ops topping up quota.

```typescript
await dailyApiQuota.reset(userId);
```

Call `usage` right after `reset`; `count` should be 0 and `remaining` should be back at `limit`. It does not touch past windows. An empty key throws.

Admin route example:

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

After reset, `view.remaining` should equal the `limit` you configured. In production, put admin auth on this route; see [Authentication](/en/web/auth/).

## store

Where quota counts live. Must be a [`Caching`](/en/core/cache).

```typescript
export const smsQuota = new Quota({
  store: cache, // [!code highlight]
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

Several processes or replicas must share one backend (often Redis), or each process has its own “10 a day” and the total quota is multiplied. Share the same instance with rate limit and OTP.

## limit

Total spends allowed in the window. `consume` adds `amount`, default 1 each time. Must be a positive integer.

```typescript
export const smsQuota = new Quota({
  store: cache,
  limit: 20, // [!code highlight]
  window: { mode: 'relative', duration: '1h' },
});
```

`0`, a fraction, or a negative throws when the instance is created. If `limit` is smaller than the `amount` a business call must spend, `consume` with `amount` throws instead of returning `allowed: false`.

## window

Over what time range quota accumulates, and when it resets.

| `mode` | When to use |
| --- | --- |
| `relative` | A fixed duration from the first spend of that key; the window does not extend |
| `calendar` | Align to a timezone’s calendar day or clock hour |

A relative window requires `duration`:

```typescript
export const trialQuota = new Quota({
  store: cache,
  limit: 100,
  window: { mode: 'relative', duration: '1 hour' }, // [!code highlight]
});
```

A calendar window requires `unit`; write `timeZone` explicitly, as in the calendar demo above.

A wrong `mode`, a relative duration that is not positive, or a calendar `unit` that is not `'hour'` / `'day'` fails at creation. Product says “10 a day” but you configured `relative` + `'1h'`: after an hour the user can send 10 more, which is not a calendar day.

## keyPrefix

Prefix that separates quota for different businesses in the cache. Default `quota`.

When the same `Caching` runs “SMS daily quota” and “trial API quota” together, give each its own prefix:

```typescript
export const trialApiQuota = new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

Changing the prefix is a new data set: usage still unreset under the old prefix is invisible to the new instance. A rename in production is a migration, or wait for the old window to end.

## How this splits from rate limit and attempt limit

| Scenario | Use |
| --- | --- |
| API flood, cap requests by IP / API Key | [Rate limit](/en/web/security/rate-limit) |
| Same account password tries, then cooldown | [Attempt limit](/en/web/security/attempt-limit) |
| Business quota in a time window (daily SMS, trial credits) | `Quota` on this page |

All three depend on shared `Caching` and can use the same instance. An SMS API often: HTTP rate limit stops flooding, Quota stops “this phone sent too many today,” and the OTP challenge is on [OTP challenge](/en/web/security/otp-challenge).
