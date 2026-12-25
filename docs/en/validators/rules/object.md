---
outline: deep
---

# rule.object()

`profile` in the body, nested config, and nesting an existing [schema](../schema) into a larger shape are all named JSON objects. `rule.object({ field table })` checks the keys you declare. After a pass you get an object.

The default is a whitelist: fields you did not declare are dropped, and the request still counts as success. Extra fields from the client disappear silently by default. When business code must see extra keys, use `additional()` below. A wrong field shape usually returns **422** after mounting on [Request body](/en/web/body).

When key names are not fixed but every value has the same type, prefer [record](./record). Optional fields and defaults are on [Common chains](../chain).

Nesting can also be a bare object `{ bio: rule.string().optional() }`, which is the same as wrapping another `rule.object(...)`. You can also pass an existing schema: `rule.object(userSchema)`.

Paste this into `src/schemas/user.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const userBody = schema({
  id: rule.int(),
  profile: rule.object({ // [!code highlight]
    bio: rule.string().optional(),
  }),
});
```

- `{ id: 1, profile: { bio: 'hi' } }` → pass; `profile` has type `{ bio?: string }`
- `{ id: 1, profile: { bio: 'hi', extra: true } }` → still passes, but `extra` is dropped
- `{ id: 1, profile: 'hi' }` → 422 (in non-strict mode, a legal JSON object string is parsed first; see `parseFromString`)

`rule.object()` with no field table only requires “this is an object”. Keys stay as they arrived, and the type is very wide. Everyday nesting should write a field table.

## additional()

Keep **every** key that is not in the field table, and keep the values as they arrived. Use it when a webhook is forwarded as-is, or a proxy must store extra keys. Prefer a whitelist when you can.

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional();
```

`{ id: 1, traceId: 'x' }` keeps both keys. After a pass the type widens; extra keys are `unknown`.

## additional({ key?, value? })

Keep extra keys by rule. You can constrain only the key name, only the value type, or require both before a key is kept. Use it when you only want `meta_` / `ext_` prefixes, or extra values must be strings.

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional({ key: /^(meta|ext)_/ });
rule.object().additional({ value: rule.string() });
rule.object({ id: rule.int() }).additional({ value: rule.number() });
```

- `additional({ key: /^(meta|ext)_/ })`: `meta_source` stays, `foo` is dropped
- If an extra key’s value fails the `value` rule, that key does not appear in the result (it does not fail the whole check)
- With no fixed fields and the same rule on every value, [rule.record()](./record) is more direct

## parseFromString(is?: boolean)

Try `JSON.parse` to turn a string into an object. In non-strict mode this step is **on by default**. Use it when a form or query stuffs JSON into a single string (for example `filter={"status":"on"}`).

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).parseFromString();
```

`'{"id":1}'` → `{ id: 1 }`. Broken JSON, or a parse result that is not an object → 422. Pass `parseFromString(false)` to turn it off.

## strict(is?: boolean)

When on, a string is **not** parsed into an object unless you also call `parseFromString(true)`. Use it when a JSON body is already an object and you do not want an ordinary string mistaken for JSON.

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

A real `{ id: 1 }` passes; the string `'{"id":1}'` → 422.
