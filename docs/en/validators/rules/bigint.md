---
outline: deep
---

# rule.bigint()

On-chain wei, Snowflake IDs, and counts beyond `Number.MAX_SAFE_INTEGER` use JavaScript `bigint`. After `rule.bigint()` passes you get a bigint. HTTP JSON has no native bigint; clients commonly send a numeric **string**. By default `string` and `number` values inside the safe range are converted to bigint.

Ordinary integers inside the safe range use [int](./int). Optional fields and defaults are on [Common chains](../chain). After mounting on [Request body](/en/web/body), a bad format or a value out of range usually returns **422**.

Before you put a bigint in a JSON response, call `.toString()`, or `JSON.stringify` fails.

Paste this into `src/schemas/ledger.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const ledgerBody = schema({
  amountWei: rule.bigint().min(0n),
});
```

- `{ amountWei: '9007199254740992' }` → `9007199254740992n`
- `{ amountWei: '-1' }` or `'1.5'` → 422

Arguments to `min` / `max` must be bigint literals: write `0n`, not the number `0`.

## min(value: bigint, inclusive?: boolean)

Limit the minimum. The second argument defaults to `true`. `false` means the value must be strictly greater. Use it for a minimum deposit, or a cursor that must be greater than the previous page ID.

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(100n);
rule.bigint().min(100n, false);
```

With `min(100n)`, `100n` passes. With `min(100n, false)`, `100n` → 422.

## max(value: bigint, inclusive?: boolean)

Limit the maximum. The second argument defaults to `true`. Use it for a per-transaction cap or a quota ceiling.

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(0n).max(10_000_000_000_000_000_000n);
```

Over the cap → 422.

## strict(is?: boolean)

When on, `string` / `number` are no longer converted to bigint; only a real bigint is accepted. You can turn it on when internals already pass bigint. Public HTTP usually keeps the default, or numeric strings in the body return 422.

```typescript
import { rule } from '@aomex/common';

rule.bigint().strict();
```

A real `123n` passes; `'123'` → 422.
