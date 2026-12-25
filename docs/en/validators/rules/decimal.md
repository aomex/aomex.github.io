---
outline: deep
---

# rule.decimal()

Amounts, exchange rates, and tax rates care about precision: ordinary number hits float error such as `0.1 + 0.2`. `rule.decimal()` uses [decimal.js](https://mikemcl.github.io/decimal.js/) and yields a `Decimal` instance. By default `string` / `number` are converted to `Decimal`. Keep adding and subtracting on `Decimal`.

Ordinary scores and ratios can use [number](./number). Optional fields are on [Common chains](../chain). This rule’s `default` wraps a string / number as `Decimal`; the semantics are still on that page. After mounting on [Request body](/en/web/body), a bad number or a value out of range usually returns **422**.

OpenAPI / frontends often treat amounts as strings. Call `.toString()` before sending the response. A `Decimal` object with methods, put straight into JSON, becomes a pile of internal fields.

Paste this into `src/schemas/pay.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const payBody = schema({
  amount: rule.decimal().min('0.01').max('50000'),
});
```

- `{ amount: '19.99' }` → `Decimal` instance
- `{ amount: '0' }` or `'abc'` → 422

## min(value, inclusive?: boolean)

Limit the minimum. `value` can be string, number, or `Decimal`. The second argument defaults to `true`. Use it for a minimum payment, or a balance that cannot go negative.

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01');
rule.decimal().min(0, false);
```

With `min('0.01')`, `'0.01'` passes and `'0'` → 422.

## max(value, inclusive?: boolean)

Limit the maximum. Argument shape matches `min`. Use it for a per-transaction cap, or a discount that cannot exceed 1.

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01').max('50000');
```

`'50000'` passes; `'50000.01'` → 422.

## strict(is?: boolean)

When on, string / number are no longer converted to `Decimal`; only a value that is already a `Decimal` is accepted. You can turn it on when internal functions already pass `Decimal`. Public HTTP usually keeps the default.

```typescript
import { rule } from '@aomex/common';

rule.decimal().strict();
```

`'1.5'` under strict → 422.
