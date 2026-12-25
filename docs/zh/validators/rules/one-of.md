---
outline: deep
---

# rule.oneOf()

支付方式只能是银行卡**或**余额，不能两种规则同时成立。`rule.oneOf([规则A, 规则B, ...])` 要求入参**恰好命中其中一条**。一条都对不上会失败；两条及以上都能过，也算失败。适合判别联合、互斥的形态。

过关后类型是各分支输出的**联合**。失败时，挂到 [请求实体](/zh/web/body) 后通常 **422**。组合器至少要写两条规则。子规则自己的 `min`、`match` 仍然生效。没有专属链式方法。公开链一般是 optional / nullable / refine / transform / docs，见 [通用链式](../chain)。类型提示里没有 `default()` 时，以编辑器为准。

「至少命中一种、多种也能过」用 [anyOf](./any-of)；「每条都必须过」用 [allOf](./all-of)。判别字段请用 [literal](./literal) 钉死，避免两条规则重叠。

把这段贴进 `src/schemas/pay-method.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const payMethodBody = schema({
  method: rule.oneOf([ // [!code focus:10]
    rule.object({
      type: rule.literal('card'),
      last4: rule.string().length(4),
    }),
    rule.object({
      type: rule.literal('balance'),
      amount: rule.decimal().min('0.01'),
    }),
  ]),
});
```

过关后是两种对象形状的联合。用 `method.type` 收窄后再读 `last4` 或 `amount`。

- `{ method: { type: 'card', last4: '4242' } }` → 通过
- `{ method: { type: 'cash' } }` → 哪条都对不上 → 422
- 若两条规则写得太宽、同一个值两条都能过 → 也会 422

组合器开了 `optional()` 时，`''` 和（组合器自身未 `nullable` 的）`null` 会先交给子规则：子规则接受就保留原值；全部子规则都把该值当成没填，才收成 `undefined`。详见 [通用链式](../chain)。
