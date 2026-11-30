---
outline: deep
---

# rule.tuple()

校验 **按位置含义不同的数组**：起止时间对、`[标签, 下限]`、命令名 + 可变参数——每一位可以是不同规则，长度默认也固定。

同质列表（一串 id、一串标签）用 [array](./array)。通用链见 [通用链式](../chain)，下文只写**本规则专属**方法。

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([ // [!code focus:3]
    rule.date(),
    rule.date(),
  ]),
});
// window 推断为 [Date, Date]；少一位或多一位都会失败
```

- 传入的数组按**下标**逐个套对应规则；元素可以是 `rule.xxx()`、裸字段表 `{ id: rule.int() }`、或已有 [schema](../schema)。
- 没挂 `rest()` 时，长度必须与声明位数完全一致（空 `rule.tuple([])` 只收 `[]`）。
- 整段可缺省时用 `.optional()` / `.default([...])`——作用在**整个元组**，不会把某一位移成可缺位。
- OpenAPI 写成 `prefixItems`；无 `rest` 时 `items: false` 且带 `minItems` / `maxItems`。

### rest(validator)

**什么时候用：** 前面几位固定，后面还要零个或多个同规则尾项（CLI argv、可变 flags）。

```typescript
import { rule, schema } from '@aomex/common';

export const commandSchema = schema({
  argv: rule
    .tuple([rule.string()])
    .rest(rule.string()), // [!code highlight]
});
// 推断 [string, ...string[]]：至少命令名，后面可跟任意个字符串参数
```

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
// ['a', 1] / ['a', 1, true, false] 都过；缺前缀或尾项类型不对会失败

rule.tuple([rule.string()]).rest({ id: rule.int() });
// 尾项也可以是对象形状
```

再次调用 `rest()` 会**替换**上一次的尾项规则，不会叠加两套。空前缀也可以：`rule.tuple([]).rest(rule.int())` 等价「任意个 int」。

某一位本身允许缺省，把 optional 写在**该位规则**上，例如 `rule.tuple([rule.string().optional(), rule.int()])`——稀疏数组里缺第 0 位时仍可过。

通用链见 [通用链式](../chain)；[array](./array)、[object](./object)、[schema](../schema)。
