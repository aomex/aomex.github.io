---
outline: deep
---

# rule.tuple()

起止时间对、`[标签, 下限]`、命令名后面跟可变参数：数组的**每一位含义可以不同**。`rule.tuple([规则, 规则, ...])` 按位置校验。没写 `rest()` 时，长度必须和你声明的位数完全一致。过关后类型是元组，例如 `[Date, Date]`。

同质列表（一串 id、一串标签）用 [array](./array)。长度不对或某一位类型不对时，挂到 [请求实体](/zh/web/body) 后通常 **422**。

可选 / 默认值见 [通用链式](../chain)，它们作用在**整个元组**上，不会让中间某一位缺席。某一位本身可选，把 `optional()` 写在那一位的规则上。

元素可以是 `rule.xxx()`、裸字段表 `{ id: rule.int() }`，或已有 [schema](../schema)。空的 `rule.tuple([])` 只接受 `[]`。

起止时间写在 `src/schemas/window.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([ // [!code focus:4]
    rule.date(),
    rule.date(),
  ]),
});
```

- `{ name: 'sale', window: ['2026-12-25T00:00:00.000Z', '2026-12-26T00:00:00.000Z'] }` → `window` 是 `[Date, Date]`
- 少一位、多一位、或某一位不是日期 → 422

某一位允许缺省时：

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string().optional(), rule.int()]);
```

稀疏数组里第 0 位缺失时，这一位按 optional 处理；第 1 位仍必须是整数。

## rest(validator)

固定前缀之后，还允许**零个或多个**尾项，尾项都用同一条规则。再次调用 `rest()` 会**替换**上一次的尾项规则。CLI 的 argv（先命令名，后面任意个参数）、前几位固定、后面一串同类型 flags 时用它。命令规则可以放在 `src/schemas/command.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const commandBody = schema({
  argv: rule.tuple([rule.string()]).rest(rule.string()),
});
```

这时 `argv` 的类型是 `[string, ...string[]]`：至少要有命令名，后面可以再跟任意个字符串。

- `['deploy']` 或 `['deploy', '--force', 'prod']` → 通过
- `[]`（缺命令名）或尾项不是字符串 → 422

其它写法：

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
rule.tuple([rule.string()]).rest({ id: rule.int() });
rule.tuple([]).rest(rule.int());
```

- 第一行：`['a', 1]` 和 `['a', 1, true, false]` 都能过
- 第二行：尾项也可以是对象形状
- 第三行：空前缀，等价于「任意个 int」
