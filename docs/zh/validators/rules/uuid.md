---
outline: deep
---

# rule.uuid()

路径里的资源 id、`parentId`、事件 `correlationId`，很多项目用带连字符的 UUID 字符串。`rule.uuid()` 检查这串字符是不是 UUID 形态。大小写一般都能过。过关后类型是 `string`。

不传版本时，接受常见的 v1～v8。指定版本后，其它版本会失败。格式不对时，挂到 [路径参数](/zh/web/params) 后通常 **422**。先确认「长得像 UUID」；查无此人再用 404。

schema 见 [schema](../schema)。可选 / 默认值见 [通用链式](../chain)。自增数字 id 用 [int](./int)；ULID 用 [ulid](./ulid)。

用户详情的 params 写在 `src/schemas/user-params.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const userParams = schema({
  id: rule.uuid('v4'),
});
```

- `/users/550e8400-e29b-41d4-a716-446655440000`（v4）→ 通过
- `/users/123` 或你限定了 v4 却传来 v1 → 422

## 工厂参数：版本

版本只在工厂里选，没有 `.v4()` 这种链式方法。

| 写法 | 什么时候用 |
| --- | --- |
| `rule.uuid()` | 不关心版本，只要是 UUID |
| `rule.uuid('v4')` | 你们发的 id 都是 v4 |
| `rule.uuid(['v4', 'v7'])` | 允许几种版本 |

```typescript
import { rule } from '@aomex/common';

rule.uuid();
rule.uuid('v4');
rule.uuid(['v4', 'v7']);
```

## match(pattern: RegExp)

UUID 已经合法之后，再叠一层正则。多数项目把业务前缀放在单独字段里，这一步很少用到。

```typescript
import { rule } from '@aomex/common';

rule.uuid('v4').match(/^550e8400-/);
```

能过 UUID、但对不上正则 → 422。
