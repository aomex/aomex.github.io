---
outline: deep
---

# rule.date()

Booking times, birthdays, report ranges, and tracking timestamps usually want a JavaScript `Date`, not a string. After `rule.date()` passes you get a `Date` object.

By default it accepts a value that is already a `Date`, an ISO time string, and common timestamps (10-digit seconds, 13-digit milliseconds, seconds with a decimal). Parse failure or a value outside min / max usually returns **422** after mounting on [Request body](/en/web/body).

`rule.dateTime()` is deprecated; use `rule.date()` instead. Optional fields and defaults are on [Common chains](../chain). Tokens for custom formats are on the [Luxon format table](https://moment.github.io/luxon/#/formatting?id=table-of-tokens).

A booking that cannot be in the past lives in `src/schemas/booking.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const bookingBody = schema({
  at: rule.date().min(() => { // [!code highlight]
    return new Date();
  }),
});
```

- `{ at: '2027-06-01T10:00:00.000Z' }` or a millisecond timestamp → `Date`
- `{ at: 'not-a-date' }` or earlier than “now” → 422

## Custom parse formats

With no format, strings are parsed as ISO. When the client sends a fixed form such as `2026/12/25`, pass a Luxon format string to the factory. You can give several formats; they are tried left to right. Standard ISO or timestamps do not need a format. For example `src/schemas/report-query.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const reportQuery = schema({
  day: rule.date('yyyy/MM/dd', 'yyyy-MM-dd'),
});
```

- `'2026/12/25'` or `'2026-12-25'` → `Date`
- `'25-12-2026'` → 422

When you only store “which day” and do not care about the time of day, keep business and database types aligned. Do not rely on default ISO parsing to hide a time zone.

## min(freshDate: () => Date, inclusive?: boolean)

Limit the earliest time. You must pass a **function**, so the bound is taken on each check. The second argument defaults to `true` (inclusive of that instant). Use it when a booking cannot be in the past, or an effective date cannot be earlier than today.

```typescript
import { rule } from '@aomex/common';

rule.date().min(() => {
  return new Date();
});
```

Write `min(() => { return new Date(); })`. Do not write `min(new Date())`: the bound would freeze at process start. A future booking time passes; earlier than “now” → 422.

## max(freshDate: () => Date, inclusive?: boolean)

Limit the latest time. Pass a function the same way. The second argument defaults to `true`. Use it when a date cannot be in the future, or must fall within one year of an event ending.

```typescript
import { rule } from '@aomex/common';

rule.date().max(() => { // [!code focus:9]
  return new Date();
});

rule.date().max(() => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d;
});
```

Within the upper bound it passes; later than the bound → 422.

## parseFromTimestamp(is?: boolean)

Whether to parse a timestamp into a `Date`. **This is on by default.** It supports 13-digit milliseconds, 14-digit seconds-with-milliseconds, and 10-digit seconds; numbers or digit-only strings both work. Keep the default when a mobile client only sends millisecond timestamps. Turn parsing off when the contract is ISO strings only.

```typescript
import { rule } from '@aomex/common';

rule.date();
rule.date().parseFromTimestamp(false);
```

Default: `1711257956199` → `Date`. After turning it off, the same timestamp fails.

A digit-only timestamp field can also use [int](./int). When you want the string and do not want a `Date`, use [string](./string).
