---
outline: deep
---

# rule.uuid()

Resource ids in the path, `parentId`, and event `correlationId` are often UUID strings with hyphens. `rule.uuid()` checks that the characters form a UUID. Upper and lower case usually both pass. After a pass the type is `string`.

With no version, common v1–v8 are accepted. After you specify a version, other versions fail. A bad format usually returns **422** after mounting on [Path params](/en/web/params). First confirm it “looks like a UUID”; use 404 when the record is missing.

Schemas are on [schema](../schema). Optional fields and defaults are on [Common chains](../chain). Auto-increment numeric ids use [int](./int); ULIDs use [ulid](./ulid).

User-detail params live in `src/schemas/user-params.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const userParams = schema({
  id: rule.uuid('v4'),
});
```

- `/users/550e8400-e29b-41d4-a716-446655440000` (v4) → pass
- `/users/123`, or you required v4 but a v1 arrives → 422

## Factory argument: version

The version is chosen only in the factory. There is no `.v4()` chain method.

| Form | When to use |
| --- | --- |
| `rule.uuid()` | You do not care about version; any UUID is fine |
| `rule.uuid('v4')` | The ids you issue are all v4 |
| `rule.uuid(['v4', 'v7'])` | Allow a few versions |

```typescript
import { rule } from '@aomex/common';

rule.uuid();
rule.uuid('v4');
rule.uuid(['v4', 'v7']);
```

## match(pattern: RegExp)

After the UUID is already legal, add a regex. Most projects keep a business prefix in a separate field, so this step is rare.

```typescript
import { rule } from '@aomex/common';

rule.uuid('v4').match(/^550e8400-/);
```

A legal UUID that does not match the regex → 422.
