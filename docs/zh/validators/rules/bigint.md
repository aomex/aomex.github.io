---
outline: deep
---

# rule.bigint()

链上 wei、Snowflake ID、超过 `Number.MAX_SAFE_INTEGER` 的计数，用 JavaScript 的 `bigint`。`rule.bigint()` 过关后得到 bigint。HTTP JSON 没有原生 bigint，客户端常见是传**字符串**数字；默认会尝试把 `string` 和安全范围内的 `number` 收成 bigint。

安全范围内的普通整数用 [int](./int)。可选 / 默认值见 [通用链式](../chain)。挂到 [请求实体](/zh/web/body) 后，非法格式或超出范围通常 **422**。

把 bigint 放进 JSON 响应前，先 `.toString()`，否则 `JSON.stringify` 会失败。

把这段贴进 `src/schemas/ledger.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const ledgerBody = schema({
  amountWei: rule.bigint().min(0n),
});
```

- `{ amountWei: '9007199254740992' }` → `9007199254740992n`
- `{ amountWei: '-1' }` 或 `'1.5'` → 422

`min` / `max` 的参数必须是 bigint 字面量，写成 `0n`，不要写成数字 `0`。

## min(value: bigint, inclusive?: boolean)

限制最小值。第二个参数默认 `true`；`false` 表示必须严格大于。最小充值、游标必须大于上一页 ID 时用它。

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(100n);
rule.bigint().min(100n, false);
```

`min(100n)` 时 `100n` 通过；`min(100n, false)` 时 `100n` → 422。

## max(value: bigint, inclusive?: boolean)

限制最大值。第二个参数默认 `true`。单笔上限、配额封顶时用它。

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(0n).max(10_000_000_000_000_000_000n);
```

超过上限 → 422。

## strict(is?: boolean)

打开后，`string` / `number` 不再转成 bigint，只收真正的 bigint。内部已经传 bigint 时可以开。对外 HTTP 一般保持默认，否则 body 里的字符串数字会 422。

```typescript
import { rule } from '@aomex/common';

rule.bigint().strict();
```

真正的 `123n` 通过；`'123'` → 422。
