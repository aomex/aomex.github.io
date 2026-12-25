---
outline: deep
---

# rule.literal()

Webhook `event`, the `type` in a discriminated union, and health-check `action: 'ping'` must equal **exactly** one value. After `rule.literal(...)` passes, the type narrows to that literal itself (for example `'ping'`).

This rule does **not** convert types: `'1'` and `1` are two different values. When they do not match, mounting on [Request body](/en/web/body) usually returns **422**.

You can pass a string, number, boolean, or `null`. `NaN` and `Infinity` cannot be literals. There are no dedicated chain methods. Optional fields and defaults are on [Common chains](../chain). Several allowed values should use [enum](./enum).

Paste this into `src/schemas/ping.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const pingBody = schema({
  action: rule.literal('ping'),
});
```

- `{ action: 'ping' }` → pass, type `'ping'`
- `{ action: 'pong' }` or `{ action: 1 }` → 422

Other forms:

```typescript
import { rule } from '@aomex/common';

rule.literal('ok');
rule.literal(1);
rule.literal(true);
rule.literal(null);
```

- With `rule.literal(1)`, JSON number `1` passes and the string `'1'` fails
- With `rule.literal(null)`, the field value must be `null`
- With `rule.literal('')`, the empty string is a legal value

Query is almost all strings. Numeric literals fit better in a JSON body. If query must use a number, you can use [enum](./enum)’s default conversion, or [int](./int) first.

Different object shapes keyed by `type` are on [oneOf](./one-of).
