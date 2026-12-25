---
outline: deep
---

# rule.boolean()

Published or not, featured or not, `isAdmin` in JSON: these are toggles. `rule.boolean()` turns the input into `true` or `false`.

By default these values count as true: `1`, `'1'`, `true`, `'true'`. These count as false: `0`, `'0'`, `false`, `'false'`. Other values usually return **422** after mounting on [Query string](/en/web/query). This rule has no `strict()`; tightness is entirely the truthy / falsy lists. Optional fields and defaults are on [Common chains](../chain).

Do not force a three-state field (unset / yes / no) into boolean: use [optional](../chain) for “not chosen”, or switch to [enum](./enum).

List filters live in `src/schemas/list-query.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  published: rule.boolean().default(false),
});
```

- `GET /posts?published=1` → pass, result `true`
- Omit `published` → `false`
- `?published=yes` (not on the default list) → 422

## setTruthyValues(values)

**Replace** the default truthy list (do not append). After that, only values on the list become `true`. Change it when an older system or an HTML form submits `yes` / `on` / `Y`.

```typescript
import { rule } from '@aomex/common';

rule.boolean().setTruthyValues(['yes', 'on', 'Y', 1, true]);
```

After the replace, the default `'true'` may no longer count as true. If you still need a false side, change `setFalsyValues` at the same time.

## setFalsyValues(values)

**Replace** the default falsy list. Use it together with the truthy list when the other side uses `no` / `off` for off.

```typescript
import { rule } from '@aomex/common';

rule
  .boolean()
  .setTruthyValues(['yes', 'on', 1, true])
  .setFalsyValues(['no', 'off', 0, false]); // [!code highlight]
```

- `'on'` → `true`
- `'off'` → `false`
- `'maybe'` → 422

If you only change the truthy list and forget the falsy list, you get “can turn on, cannot turn off”.
