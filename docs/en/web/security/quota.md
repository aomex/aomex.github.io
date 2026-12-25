---
outline: deep
---

# Period quota

“10 SMS per user per day” or “trial account may call the API 100 times in one hour”—deduct **business-key** quota in a time window; when exhausted, wait until the window or calendar bucket rolls. This is not the same layer as IP QPS [rate limit](/en/web/security/rate-limit) or login brute-force cooldown [attempt limit](/en/web/security/attempt-limit).

`@aomex/quota` only counts (on shared [`Caching`](/en/core/cache)); it does **not** send messages or call downstream. Flow: `consume` first → run business logic; on failure use the returned `refund()` to undo that draw. For remaining-quota UI use read-only `usage`—never as a gate.

```bash
pnpm add @aomex/quota
```

## One instance at the composition root

Create once in the service layer. `store`, `limit`, and `window` are all required.

Relative window: starts on first `consume`, **no** extension inside the window; whole window clears at expiry—good for “N minutes from first call”:

```typescript
// src/services/sms-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

// [!code focus:5]
export const smsQuota = new Quota({
  store: cache,
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

`limit` is total allowed consumption in the window (positive integer). `window.duration` accepts [`DurationInput`](/en/core/cache#durationinput); fractional milliseconds are **rounded up**.

## Send SMS: consume → business → refund on failure

You normalize keys (user id, phone, etc.); empty string throws. Default draw is 1; insufficient quota rejects the whole draw—**no** partial debit.

```typescript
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
    // [!code focus:18]
    const gate = await smsQuota.consume(ctx.body.phone);
    if (!gate.allowed) {
      // retryAfter: milliseconds left in current window / bucket
      ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: 'Daily send limit reached',
      });
    }

    try {
      await sendSms(ctx.body.phone, ctx.body.text);
    } catch (err) {
      await gate.refund(); // second call for same draw is a no-op
      throw err;
    }

    ctx.send({ remaining: gate.remaining });
  },
});
```

Semantics:

- `allowed: false` includes `retryAfter`—do not hit downstream.
- `allowed: true` means debited; `remaining` / `count` include this draw.
- `refund()` only undoes **this** voucher: does not delete the key or extend the window; if the window / calendar bucket already rolled, current count is unchanged. Success path does **not** need `refund`.

Draw multiple units (e.g. “this API costs 3 points”) with the second argument; must be a positive integer and `<= limit`, or it throws:

```typescript
const gate = await smsQuota.consume(userId, 3);
```

## Calendar day / clock hour: `calendar`

Align with timezone calendar (“midnight bucket in Asia/Shanghai”) with `mode: 'calendar'`:

| `unit` | Behavior                                                         |
| ------ | ---------------------------------------------------------------- |
| `day`  | Natural-day bucket at 00:00 in that zone; rolls at next midnight |
| `hour` | Current clock hour in that zone; rolls at next hour boundary     |

```typescript
export const dailyApiQuota = new Quota({
  store: cache,
  limit: 1000,
  window: {
    // [!code focus:4]
    mode: 'calendar',
    unit: 'day',
    timeZone: 'Asia/Shanghai',
  },
});
```

Omitted `timeZone` is fixed to the runtime zone at **construction** (`Temporal.Now.timeZoneId()` / `TZ`). For deploys across environments, pass an explicit IANA name. Invalid zone throws at construction.

In calendar mode the cache key is stable per subject + unit + timeZone; the current bucket lives in a hash field—key does not change at day boundary; quota switches buckets on schedule.

## Show remaining: `usage` (read-only)

Inspect how much the current window / calendar bucket has used, how much is left, and when it resets—**no deduction**. Good for dashboards (“N sends left today”); **not** a substitute for `consume`, and do not “`usage` then maybe `consume`” (races will slip through).

```typescript
router.get('/sms/quota', {
  action: async (ctx) => {
    // [!code focus:6]
    const view = await smsQuota.usage(ctx.auth.user.phone);
    ctx.send({
      count: view.count,
      remaining: view.remaining,
      resetAfter: view.resetAfter,
    });
  },
});
```

Fields:

| Field        | Meaning                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `count`      | Consumed in the current window / calendar bucket                                                                                             |
| `remaining`  | Left to consume (`limit - count`, floor 0)                                                                                                   |
| `resetAfter` | Milliseconds until expected reset; **0** if a relative window has not opened yet; for calendar windows, remaining time in the current bucket |

No `allowed`—admission is only from `consume`.

## Admin reset: `reset`

Clear count for the current window / calendar bucket for that key (support unlock, ops top-up):

```typescript
await dailyApiQuota.reset(userId);
```

`reset` does not touch history; only the “now” bucket.

## Constructor options

### store

Counts land on this [`Caching`](/en/core/cache). Multi-process / multi-replica must share one backend (often Redis), or quota only applies on one machine.

### limit

Max consumption in the window (summed by `amount`). Positive integer required.

### window

| `mode`     | When to use                                                   |
| ---------- | ------------------------------------------------------------- |
| `relative` | Fixed duration from first consume; no extension inside window |
| `calendar` | Timezone-aligned natural day / clock hour                     |

### keyPrefix

Cache key prefix segment; default **`quota`**. Use your own prefix when several unrelated quota features share one `Caching`.

```typescript
new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

## vs rate limit and attempt limit

| Scenario                                         | Use                                        |
| ------------------------------------------------ | ------------------------------------------ |
| Interface flooding, QPS by IP / API Key          | [Rate limit](/en/web/security/rate-limit)       |
| Password tries per account + lockout             | [Attempt limit](/en/web/security/attempt-limit) |
| Business period quota (daily SMS, trial credits) | **This page** `Quota`                      |

All three need shared `Caching`; key spaces differ—one instance is fine.

## Next steps

- [Attempt limit](/en/web/security/attempt-limit)
- [Rate limit](/en/web/security/rate-limit)
- [Cache](/en/core/cache) (`atomic` hash fields)
- [Auth](/en/web/auth/)
