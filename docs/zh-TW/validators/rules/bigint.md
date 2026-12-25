---
outline: deep
---

# rule.bigint()

鏈上 wei、Snowflake ID、超過 `Number.MAX_SAFE_INTEGER` 的計數，用 JavaScript 的 `bigint`。`rule.bigint()` 過關後得到 bigint。HTTP JSON 沒有原生 bigint，客戶端常見是傳**字串**數字；預設會嘗試把 `string` 和安全範圍內的 `number` 收成 bigint。

安全範圍內的普通整數用 [int](./int)。可選 / 預設值見 [通用鏈式](../chain)。掛到 [請求實體](/zh-TW/web/body) 後，非法格式或超出範圍通常 **422**。

把 bigint 放進 JSON 響應前，先 `.toString()`，否則 `JSON.stringify` 會失敗。

把這段貼進 `src/schemas/ledger.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const ledgerBody = schema({
  amountWei: rule.bigint().min(0n),
});
```

- `{ amountWei: '9007199254740992' }` → `9007199254740992n`
- `{ amountWei: '-1' }` 或 `'1.5'` → 422

`min` / `max` 的引數必須是 bigint 字面量，寫成 `0n`，不要寫成數字 `0`。

## min(value: bigint, inclusive?: boolean)

限制最小值。第二個引數預設 `true`；`false` 表示必須嚴格大於。最小充值、游標必須大於上一頁 ID 時用它。

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(100n);
rule.bigint().min(100n, false);
```

`min(100n)` 時 `100n` 通過；`min(100n, false)` 時 `100n` → 422。

## max(value: bigint, inclusive?: boolean)

限制最大值。第二個引數預設 `true`。單筆上限、配額封頂時用它。

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(0n).max(10_000_000_000_000_000_000n);
```

超過上限 → 422。

## strict(is?: boolean)

開啟後，`string` / `number` 不再轉成 bigint，只收真正的 bigint。內部已經傳 bigint 時可以開。對外 HTTP 一般保持預設，否則 body 裡的字串數字會 422。

```typescript
import { rule } from '@aomex/common';

rule.bigint().strict();
```

真正的 `123n` 通過；`'123'` → 422。
