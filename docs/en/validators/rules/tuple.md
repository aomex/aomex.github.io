---
outline: deep
---

# rule.tuple()

Validates **position-dependent arrays**: start/end pairs, `[label, lowerBound]`, command name + variadic args—each slot can use a different rule, and length is fixed by default.

Homogeneous lists (ids, tags) use [array](./array). Shared chains are in [Common chains](../chain); below covers **rule-specific** APIs only.

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([ // [!code focus:3]
    rule.date(),
    rule.date(),
  ]),
});
// window infers as [Date, Date]; too few or too many items fail
```

- Items are checked **by index**; each entry may be `rule.xxx()`, a bare field map `{ id: rule.int() }`, or an existing [schema](../schema).
- Without `rest()`, length must match the declared slots exactly (`rule.tuple([])` only accepts `[]`).
- Make the whole value optional with `.optional()` / `.default([...])`—that applies to the **entire tuple**, not one missing slot.
- OpenAPI uses `prefixItems`; without `rest`, `items: false` plus `minItems` / `maxItems`.

### rest(validator)

**When to use:** a fixed prefix, then zero or more trailing items under one rule (CLI argv, variadic flags).

```typescript
import { rule, schema } from '@aomex/common';

export const commandSchema = schema({
  argv: rule
    .tuple([rule.string()])
    .rest(rule.string()), // [!code highlight]
});
// Infers [string, ...string[]]: command name required, then any number of string args
```

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
// ['a', 1] and ['a', 1, true, false] pass; missing prefix or bad rest type fails

rule.tuple([rule.string()]).rest({ id: rule.int() });
// rest items can be object shapes too
```

Calling `rest()` again **replaces** the previous rest rule; it does not stack. Empty prefix works: `rule.tuple([]).rest(rule.int())` means “any number of ints”.

If one slot itself may be missing, put `optional` on **that slot’s rule**, e.g. `rule.tuple([rule.string().optional(), rule.int()])`—a sparse array missing index 0 can still pass.

Shared chains: [Common chains](../chain); also [array](./array), [object](./object), [schema](../schema).
