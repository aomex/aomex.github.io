---
outline: deep
---

# rule.allOf()

密码既要够长，又要带数字；API Key 既要符合前缀，又要符合长度。已经写好的规则片段，可以用 `rule.allOf([规则A, 规则B, ...])` 叠在一起：同一份输入必须**同时满足**数组里的每一条。有一条失败时，挂到 [请求实体](/zh/web/body) 后通常 **422**。

过关后类型是各规则输出的**交叉**；常见情况是几条都产出 string，结果仍是 string。组合器至少要写两条规则。没有专属链式方法。可选 / 可空见 [通用链式](../chain)。

单个字段上连续写 `.length().match()` 往往更好读。`allOf` 更适合**跨文件复用**已经存在的规则片段。「恰好一种」用 [oneOf](./one-of)；「至少一种」用 [anyOf](./any-of)。

把这段贴进 `src/schemas/register.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

const passwordBase = rule.string().length({ min: 8, max: 72 });
const passwordDigit = rule.string().match(/\d/);

export const registerBody = schema({
  password: rule.allOf([passwordBase, passwordDigit]), // [!code highlight]
});
```

- `{ password: 'passw0rd' }` → 通过
- `{ password: 'short' }` → 长度不够 → 422
- `{ password: 'password' }` → 长度够，但没有数字 → 422

规则按数组从左到右执行。前一条若改写了值，后一条看到的是改写后的结果。密码哈希仍放在 action / 服务层，不要写进校验规则。

组合器开了 `optional()` 时，子规则若接受 `''` 或 `null`，会保留该值。详见 [通用链式](../chain)。
