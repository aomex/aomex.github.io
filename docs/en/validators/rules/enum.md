---
outline: deep
---

# rule.enum()

Sort direction, order status, and member role only take a few values. `rule.enum()` limits the field to a finite set. After a pass the type narrows to a union of literals (for example `'asc' | 'desc'`), and OpenAPI writes `enum`.

A value outside the set usually returns **422** after mounting on [Query string](/en/web/query). When the field can only equal one value, use [literal](./literal). Optional fields and defaults are on [Common chains](../chain).

List sort lives in `src/schemas/list-query.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  sort: rule.enum(['asc', 'desc']).default('desc'),
});
```

- `?sort=asc` → `'asc'`
- Omit `sort` → `'desc'`
- `?sort=hot` → 422

## Pass a TypeScript enum directly

If the business already has an `enum`, you do not need to copy the array by hand. You can write it in `src/schemas/color.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

enum Color {
  Red = 'red',
  Blue = 'blue',
}

export const patchBody = schema({
  color: rule.enum(Color), // [!code highlight]
});
```

- `{ color: 'red' }` → pass, type is `Color`, and you can compare with `Color.Red`
- `{ color: 'green' }` → 422

Numeric enums work the same way:

```typescript
import { rule } from '@aomex/common';

enum Status { // [!code focus:6]
  Off = 0,
  On = 1,
}

rule.enum(Status);
```

When you have no `enum` keyword, only a constant object, add `as const`:

```typescript
import { rule } from '@aomex/common';

const Role = { Admin: 'admin', User: 'user' } as const;

rule.enum(Role);
```

The type is then `'admin' | 'user'`. Object values can only be string or number. A boolean enum is written as `rule.enum([true, false])`.

## pick(...values or values[])

**Keep** only the listed values and get a new enum rule. `optional` / `nullable` / `default` come along. Use it when the admin side can see every status, but the user publish endpoint only allows `draft` and `published`.

```typescript
import { rule } from '@aomex/common';

const status = rule.enum(['draft', 'published', 'archived']);
status.pick('draft', 'published');
status.pick(['draft', 'published']);
```

When you passed a TS enum, use the members themselves: `rule.enum(Color).pick(Color.Red, Color.Blue)`.

If `pick` leaves an empty set, configuration throws. If the original had `default('archived')` and `pick` drops `archived`, the default is no longer in the set, and configuration throws as well.

## omit(...values or values[])

**Drop** the listed values and get a new enum rule. Use it when create cannot pick `archived`, or a filter dropdown should hide internal statuses.

```typescript
import { rule } from '@aomex/common';

rule.enum(['draft', 'published', 'archived']).omit('archived');
```

After the omit, `'archived'` returns 422. Make sure `default` still lands in the new set.

## strict(is?: boolean)

By default, query `'1'` can become numeric enum `1`, and `'true'` can become boolean `true`. With strict on, that conversion stops. You can turn it on when a JSON body numeric enum is already a number. Query strings usually keep the default.

```typescript
import { rule } from '@aomex/common';

rule.enum([0, 1, 2]).strict();
```

- `1` → pass
- `'1'` → 422
