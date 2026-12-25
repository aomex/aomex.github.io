---
outline: deep
---

# rule.literal()

Webhook 的 `event`、判別聯合裡的 `type`、健康檢查的 `action: 'ping'`，欄位必須**正好等於**某一個值。`rule.literal(...)` 過關後型別收成這個字面量本身（例如 `'ping'`）。

本規則**不做型別轉換**：`'1'` 和 `1` 是兩個不同的值。不相等時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。

可以傳入 string、number、boolean 或 `null`。`NaN`、`Infinity` 不能當字面量。沒有專屬鏈式方法；可選 / 預設值見 [通用鏈式](../chain)。多個可選值請用 [enum](./enum)。

把這段貼進 `src/schemas/ping.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const pingBody = schema({
  action: rule.literal('ping'),
});
```

- `{ action: 'ping' }` → 通過，型別是 `'ping'`
- `{ action: 'pong' }` 或 `{ action: 1 }` → 422

其它寫法：

```typescript
import { rule } from '@aomex/common';

rule.literal('ok');
rule.literal(1);
rule.literal(true);
rule.literal(null);
```

- `rule.literal(1)` 時，JSON 數字 `1` 通過，字串 `'1'` 失敗
- `rule.literal(null)` 時，欄位值必須是 `null`
- `rule.literal('')` 時，空串是合法取值

query 裡幾乎都是字串。數字字面量更適合放在 JSON body。query 上若必須用數字，可以走 [enum](./enum) 的預設轉換，或先用 [int](./int)。

按 `type` 走不同物件形狀，見 [oneOf](./one-of)。
