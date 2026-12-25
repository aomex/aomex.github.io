---
outline: deep
---

# rule.tuple()

A start/end time pair, `[tag, lower bound]`, or a command name followed by variable arguments: each position in the array **can mean something different**. `rule.tuple([rule, rule, ...])` checks by position. Without `rest()`, the length must match the number of positions you declared. After a pass the type is a tuple, for example `[Date, Date]`.

Homogeneous lists (a run of ids, a run of tags) use [array](./array). A wrong length or a wrong type at one position usually returns **422** after mounting on [Request body](/en/web/body).

Optional fields and defaults are on [Common chains](../chain). They apply to the **whole tuple**; they do not let a middle position go missing. If one position itself is optional, write `optional()` on that position’s rule.

Elements can be `rule.xxx()`, a bare field table `{ id: rule.int() }`, or an existing [schema](../schema). An empty `rule.tuple([])` only accepts `[]`.

A start/end window lives in `src/schemas/window.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([ // [!code focus:4]
    rule.date(),
    rule.date(),
  ]),
});
```

- `{ name: 'sale', window: ['2026-12-25T00:00:00.000Z', '2026-12-26T00:00:00.000Z'] }` → `window` is `[Date, Date]`
- One position short, one extra, or a position that is not a date → 422

When one position may be missing:

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string().optional(), rule.int()]);
```

If position 0 is missing in a sparse array, that position is treated as optional. Position 1 still must be an integer.

## rest(validator)

After a fixed prefix, allow **zero or more** tail items, all using the same rule. Calling `rest()` again **replaces** the previous tail rule. Use it for CLI argv (command name first, then any number of arguments), or a few fixed positions followed by a run of same-type flags. Command rules can live in `src/schemas/command.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const commandBody = schema({
  argv: rule.tuple([rule.string()]).rest(rule.string()),
});
```

Then `argv` has type `[string, ...string[]]`: the command name is required, and any number of strings may follow.

- `['deploy']` or `['deploy', '--force', 'prod']` → pass
- `[]` (missing command name) or a tail item that is not a string → 422

Other forms:

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
rule.tuple([rule.string()]).rest({ id: rule.int() });
rule.tuple([]).rest(rule.int());
```

- First line: both `['a', 1]` and `['a', 1, true, false]` pass
- Second line: tail items can also be an object shape
- Third line: empty prefix, equivalent to “any number of ints”
