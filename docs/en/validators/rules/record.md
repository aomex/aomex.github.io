---
outline: deep
---

# rule.record()

Feature-flag tables, translated copy, and tag-to-weight maps: key names are unknown ahead of time, but every value has the same type. In TypeScript this is `Record<string, V>`. `rule.record(value rule)` is that shape. It is equivalent to `rule.object().additional({ value: value rule })`. After a pass you get an object: keys are strings, and values have the type after the value rule passes.

If one value fails the rule, that key **does not appear in the result** (object checks keep extra keys that pass). If you want “one bad value means 422 immediately”, change the shape to an object list with [array](./array), or check again in the action. When the whole value is not an object (for example an array arrives), mounting on [Request body](/en/web/body) usually returns **422**.

Objects with fixed key names use [object](./object). There are no dedicated chain methods. Optional fields and defaults are on [Common chains](../chain). `min`, `optional`, and similar chains on values belong on the **value rule**.

Paste this into `src/schemas/flags.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const flagsBody = schema({
  features: rule.record(rule.boolean()),
});
```

- `{ features: { darkMode: true, beta: false } }` → pass
- `{ features: ['darkMode'] }` (an array, not an object) → 422
- `{ darkMode: 'yes' }` when `'yes'` is not on the default boolean list → that key does not stay in the result

Values can also be an object shape: `rule.record({ id: rule.int() })`. Then each key maps to `{ id: number }`. In non-strict mode, an integer rule turns `'1'` into `1`.

```typescript
import { rule, schema } from '@aomex/common';

export const i18nBody = schema({
  messages: rule.record(rule.string().trim()),
});
```

- `{ messages: { hello: '  Hi  ' } }` → `{ hello: 'Hi' }`
- `{ messages: 'hello' }` → 422
