---
outline: deep
---

# rule.any()

外掛 `settings`、審計日誌的 before / after、遷移期還說不清的欄位：形狀暫時定不下來，但值必須出現。`rule.any()` **幾乎不約束形狀**，只要值算「有」，就原樣收下。

過關後型別很寬（常見 JSON 形態的聯合，以編輯器推斷為準）。OpenAPI 裡也會比較含糊。消費結果時，你往往還要自己再收窄，或換成更具體的規則。沒有專屬鏈式方法；可選 / 預設值見 [通用鏈式](../chain)。

鍵名隨意、但每個值型別相同，用 [record](./record)。多種已知形狀用 [oneOf](./one-of)。對外 API 長期使用 `rule.any()`，前端和文件都看不到真實形狀。聯調結束後請換成 [object](./object) 或 [record](./record)。

把這段貼進 `src/schemas/plugin.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const pluginBody = schema({
  name: rule.string(),
  settings: rule.any().optional(), // [!code highlight]
});
```

`{ name: 'ocr', settings: { limit: 10 } }` 和 `{ name: 'ocr', settings: ['a', 'b'] }` 都能通過；`name` 缺失時掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。`settings` 本身幾乎不會因為形狀失敗。掛到路由後，`name` 是 string，`settings` 仍要你自己收窄，或換成具體規則。
