---
outline: deep
---

# rule.record()

功能开关表、多语言文案、标签到权重的映射：键名事先不知道，每个值却是同一类型。TypeScript 里这叫 `Record<string, V>`。`rule.record(值规则)` 就是这个形状。它等价于 `rule.object().additional({ value: 值规则 })`。过关后得到对象，键是 string，值是值规则过关后的类型。

某个值不符合规则时，这个键**不会出现在结果里**（对象校验对额外键是「留下能过的」）。若你希望「有一个值不对立刻 422」，把形状改成 [array](./array) 的对象列表，或在 action 里再检查。整个值不是对象（例如传来数组）时，挂到 [请求实体](/zh/web/body) 后通常 **422**。

键名固定的对象用 [object](./object)。没有专属链式方法；可选 / 默认值见 [通用链式](../chain)。值上的 `min`、`optional` 等写在**值规则**上。

把这段贴进 `src/schemas/flags.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const flagsBody = schema({
  features: rule.record(rule.boolean()),
});
```

- `{ features: { darkMode: true, beta: false } }` → 通过
- `{ features: ['darkMode'] }`（数组，不是对象）→ 422
- `{ darkMode: 'yes' }` 且 `'yes'` 不在布尔默认列表里 → 该键不会留在结果中

值也可以是对象形状：`rule.record({ id: rule.int() })`。这时每个键对应 `{ id: number }`。非严格模式下，整数规则会把 `'1'` 收成 `1`。

```typescript
import { rule, schema } from '@aomex/common';

export const i18nBody = schema({
  messages: rule.record(rule.string().trim()),
});
```

- `{ messages: { hello: '  Hi  ' } }` → `{ hello: 'Hi' }`
- `{ messages: 'hello' }` → 422
