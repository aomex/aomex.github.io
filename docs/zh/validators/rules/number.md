---
outline: deep
---

# rule.number()

评分、比例、经纬度、完成度，可以带小数。`rule.number()` 收的是**有限数字**：`Infinity`、`NaN`、非数字都会失败。query 里的 `'3.5'` 默认会转成 `3.5`。过关后类型是 number。

金额、汇率不要用普通浮点硬扛，请用 [decimal](./decimal)。只要整数请用 [int](./int)。可选 / 默认值见 [通用链式](../chain)。挂到 [请求实体](/zh/web/body) 后，非法值通常 **422**。

评分字段写在 `src/schemas/rating.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const ratingBody = schema({
  score: rule.number().min(0).max(5).precision(1),
});
```

- `{ score: 4.56 }` → 先按 1 位小数处理，再比范围，常见结果是 `4.6`
- `{ score: 6 }` 或 `{ score: 'abc' }` → 422

## min(n, inclusive?: boolean)

限制最小值。第二个参数默认 `true`（包含下限）；`false` 表示必须大于 n。权重、进度不能为负，或系数必须大于 0 时用它。

```typescript
import { rule } from '@aomex/common';

rule.number().min(0);
rule.number().min(0, false);
```

`min(0)` 时 `0` 通过；`min(0, false)` 时 `0` → 422。

## max(n, inclusive?: boolean)

限制最大值。第二个参数默认 `true`。五星封顶、比例不超过 1 时用它。

```typescript
import { rule } from '@aomex/common';

rule.number().min(0).max(5);
```

`5` 通过；`5.1` → 422。

## precision(decimals: number)

按指定小数位数处理：用 `.toFixed()` 去掉多余小数，**再**参与 min / max。过关后类型仍是 number，但运行时的值可能已经四舍五入。滑块会带一长串小数、接口约定「最多两位」时用它。

```typescript
import { rule } from '@aomex/common';

rule.number().precision(2);
rule.number().min(0).max(100).precision(1);
```

`4.56` 在 `precision(1)` 下常见变成 `4.6`。若业务要用银行家舍入等其它规则，在 [transform](../chain) 或业务层处理。账本精度不要靠 `number().precision(2)`，走 [decimal](./decimal)。

## strict(is?: boolean)

打开后，字符串不再转成数字。JSON body 保证已是 number 时可以开；query 保持默认宽松。

```typescript
import { rule } from '@aomex/common';

rule.number().strict();
```

`1.5` 通过；`'1.5'` → 422。
