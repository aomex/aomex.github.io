---
outline: deep
---

# rule.email()

註冊賬號、通知收件人、邀請郵件，欄位值應當是郵箱形態的字串。`rule.email()` 只檢查格式，不查這個郵箱是否真的存在、能不能收到信。過關後型別是 `string`。OpenAPI 裡通常會標成 `format: email`。

schema 見 [schema](../schema)。可選 / 預設值見 [通用鏈式](../chain)。掛到 [請求實體](/zh-TW/web/body) 後，格式不對時路由通常回 **422**。

「必須是郵箱」請用本工廠。不要用 `rule.string().match(...)` 自己拼郵箱正則。

把這段貼進 `src/schemas/register.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const registerBody = schema({
  email: rule.email(), // [!code highlight]
  password: rule.string().length({ min: 8 }),
});
```

- `{ email: 'ada@example.com' }` → 通過
- `{ email: 'ada@' }` 或 `'not-email'` → 422

發不發得出去、要不要驗證碼，放在 action / 服務層。登入名既可以是郵箱、也可以是工號時，用 [anyOf](./any-of) 組合。

## match(pattern: RegExp)

郵箱格式已經通過之後，再疊一層正則。企業註冊只允許公司域、內測只放行指定字尾時用它。

```typescript
import { rule } from '@aomex/common';

rule.email().match(/@acme\.com$/i);
```

- `'ada@acme.com'` → 通過，型別仍是 string
- `'ada@gmail.com'` → 郵箱格式能過，但 match 失敗 → 422

本規則公開的專屬方法只有 `match()`。去空格、限長度寫在通用鏈或業務層。
