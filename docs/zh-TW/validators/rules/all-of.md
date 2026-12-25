---
outline: deep
---

# rule.allOf()

密碼既要夠長，又要帶數字；API Key 既要符合字首，又要符合長度。已經寫好的規則片段，可以用 `rule.allOf([規則A, 規則B, ...])` 疊在一起：同一份輸入必須**同時滿足**數組裡的每一條。有一條失敗時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。

過關後型別是各規則輸出的**交叉**；常見情況是幾條都產出 string，結果仍是 string。組合器至少要寫兩條規則。沒有專屬鏈式方法。可選 / 可空見 [通用鏈式](../chain)。

單個欄位上連續寫 `.length().match()` 往往更好讀。`allOf` 更適合**跨檔案複用**已經存在的規則片段。「恰好一種」用 [oneOf](./one-of)；「至少一種」用 [anyOf](./any-of)。

把這段貼進 `src/schemas/register.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

const passwordBase = rule.string().length({ min: 8, max: 72 });
const passwordDigit = rule.string().match(/\d/);

export const registerBody = schema({
  password: rule.allOf([passwordBase, passwordDigit]), // [!code highlight]
});
```

- `{ password: 'passw0rd' }` → 通過
- `{ password: 'short' }` → 長度不夠 → 422
- `{ password: 'password' }` → 長度夠，但沒有數字 → 422

規則按陣列從左到右執行。前一條若改寫了值，後一條看到的是改寫後的結果。密碼雜湊仍放在 action / 服務層，不要寫進校驗規則。

組合器開了 `optional()` 時，子規則若接受 `''` 或 `null`，會保留該值。詳見 [通用鏈式](../chain)。
