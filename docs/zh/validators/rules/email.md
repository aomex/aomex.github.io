---
outline: deep
---

# rule.email()

注册账号、通知收件人、邀请邮件，字段值应当是邮箱形态的字符串。`rule.email()` 只检查格式，不查这个邮箱是否真的存在、能不能收到信。过关后类型是 `string`。OpenAPI 里通常会标成 `format: email`。

schema 见 [schema](../schema)。可选 / 默认值见 [通用链式](../chain)。挂到 [请求实体](/zh/web/body) 后，格式不对时路由通常回 **422**。

「必须是邮箱」请用本工厂。不要用 `rule.string().match(...)` 自己拼邮箱正则。

把这段贴进 `src/schemas/register.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const registerBody = schema({
  email: rule.email(), // [!code highlight]
  password: rule.string().length({ min: 8 }),
});
```

- `{ email: 'ada@example.com' }` → 通过
- `{ email: 'ada@' }` 或 `'not-email'` → 422

发不发得出去、要不要验证码，放在 action / 服务层。登录名既可以是邮箱、也可以是工号时，用 [anyOf](./any-of) 组合。

## match(pattern: RegExp)

邮箱格式已经通过之后，再叠一层正则。企业注册只允许公司域、内测只放行指定后缀时用它。

```typescript
import { rule } from '@aomex/common';

rule.email().match(/@acme\.com$/i);
```

- `'ada@acme.com'` → 通过，类型仍是 string
- `'ada@gmail.com'` → 邮箱格式能过，但 match 失败 → 422

本规则公开的专属方法只有 `match()`。去空格、限长度写在通用链或业务层。
