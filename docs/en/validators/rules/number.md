---
outline: deep
---

# rule.number()

Scores, ratios, coordinates, and completion can include decimals. `rule.number()` accepts a **finite number**: `Infinity`, `NaN`, and non-numbers fail. The query string `'3.5'` becomes `3.5` by default. After a pass the type is number.

Do not rely on ordinary floats for amounts and exchange rates; use [decimal](./decimal). Integers only should use [int](./int). Optional fields and defaults are on [Common chains](../chain). After mounting on [Request body](/en/web/body), illegal values usually return **422**.

A rating field lives in `src/schemas/rating.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const ratingBody = schema({
  score: rule.number().min(0).max(5).precision(1),
});
```

- `{ score: 4.56 }` → first keep 1 decimal, then check the range; a common result is `4.6`
- `{ score: 6 }` or `{ score: 'abc' }` → 422

## min(n, inclusive?: boolean)

Limit the minimum. The second argument defaults to `true` (inclusive). `false` means the value must be greater than n. Use it when weight or progress cannot be negative, or a coefficient must be greater than 0.

```typescript
import { rule } from '@aomex/common';

rule.number().min(0);
rule.number().min(0, false);
```

With `min(0)`, `0` passes. With `min(0, false)`, `0` → 422.

## max(n, inclusive?: boolean)

Limit the maximum. The second argument defaults to `true`. Use it for a five-star cap, or a ratio that cannot exceed 1.

```typescript
import { rule } from '@aomex/common';

rule.number().min(0).max(5);
```

`5` passes; `5.1` → 422.

## precision(decimals: number)

Keep a given number of decimal places: drop extra digits with `.toFixed()`, **then** apply min / max. After a pass the type is still number, but the runtime value may already be rounded. Use it when a slider sends a long decimal, or the API contract is “at most two places”.

```typescript
import { rule } from '@aomex/common';

rule.number().precision(2);
rule.number().min(0).max(100).precision(1);
```

`4.56` under `precision(1)` commonly becomes `4.6`. If the business needs banker's rounding or another rule, handle it in [transform](../chain) or the business layer. Ledger precision should not rely on `number().precision(2)`; use [decimal](./decimal).

## strict(is?: boolean)

When on, strings are no longer converted to numbers. You can turn it on when a JSON body is guaranteed to already be a number. Query should stay loose by default.

```typescript
import { rule } from '@aomex/common';

rule.number().strict();
```

`1.5` passes; `'1.5'` → 422.
