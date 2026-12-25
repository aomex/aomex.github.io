---
outline: deep
---

# rule.any()

Plugin `settings`, audit-log before / after, and fields whose shape is still unclear during a migration: the shape is not settled yet, but the value must be present. `rule.any()` **barely constrains shape**. As long as the value counts as “present”, it is kept as-is.

After a pass the type is very wide (usually a union of common JSON shapes; trust the editor). OpenAPI is also vague. When you consume the result, you often still narrow it yourself, or switch to a more specific rule. There are no dedicated chain methods. Optional fields and defaults are on [Common chains](../chain).

When key names are free but every value has the same type, use [record](./record). Several known shapes use [oneOf](./one-of). A public API that keeps `rule.any()` for a long time leaves the frontend and the docs without the real shape. After integration, switch to [object](./object) or [record](./record).

Paste this into `src/schemas/plugin.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const pluginBody = schema({
  name: rule.string(),
  settings: rule.any().optional(), // [!code highlight]
});
```

`{ name: 'ocr', settings: { limit: 10 } }` and `{ name: 'ocr', settings: ['a', 'b'] }` both pass. A missing `name` usually returns **422** after mounting on [Request body](/en/web/body). `settings` itself almost never fails on shape. After mounting on a route, `name` is string; `settings` still needs you to narrow it, or switch to a concrete rule.
