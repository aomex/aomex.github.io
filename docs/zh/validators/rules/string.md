---
outline: deep
---

# rule.string()

昵称、标题、搜索词、备注，本质都是一段文本。`rule.string()` 要求这个字段是字符串，过关后类型是 `string`。默认会把空串 `''` 当成「没传」：字段必填时，提交 `''` 会失败。

schema（字段表）的写法见 [schema](../schema)。可选、默认值见 [通用链式](../chain)。挂到路由见 [请求实体](/zh/web/body) 或 [查询字符串](/zh/web/query)；校验失败时，路由通常回 **422**。

把这段贴进 `src/schemas/profile.schema.ts`（没有这个文件就新建）：

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  displayName: rule.string().trim().length({ min: 1, max: 32 }), // [!code highlight]
  bio: rule.string().trim().optional(),
});
```

- `{ displayName: '  Ada  ' }` → `displayName` 为 `'Ada'`（先去掉两端空格，再量长度）
- `{ displayName: '' }` 或超过 32 个字符 → 422
- `bio` 没传或传 `''` → `undefined`（`optional()` 把空串当成没传）

邮箱、链接、UUID 请用专用工厂，见文末。下面只讲 string 自己的方法。

## trim(is?: boolean)

去掉两端空格，再做后面的长度、正则检查。表单、粘贴、输入法经常带空格；不 trim 时，`' Ada'` 和 `'Ada'` 看起来一样，查库却对不上。

```typescript
import { rule } from '@aomex/common';

rule.string().trim();
rule.string().trim().length({ min: 1, max: 32 });
```

默认**不**去空格。要保留两端空格时不必调用；已经开过、又要关掉，写 `trim(false)`。

## length(n | { min?, max? })

限制长度。`length(6)` 表示必须正好 6 个字符；`length({ min: 8, max: 128 })` 表示最短 8、最长 128。长度按 JavaScript 的 `.length` 计算（UTF-16 码元）。

验证码固定位数、密码最短长度、备注上限，都适合用它。

```typescript
import { rule } from '@aomex/common';

rule.string().length(6);
rule.string().length({ min: 8, max: 128 });
```

和 `trim()` 一起用时，长度按 **trim 之后** 的字符串计算。太短或太长 → 422。

## match(pattern: RegExp)

要求字符串匹配你给的正则。用户名只允许字母开头、邀请码固定格式，可以用它。

```typescript
import { rule } from '@aomex/common';

rule.string().trim().match(/^[a-z][a-z0-9_]{2,31}$/i);
```

- `'ada_01'` → 通过
- `'Ada!'` → 422

「必须是邮箱」请用 [rule.email()](./email)，「必须是链接」请用 [rule.url()](./url)。自己拼正则，OpenAPI 里的 format 往往不准。

## allowEmptyString()

默认 `''` 会被当成没传。开了 `allowEmptyString()` 之后，空串是合法的 string，会原样留下。

搜索框清空仍提交 `q=`、备注允许显式存空串、前端受控组件的 `value=""`，都需要这一步。

```typescript
import { rule } from '@aomex/common';

rule.string().allowEmptyString().default('');
```

- 传入 `''` → `''`
- 没开 `allowEmptyString()` 又开了 `optional()` 时，`''` 往往会变成 `undefined`

字段可以不传、同时又要把空串当合法值时，记得调用 `allowEmptyString()`。

专用形态：[email](./email) · [url](./url) · [uuid](./uuid) · [ulid](./ulid) · [ip](./ip) · [hash](./hash)。
