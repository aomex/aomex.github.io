---
outline: deep
---

# rule.ulid()

訂單號、同步游標 `after`，有的系統不用 UUID，而用 [ULID](https://github.com/ulid/spec)：固定 26 個字元，大致按時間有序。`rule.ulid()` 檢查字串形態——第一位是 `0`～`7`，其餘用 Crockford 字母表，並且必須大寫。過關後型別是 `string`。

本規則沒有版本引數，也沒有專屬鏈式方法。可選 / 預設值見 [通用鏈式](../chain)。UUID 用 [uuid](./uuid)。

訂單詳情的路徑引數見 [路徑引數](/zh-TW/web/params)。把規則寫進 `src/schemas/order-params.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const orderParams = schema({
  orderId: rule.ulid(),
});
```

- `/orders/01ARZ3NDEKTSV4RRFFQ69G5FAV` → 通過，掛到路由後型別是 string
- 長度不對、含小寫、或含 `I` / `L` / `O` / `U` → 通常 **422**

客戶端若傳來小寫 ULID，本規則會失敗。需要相容時，在業務入口統一轉成大寫，或改用更寬的 [string](./string)（不推薦當對外 id）。形態錯用 422；訂單不存在再用 404。
