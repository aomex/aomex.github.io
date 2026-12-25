---
outline: deep
---

# rule.int()

頁碼、每頁條數、自增 ID、庫存件數，都是整數。`rule.int()` 過關後得到 number，並且執行時是整數。query 幾乎總是字串進來，預設會嘗試把 `'2'` 轉成 `2`。小數、`Infinity`、非數字會失敗。

金額請用 [decimal](./decimal)；超過 `Number.MAX_SAFE_INTEGER` 的大整數請用 [bigint](./bigint)。可含小數的評分用 [number](./number)。可選 / 預設值見 [通用鏈式](../chain)。掛到 [查詢字串](/zh-TW/web/query) 後，非法值通常 **422**。

分頁 query 寫在 `src/schemas/list-query.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
});
```

- `GET /users?page=2` → `page` 為 `2`，型別是 number
- 省略 `page` → `page` 為 `1`
- `?page=1.5` 或 `?page=abc` → 422

## min(n, inclusive?: boolean)

限制最小值。第二個引數預設 `true`（包含下限）；寫成 `false` 表示必須**大於** n。頁碼從 1 起、下單數量至少 1 時用它。需要「必須大於 0、0 本身不行」時寫 `min(0, false)`。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
rule.int().min(0, false);
```

- `min(1)`：`1` 通過，`0` → 422
- `min(0, false)`：`1` 通過，`0` → 422

## max(n, inclusive?: boolean)

限制最大值。第二個引數預設 `true`（包含上限）；`false` 表示必須**小於** n。`pageSize` 封頂、一次批次條數上限時用它。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).max(100).default(20);
```

`100` 通過；`101` → 422。

## strict(is?: boolean)

開啟後，**不再**把字串轉成數字：只收真正的 number。JSON body 裡欄位已經是數字時可以開。query / 表單幾乎全是字串，通常不要開。

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

- body 裡的 `18` → 通過
- `'18'` 或 `18.5` → 422

分頁 query 上開 `strict()` 時，`'1'` 進不來，整頁會 422。
