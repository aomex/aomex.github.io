---
outline: deep
---

# rule.anyOf()

登入名可能是郵箱，也可能是 `@工號`；搜尋詞可能是 UUID，也可能是 slug。`rule.anyOf([規則A, 規則B, ...])` 要求入參**至少滿足其中一條**。多條都能過也算成功，結果取校驗過程中留下的值。一條都對不上時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。

過關後型別是各分支的**聯合**，通常比單獨一條 `string` 更寬。若分支輸出型別不同，action 裡要先收窄。組合器至少要寫兩條規則。沒有專屬鏈式方法。可選 / 可空見 [通用鏈式](../chain)。必須「恰好一種」時用 [oneOf](./one-of)。

把這段貼進 `src/schemas/login.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const loginBody = schema({
  account: rule.anyOf([ // [!code focus:4]
    rule.email(),
    rule.string().match(/^@[a-z0-9_-]+$/i),
  ]),
  password: rule.string().length({ min: 8 }),
});
```

兩條分支過關後都是 string。

- `{ account: 'ada@example.com', password: 'secret123' }` → 通過
- `{ account: '@ada_01', password: 'secret123' }` → 通過
- `{ account: 'not-an-account', password: 'secret123' }` → 422

若兩條規則重疊、同一個值兩條都能過，anyOf 仍算成功；同樣場景在 [oneOf](./one-of) 會失敗。

組合器開了 `optional()` 時，子規則若接受 `''` 或 `null`，會保留該值。詳見 [通用鏈式](../chain)。
