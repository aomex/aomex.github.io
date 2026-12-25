---
outline: deep
---

# rule.int()

页码、每页条数、自增 ID、库存件数，都是整数。`rule.int()` 过关后得到 number，并且运行时是整数。query 几乎总是字符串进来，默认会尝试把 `'2'` 转成 `2`。小数、`Infinity`、非数字会失败。

金额请用 [decimal](./decimal)；超过 `Number.MAX_SAFE_INTEGER` 的大整数请用 [bigint](./bigint)。可含小数的评分用 [number](./number)。可选 / 默认值见 [通用链式](../chain)。挂到 [查询字符串](/zh/web/query) 后，非法值通常 **422**。

分页 query 写在 `src/schemas/list-query.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
});
```

- `GET /users?page=2` → `page` 为 `2`，类型是 number
- 省略 `page` → `page` 为 `1`
- `?page=1.5` 或 `?page=abc` → 422

## min(n, inclusive?: boolean)

限制最小值。第二个参数默认 `true`（包含下限）；写成 `false` 表示必须**大于** n。页码从 1 起、下单数量至少 1 时用它。需要「必须大于 0、0 本身不行」时写 `min(0, false)`。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
rule.int().min(0, false);
```

- `min(1)`：`1` 通过，`0` → 422
- `min(0, false)`：`1` 通过，`0` → 422

## max(n, inclusive?: boolean)

限制最大值。第二个参数默认 `true`（包含上限）；`false` 表示必须**小于** n。`pageSize` 封顶、一次批量条数上限时用它。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).max(100).default(20);
```

`100` 通过；`101` → 422。

## strict(is?: boolean)

打开后，**不再**把字符串转成数字：只收真正的 number。JSON body 里字段已经是数字时可以开。query / 表单几乎全是字符串，通常不要开。

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

- body 里的 `18` → 通过
- `'18'` 或 `18.5` → 422

分页 query 上开 `strict()` 时，`'1'` 进不来，整页会 422。
