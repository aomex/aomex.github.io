---
outline: deep
---

# rule.ulid()

Order numbers and a sync cursor `after` sometimes use [ULID](https://github.com/ulid/spec) instead of UUID: a fixed 26 characters, roughly time-ordered. `rule.ulid()` checks the string shape — the first character is `0`–`7`, the rest use the Crockford alphabet, and they must be uppercase. After a pass the type is `string`.

This rule has no version argument and no dedicated chain methods. Optional fields and defaults are on [Common chains](../chain). UUIDs use [uuid](./uuid).

Order-detail path params are on [Path params](/en/web/params). Write the rule into `src/schemas/order-params.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const orderParams = schema({
  orderId: rule.ulid(),
});
```

- `/orders/01ARZ3NDEKTSV4RRFFQ69G5FAV` → pass; after mounting on a route the type is string
- Wrong length, lowercase, or `I` / `L` / `O` / `U` → usually **422**

If the client sends a lowercase ULID, this rule fails. When you need compatibility, uppercase at the business entry, or use a looser [string](./string) (not recommended for public ids). A wrong shape is 422; a missing order is 404.
