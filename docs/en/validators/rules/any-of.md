---
outline: deep
---

# rule.anyOf()

A login name may be an email or an `@employee-id`. A search term may be a UUID or a slug. `rule.anyOf([rule A, rule B, ...])` requires the input to satisfy **at least one** rule. Matching several still succeeds; the result is the value left by the check. Matching none usually returns **422** after mounting on [Request body](/en/web/body).

After a pass the type is the **union** of the branches, usually wider than a single `string`. If branch output types differ, narrow in the action first. A combinator needs at least two rules. There are no dedicated chain methods. Optional / nullable are on [Common chains](../chain). When the input must match “exactly one”, use [oneOf](./one-of).

Paste this into `src/schemas/login.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const loginBody = schema({
  account: rule.anyOf([ // [!code focus:4]
    rule.email(),
    rule.string().match(/^@[a-z0-9_-]+$/i),
  ]),
  password: rule.string().length({ min: 8 }),
});
```

Both branches yield string after a pass.

- `{ account: 'ada@example.com', password: 'secret123' }` → pass
- `{ account: '@ada_01', password: 'secret123' }` → pass
- `{ account: 'not-an-account', password: 'secret123' }` → 422

If the two rules overlap and the same value passes both, anyOf still succeeds. The same case fails in [oneOf](./one-of).

When the combinator has `optional()` on, if a child rule accepts `''` or `null`, that value is kept. Details are on [Common chains](../chain).
