---
outline: deep
---

# rule.oneOf()

A payment method can be a card **or** a balance, not both rules at once. `rule.oneOf([rule A, rule B, ...])` requires the input to match **exactly one** of the rules. Matching none fails. Matching two or more also fails. This fits discriminated unions and exclusive shapes.

After a pass the type is the **union** of each branch output. On failure, mounting on [Request body](/en/web/body) usually returns **422**. A combinator needs at least two rules. Child rules’ own `min` and `match` still apply. There are no dedicated chain methods. Public chains are usually optional / nullable / refine / transform / docs; see [Common chains](../chain). If the type hint has no `default()`, trust the editor.

“At least one match, and several matches still pass” uses [anyOf](./any-of). “Every rule must pass” uses [allOf](./all-of). Pin the discriminant with [literal](./literal) so two rules do not overlap.

Paste this into `src/schemas/pay-method.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const payMethodBody = schema({
  method: rule.oneOf([ // [!code focus:10]
    rule.object({
      type: rule.literal('card'),
      last4: rule.string().length(4),
    }),
    rule.object({
      type: rule.literal('balance'),
      amount: rule.decimal().min('0.01'),
    }),
  ]),
});
```

After a pass you have a union of two object shapes. Narrow with `method.type` before you read `last4` or `amount`.

- `{ method: { type: 'card', last4: '4242' } }` → pass
- `{ method: { type: 'cash' } }` → matches neither → 422
- If the two rules are so wide that the same value passes both → also 422

When the combinator has `optional()` on, `''` and `null` (when the combinator itself is not `nullable`) go to the child rules first. If a child accepts the value, it stays. Only when every child treats the value as missing does it become `undefined`. Details are on [Common chains](../chain).
