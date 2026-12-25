---
outline: deep
---

# rule.decimal()

金額、匯率、稅率對精度敏感：普通 number 會碰到 `0.1 + 0.2` 這類浮點誤差。`rule.decimal()` 用 [decimal.js](https://mikemcl.github.io/decimal.js/) 收成 `Decimal` 例項。預設會把 `string` / `number` 轉成 `Decimal`。加減請繼續在 `Decimal` 上算。

普通評分、比例可以用 [number](./number)。可選見 [通用鏈式](../chain)。本規則的 `default` 會把字串 / 數字包成 `Decimal`，語義仍見該頁。掛到 [請求實體](/zh-TW/web/body) 後，非法數字或超出範圍通常 **422**。

OpenAPI / 前端常常把金額看成 string。響應前用 `.toString()` 再發出去。帶方法的 `Decimal` 物件直接進 JSON 會變成一堆內部欄位。

把這段貼進 `src/schemas/pay.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const payBody = schema({
  amount: rule.decimal().min('0.01').max('50000'),
});
```

- `{ amount: '19.99' }` → `Decimal` 例項
- `{ amount: '0' }` 或 `'abc'` → 422

## min(value, inclusive?: boolean)

限制最小值。`value` 可以是 string、number 或 `Decimal`。第二個引數預設 `true`。最小支付額、餘額不能為負時用它。

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01');
rule.decimal().min(0, false);
```

`min('0.01')` 時 `'0.01'` 通過，`'0'` → 422。

## max(value, inclusive?: boolean)

限制最大值。引數形態與 `min` 相同。單筆封頂、折扣不超過 1 時用它。

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01').max('50000');
```

`'50000'` 通過；`'50000.01'` → 422。

## strict(is?: boolean)

開啟後，string / number 不再轉成 `Decimal`，只收已經是 `Decimal` 的值。內部函式之間已經傳 `Decimal` 時可以開。對外 HTTP 一般保持預設。

```typescript
import { rule } from '@aomex/common';

rule.decimal().strict();
```

`'1.5'` 在 strict 下 → 422。
