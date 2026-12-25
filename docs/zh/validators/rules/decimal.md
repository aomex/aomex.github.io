---
outline: deep
---

# rule.decimal()

金额、汇率、税率对精度敏感：普通 number 会碰到 `0.1 + 0.2` 这类浮点误差。`rule.decimal()` 用 [decimal.js](https://mikemcl.github.io/decimal.js/) 收成 `Decimal` 实例。默认会把 `string` / `number` 转成 `Decimal`。加减请继续在 `Decimal` 上算。

普通评分、比例可以用 [number](./number)。可选见 [通用链式](../chain)。本规则的 `default` 会把字符串 / 数字包成 `Decimal`，语义仍见该页。挂到 [请求实体](/zh/web/body) 后，非法数字或超出范围通常 **422**。

OpenAPI / 前端常常把金额看成 string。响应前用 `.toString()` 再发出去。带方法的 `Decimal` 对象直接进 JSON 会变成一堆内部字段。

把这段贴进 `src/schemas/pay.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const payBody = schema({
  amount: rule.decimal().min('0.01').max('50000'),
});
```

- `{ amount: '19.99' }` → `Decimal` 实例
- `{ amount: '0' }` 或 `'abc'` → 422

## min(value, inclusive?: boolean)

限制最小值。`value` 可以是 string、number 或 `Decimal`。第二个参数默认 `true`。最小支付额、余额不能为负时用它。

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01');
rule.decimal().min(0, false);
```

`min('0.01')` 时 `'0.01'` 通过，`'0'` → 422。

## max(value, inclusive?: boolean)

限制最大值。参数形态与 `min` 相同。单笔封顶、折扣不超过 1 时用它。

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01').max('50000');
```

`'50000'` 通过；`'50000.01'` → 422。

## strict(is?: boolean)

打开后，string / number 不再转成 `Decimal`，只收已经是 `Decimal` 的值。内部函数之间已经传 `Decimal` 时可以开。对外 HTTP 一般保持默认。

```typescript
import { rule } from '@aomex/common';

rule.decimal().strict();
```

`'1.5'` 在 strict 下 → 422。
