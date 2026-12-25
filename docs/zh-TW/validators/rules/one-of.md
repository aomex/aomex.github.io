---
outline: deep
---

# rule.oneOf()

支付方式只能是銀行卡**或**餘額，不能兩種規則同時成立。`rule.oneOf([規則A, 規則B, ...])` 要求入參**恰好命中其中一條**。一條都對不上會失敗；兩條及以上都能過，也算失敗。適合判別聯合、互斥的形態。

過關後型別是各分支輸出的**聯合**。失敗時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。組合器至少要寫兩條規則。子規則自己的 `min`、`match` 仍然生效。沒有專屬鏈式方法。公開鏈一般是 optional / nullable / refine / transform / docs，見 [通用鏈式](../chain)。型別提示裡沒有 `default()` 時，以編輯器為準。

「至少命中一種、多種也能過」用 [anyOf](./any-of)；「每條都必須過」用 [allOf](./all-of)。判別欄位請用 [literal](./literal) 釘死，避免兩條規則重疊。

把這段貼進 `src/schemas/pay-method.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const payMethodBody = schema({
  method: rule.oneOf([ // [!code focus:10]
    rule.object({
      type: rule.literal('card'),
      last4: rule.string().length(4),
    }),
    rule.object({
      type: rule.literal('balance'),
      amount: rule.decimal().min('0.01'),
    }),
  ]),
});
```

過關後是兩種物件形狀的聯合。用 `method.type` 收窄後再讀 `last4` 或 `amount`。

- `{ method: { type: 'card', last4: '4242' } }` → 通過
- `{ method: { type: 'cash' } }` → 哪條都對不上 → 422
- 若兩條規則寫得太寬、同一個值兩條都能過 → 也會 422

組合器開了 `optional()` 時，`''` 和（組合器自身未 `nullable` 的）`null` 會先交給子規則：子規則接受就保留原值；全部子規則都把該值當成沒填，才收成 `undefined`。詳見 [通用鏈式](../chain)。
