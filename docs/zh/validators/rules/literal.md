---
outline: deep
---

# rule.literal()

Webhook 的 `event`、判别联合里的 `type`、健康检查的 `action: 'ping'`，字段必须**正好等于**某一个值。`rule.literal(...)` 过关后类型收成这个字面量本身（例如 `'ping'`）。

本规则**不做类型转换**：`'1'` 和 `1` 是两个不同的值。不相等时，挂到 [请求实体](/zh/web/body) 后通常 **422**。

可以传入 string、number、boolean 或 `null`。`NaN`、`Infinity` 不能当字面量。没有专属链式方法；可选 / 默认值见 [通用链式](../chain)。多个可选值请用 [enum](./enum)。

把这段贴进 `src/schemas/ping.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const pingBody = schema({
  action: rule.literal('ping'),
});
```

- `{ action: 'ping' }` → 通过，类型是 `'ping'`
- `{ action: 'pong' }` 或 `{ action: 1 }` → 422

其它写法：

```typescript
import { rule } from '@aomex/common';

rule.literal('ok');
rule.literal(1);
rule.literal(true);
rule.literal(null);
```

- `rule.literal(1)` 时，JSON 数字 `1` 通过，字符串 `'1'` 失败
- `rule.literal(null)` 时，字段值必须是 `null`
- `rule.literal('')` 时，空串是合法取值

query 里几乎都是字符串。数字字面量更适合放在 JSON body。query 上若必须用数字，可以走 [enum](./enum) 的默认转换，或先用 [int](./int)。

按 `type` 走不同对象形状，见 [oneOf](./one-of)。
