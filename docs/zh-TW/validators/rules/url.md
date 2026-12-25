---
outline: deep
---

# rule.url()

頭像地址、首頁、支付回撥、文件連結，都是完整 URL。`rule.url()` 要求字串能解析成 URL，並且協議在允許列表裡。預設只收 `http` 和 `https`。過關後仍是你傳入的那串地址，型別是 `string`。

少了 `://`、協議不在列表、或根本不是 URL，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。可選 / 預設值見 [通用鏈式](../chain)。

頭像可以不填時，把這段貼進 `src/schemas/profile.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  avatar: rule.url().optional(),
});
```

- `{ avatar: 'https://cdn.example.com/u/1.png' }` → 通過
- `{ avatar: 'not a url' }` 或 `'ftp://files.example.com/a'`（預設協議列表不含 ftp）→ 422

本規則專屬方法是 `scheme()`。

## scheme(schemes: string[])

**覆蓋**允許的協議列表（不是在預設列表上追加）。協議名不區分大小寫。不呼叫時預設 `['http', 'https']`。

生產回撥只要 HTTPS、內網映象同時允許 http 和 https、少見協議（如 ftp）需要你顯式列出時，再改。

```typescript
import { rule } from '@aomex/common';

rule.url().scheme(['https']);
rule.url().scheme(['https', 'http']);
```

回撥欄位的完整例子：

```typescript
import { rule, schema } from '@aomex/common';

export const webhookBody = schema({
  callback: rule.url().scheme(['https']),
});
```

- `'https://hooks.example.com/pay'` → 通過
- `'http://hooks.example.com/pay'` → 422（列表裡沒有 http）

`scheme(['https'])` 會換掉預設列表。若你還想保留 http，把 `'http'` 一併寫上。

相近：[email](./email)、[string](./string)、[ip](./ip)。
