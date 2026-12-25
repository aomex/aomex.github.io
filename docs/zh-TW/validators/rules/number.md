---
outline: deep
---

# rule.number()

評分、比例、經緯度、完成度，可以帶小數。`rule.number()` 收的是**有限數字**：`Infinity`、`NaN`、非數字都會失敗。query 裡的 `'3.5'` 預設會轉成 `3.5`。過關後型別是 number。

金額、匯率不要用普通浮點硬扛，請用 [decimal](./decimal)。只要整數請用 [int](./int)。可選 / 預設值見 [通用鏈式](../chain)。掛到 [請求實體](/zh-TW/web/body) 後，非法值通常 **422**。

評分欄位寫在 `src/schemas/rating.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const ratingBody = schema({
  score: rule.number().min(0).max(5).precision(1),
});
```

- `{ score: 4.56 }` → 先按 1 位小數處理，再比範圍，常見結果是 `4.6`
- `{ score: 6 }` 或 `{ score: 'abc' }` → 422

## min(n, inclusive?: boolean)

限制最小值。第二個引數預設 `true`（包含下限）；`false` 表示必須大於 n。權重、進度不能為負，或係數必須大於 0 時用它。

```typescript
import { rule } from '@aomex/common';

rule.number().min(0);
rule.number().min(0, false);
```

`min(0)` 時 `0` 通過；`min(0, false)` 時 `0` → 422。

## max(n, inclusive?: boolean)

限制最大值。第二個引數預設 `true`。五星封頂、比例不超過 1 時用它。

```typescript
import { rule } from '@aomex/common';

rule.number().min(0).max(5);
```

`5` 通過；`5.1` → 422。

## precision(decimals: number)

按指定小數位數處理：用 `.toFixed()` 去掉多餘小數，**再**參與 min / max。過關後型別仍是 number，但執行時的值可能已經四捨五入。滑塊會帶一長串小數、介面約定「最多兩位」時用它。

```typescript
import { rule } from '@aomex/common';

rule.number().precision(2);
rule.number().min(0).max(100).precision(1);
```

`4.56` 在 `precision(1)` 下常見變成 `4.6`。若業務要用銀行家舍入等其它規則，在 [transform](../chain) 或業務層處理。賬本精度不要靠 `number().precision(2)`，走 [decimal](./decimal)。

## strict(is?: boolean)

開啟後，字串不再轉成數字。JSON body 保證已是 number 時可以開；query 保持預設寬鬆。

```typescript
import { rule } from '@aomex/common';

rule.number().strict();
```

`1.5` 通過；`'1.5'` → 422。
