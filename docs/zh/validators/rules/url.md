---
outline: deep
---

# rule.url()

头像地址、首页、支付回调、文档链接，都是完整 URL。`rule.url()` 要求字符串能解析成 URL，并且协议在允许列表里。默认只收 `http` 和 `https`。过关后仍是你传入的那串地址，类型是 `string`。

少了 `://`、协议不在列表、或根本不是 URL，挂到 [请求实体](/zh/web/body) 后通常 **422**。可选 / 默认值见 [通用链式](../chain)。

头像可以不填时，把这段贴进 `src/schemas/profile.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  avatar: rule.url().optional(),
});
```

- `{ avatar: 'https://cdn.example.com/u/1.png' }` → 通过
- `{ avatar: 'not a url' }` 或 `'ftp://files.example.com/a'`（默认协议列表不含 ftp）→ 422

本规则专属方法是 `scheme()`。

## scheme(schemes: string[])

**覆盖**允许的协议列表（不是在默认列表上追加）。协议名不区分大小写。不调用时默认 `['http', 'https']`。

生产回调只要 HTTPS、内网镜像同时允许 http 和 https、少见协议（如 ftp）需要你显式列出时，再改。

```typescript
import { rule } from '@aomex/common';

rule.url().scheme(['https']);
rule.url().scheme(['https', 'http']);
```

回调字段的完整例子：

```typescript
import { rule, schema } from '@aomex/common';

export const webhookBody = schema({
  callback: rule.url().scheme(['https']),
});
```

- `'https://hooks.example.com/pay'` → 通过
- `'http://hooks.example.com/pay'` → 422（列表里没有 http）

`scheme(['https'])` 会换掉默认列表。若你还想保留 http，把 `'http'` 一并写上。

相近：[email](./email)、[string](./string)、[ip](./ip)。
