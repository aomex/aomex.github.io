---
outline: deep
---

# rule.email()

Register accounts, notification recipients, and invite mail should be strings in email form. `rule.email()` only checks format. It does not look up whether the mailbox exists or can receive mail. After a pass the type is `string`. OpenAPI usually marks it as `format: email`.

Schemas are on [schema](../schema). Optional fields and defaults are on [Common chains](../chain). After mounting on [Request body](/en/web/body), a bad format usually makes the route return **422**.

For “must be an email”, use this factory. Do not hand-roll an email regex with `rule.string().match(...)`.

Paste this into `src/schemas/register.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const registerBody = schema({
  email: rule.email(), // [!code highlight]
  password: rule.string().length({ min: 8 }),
});
```

- `{ email: 'ada@example.com' }` → pass
- `{ email: 'ada@' }` or `'not-email'` → 422

Whether mail can be sent, and whether a verification code is required, belong in the action / service layer. When a login name can be either an email or an employee id, combine with [anyOf](./any-of).

## match(pattern: RegExp)

After the email format already passes, add a regex. Use it when company signup only allows a company domain, or a beta only allows a given suffix.

```typescript
import { rule } from '@aomex/common';

rule.email().match(/@acme\.com$/i);
```

- `'ada@acme.com'` → pass, type still string
- `'ada@gmail.com'` → email format passes, but match fails → 422

The only public factory-specific method on this rule is `match()`. Trimming and length limits belong on common chains or in the business layer.
