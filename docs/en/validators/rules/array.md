---
outline: deep
---

# rule.array()

Tag lists, a batch of IDs, and order lines are **homogeneous arrays**: every item uses the same rule. After `rule.array(item rule)` passes you get an array, and the element type follows the item rule. When you write an object shape, it is equivalent to `rule.array(rule.object({ ... }))`.

`rule.array()` with no item rule yields `unknown[]`, which you usually use only when you will narrow later. An array where each position means something different and the length is fixed uses [tuple](./tuple). Optional fields and defaults are on [Common chains](../chain). An illegal item, a wrong length, or a duplicate when uniqueness is required, usually returns **422** after mounting on [Request body](/en/web/body).

Paste this into `src/schemas/batch.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const batchBody = schema({
  ids: rule.array(rule.int()).length({ min: 1, max: 100 }), // [!code highlight]
  tags: rule.array(rule.string()).length({ min: 1, max: 20 }),
});
```

- `{ ids: [1, 2], tags: ['a'] }` → `ids` is `number[]`, `tags` is `string[]`
- `{ ids: [] }`, more than 100 items, or an id that is not an integer → 422

When query “one value and many values look different”, see `forceToArray` below.

## length(n | { min?, max? })

Limit array length. `length(2)` means exactly 2 items. `length({ min: 1, max: 20 })` sets a minimum / maximum. Use it when there must be at least one tag, or one request may send at most 100 rows. Two positions with the same meaning (two numeric coordinates) can also use `length(2)`. Different meanings use [tuple](./tuple).

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).length({ min: 1, max: 20 });
rule.array(rule.number()).length(2);
```

Length outside the range → 422.

## unique()

Deduplicate by the **whole item**. Comparison matches `Set` / `Map` keys: `NaN` equals `NaN`, and `+0` equals `-0`. Objects compare by reference: two objects with the same contents but different identities are not duplicates. Use it when string tags or numeric ids must be unique. OpenAPI includes `uniqueItems: true`.

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique();
```

`['a', 'a']` → 422. `['a', 'b']` passes.

## unique(key)

When items are objects, deduplicate by a **fixed key** on the object. Paths such as `'a.b'` are not supported. This form does **not** write `uniqueItems` into OpenAPI. Use it to dedupe order lines by `sku`, or members by `userId`.

```typescript
import { rule } from '@aomex/common';

rule.array({ sku: rule.string(), qty: rule.int() }).unique('sku');
```

Two rows with the same `sku` → 422.

## unique(fn)

Extract a fingerprint from each item first, then deduplicate by fingerprint. Fingerprint comparison is also `Set` semantics. This also does not write `uniqueItems` into OpenAPI. Use it for case-insensitive tags, or dedupe after normalizing a field.

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique((s) => {
  return s.toLowerCase();
});
```

`['Ada', 'ada']` → 422.

## forceToArray('separator', separator?)

Split a **string** into an array on a separator. The default separator is a comma (spaces on either side are fine). Use it when query is `?tags=a,b,c` or `?ids=1,2,3` and the value arrives as one string.

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('separator');
rule.array(rule.int()).forceToArray('separator', '|');
```

`'a,b,c'` → `['a', 'b', 'c']`. A value that is already an array is still checked as an array.

## forceToArray('block')

Treat a non-array input as an array with **one** item. A single choice `?tag=news` arrives as the string `'news'`; a multi choice `?tag=news&tag=dev` is an array. Without handling, the single and multi shapes differ, and you often get 422.

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('block');
```

`'news'` → `['news']`. A value that is already `['news']` stays an array. When a JSON body is already an array, you usually do not need `forceToArray`.
