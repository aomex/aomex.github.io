---
outline: deep
---

# rule.int()

Page numbers, page size, auto-increment IDs, and stock counts are integers. After `rule.int()` passes you get a number, and the runtime value is an integer. Query almost always arrives as a string; by default `'2'` is converted to `2`. Decimals, `Infinity`, and non-numbers fail.

Amounts should use [decimal](./decimal). Big integers beyond `Number.MAX_SAFE_INTEGER` should use [bigint](./bigint). Scores that may include decimals use [number](./number). Optional fields and defaults are on [Common chains](../chain). After mounting on [Query string](/en/web/query), illegal values usually return **422**.

Pagination query lives in `src/schemas/list-query.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
});
```

- `GET /users?page=2` → `page` is `2`, type number
- Omit `page` → `page` is `1`
- `?page=1.5` or `?page=abc` → 422

## min(n, inclusive?: boolean)

Limit the minimum. The second argument defaults to `true` (inclusive). Write `false` to require a value **greater than** n. Page numbers starting at 1, or an order quantity of at least 1, use this. When the value must be greater than 0 and 0 itself is not allowed, write `min(0, false)`.

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
rule.int().min(0, false);
```

- `min(1)`: `1` passes, `0` → 422
- `min(0, false)`: `1` passes, `0` → 422

## max(n, inclusive?: boolean)

Limit the maximum. The second argument defaults to `true` (inclusive). `false` means the value must be **less than** n. Use it for a `pageSize` cap, or a limit on how many items one batch may send.

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).max(100).default(20);
```

`100` passes; `101` → 422.

## strict(is?: boolean)

When on, strings are **no longer** converted to numbers: only a real number is accepted. You can turn it on when a JSON body field is already a number. Query / forms are almost all strings, so you usually leave it off.

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

- `18` in the body → pass
- `'18'` or `18.5` → 422

If pagination query turns `strict()` on, `'1'` cannot get through and the whole page returns 422.
