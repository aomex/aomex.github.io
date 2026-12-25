---
outline: deep
---

# rule.enum()

排序方向、订单状态、成员角色，取值只有几种。`rule.enum()` 把字段限制在有限集合里。过关后类型收成联合字面量（例如 `'asc' | 'desc'`），OpenAPI 里会写成 `enum`。

不在集合里的值，挂到 [查询字符串](/zh/web/query) 后通常 **422**。只能等于某一个值时，用 [literal](./literal)。可选 / 默认值见 [通用链式](../chain)。

列表排序写在 `src/schemas/list-query.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  sort: rule.enum(['asc', 'desc']).default('desc'),
});
```

- `?sort=asc` → `'asc'`
- 省略 `sort` → `'desc'`
- `?sort=hot` → 422

## 直接传入 TypeScript enum

业务里已经有 `enum` 时，不必再手抄一份数组。可以写在 `src/schemas/color.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

enum Color {
  Red = 'red',
  Blue = 'blue',
}

export const patchBody = schema({
  color: rule.enum(Color), // [!code highlight]
});
```

- `{ color: 'red' }` → 通过，类型是 `Color`，可以和 `Color.Red` 比较
- `{ color: 'green' }` → 422

数字 enum 同理：

```typescript
import { rule } from '@aomex/common';

enum Status { // [!code focus:6]
  Off = 0,
  On = 1,
}

rule.enum(Status);
```

没有 `enum` 关键字、只有常量对象时，加上 `as const`：

```typescript
import { rule } from '@aomex/common';

const Role = { Admin: 'admin', User: 'user' } as const;

rule.enum(Role);
```

这时类型是 `'admin' | 'user'`。对象的值只能是 string 或 number；布尔枚举写成 `rule.enum([true, false])`。

## pick(...values 或 values[])

只**保留**列出的取值，得到新的枚举规则。`optional` / `nullable` / `default` 会跟着留下来。管理端能看到全部状态、用户发布接口只允许 `draft` 和 `published` 时用它。

```typescript
import { rule } from '@aomex/common';

const status = rule.enum(['draft', 'published', 'archived']);
status.pick('draft', 'published');
status.pick(['draft', 'published']);
```

传入 TS enum 时，用成员本身：`rule.enum(Color).pick(Color.Red, Color.Blue)`。

`pick` 之后若集合变空，配置阶段会抛错。若原来有 `default('archived')`，`pick` 掉 `archived` 后默认值不在集合里，同样会在配置阶段抛错。

## omit(...values 或 values[])

**去掉**列出的取值，得到新的枚举规则。创建时不能选 `archived`、筛选下拉去掉内部状态时用它。

```typescript
import { rule } from '@aomex/common';

rule.enum(['draft', 'published', 'archived']).omit('archived');
```

去掉之后，`'archived'` 会 422。同样要保证 `default` 仍落在新集合里。

## strict(is?: boolean)

默认情况下，query 里的 `'1'` 可以收成数字枚举 `1`，`'true'` 可以收成布尔 `true`。打开 strict 后，不再做这种转换。JSON body 里数字枚举已经是 number 时可以开；query 字符串通常保持默认。

```typescript
import { rule } from '@aomex/common';

rule.enum([0, 1, 2]).strict();
```

- `1` → 通过
- `'1'` → 422
