---
outline: deep
---

# rule.allOf()

A password must be long enough **and** contain a digit. An API key must match a prefix **and** a length. Already-written rule fragments can be stacked with `rule.allOf([rule A, rule B, ...])`: the same input must satisfy **every** rule in the array. If one fails, mounting on [Request body](/en/web/body) usually returns **422**.

After a pass the type is the **intersection** of each rule’s output. A common case is several rules that all produce string, so the result is still string. A combinator needs at least two rules. There are no dedicated chain methods. Optional / nullable are on [Common chains](../chain).

Chaining `.length().match()` on one field is often easier to read. `allOf` fits **reusing** rule fragments that already live in other files. “Exactly one” uses [oneOf](./one-of). “At least one” uses [anyOf](./any-of).

Paste this into `src/schemas/register.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

const passwordBase = rule.string().length({ min: 8, max: 72 });
const passwordDigit = rule.string().match(/\d/);

export const registerBody = schema({
  password: rule.allOf([passwordBase, passwordDigit]), // [!code highlight]
});
```

- `{ password: 'passw0rd' }` → pass
- `{ password: 'short' }` → too short → 422
- `{ password: 'password' }` → long enough, but no digit → 422

Rules run left to right in the array. If an earlier rule rewrote the value, the next rule sees the rewritten result. Password hashing still belongs in the action / service layer; do not put it in the validation rule.

When the combinator has `optional()` on, if a child rule accepts `''` or `null`, that value is kept. Details are on [Common chains](../chain).
