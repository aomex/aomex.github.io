---
outline: deep
---

# rule.anyOf()

登录名可能是邮箱，也可能是 `@工号`；搜索词可能是 UUID，也可能是 slug。`rule.anyOf([规则A, 规则B, ...])` 要求入参**至少满足其中一条**。多条都能过也算成功，结果取校验过程中留下的值。一条都对不上时，挂到 [请求实体](/zh/web/body) 后通常 **422**。

过关后类型是各分支的**联合**，通常比单独一条 `string` 更宽。若分支输出类型不同，action 里要先收窄。组合器至少要写两条规则。没有专属链式方法。可选 / 可空见 [通用链式](../chain)。必须「恰好一种」时用 [oneOf](./one-of)。

把这段贴进 `src/schemas/login.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const loginBody = schema({
  account: rule.anyOf([ // [!code focus:4]
    rule.email(),
    rule.string().match(/^@[a-z0-9_-]+$/i),
  ]),
  password: rule.string().length({ min: 8 }),
});
```

两条分支过关后都是 string。

- `{ account: 'ada@example.com', password: 'secret123' }` → 通过
- `{ account: '@ada_01', password: 'secret123' }` → 通过
- `{ account: 'not-an-account', password: 'secret123' }` → 422

若两条规则重叠、同一个值两条都能过，anyOf 仍算成功；同样场景在 [oneOf](./one-of) 会失败。

组合器开了 `optional()` 时，子规则若接受 `''` 或 `null`，会保留该值。详见 [通用链式](../chain)。
