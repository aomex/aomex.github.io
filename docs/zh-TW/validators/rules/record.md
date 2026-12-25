---
outline: deep
---

# rule.record()

功能開關表、多語言文案、標籤到權重的對映：鍵名事先不知道，每個值卻是同一型別。TypeScript 裡這叫 `Record<string, V>`。`rule.record(值規則)` 就是這個形狀。它等價於 `rule.object().additional({ value: 值規則 })`。過關後得到物件，鍵是 string，值是值規則過關後的型別。

某個值不符合規則時，這個鍵**不會出現在結果裡**（物件校驗對額外部索引鍵是「留下能過的」）。若你希望「有一個值不對立刻 422」，把形狀改成 [array](./array) 的物件列表，或在 action 裡再檢查。整個值不是物件（例如傳來陣列）時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。

鍵名固定的物件用 [object](./object)。沒有專屬鏈式方法；可選 / 預設值見 [通用鏈式](../chain)。值上的 `min`、`optional` 等寫在**值規則**上。

把這段貼進 `src/schemas/flags.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const flagsBody = schema({
  features: rule.record(rule.boolean()),
});
```

- `{ features: { darkMode: true, beta: false } }` → 通過
- `{ features: ['darkMode'] }`（陣列，不是物件）→ 422
- `{ darkMode: 'yes' }` 且 `'yes'` 不在布林預設列表裡 → 該鍵不會留在結果中

值也可以是物件形狀：`rule.record({ id: rule.int() })`。這時每個鍵對應 `{ id: number }`。非嚴格模式下，整數規則會把 `'1'` 收成 `1`。

```typescript
import { rule, schema } from '@aomex/common';

export const i18nBody = schema({
  messages: rule.record(rule.string().trim()),
});
```

- `{ messages: { hello: '  Hi  ' } }` → `{ hello: 'Hi' }`
- `{ messages: 'hello' }` → 422
