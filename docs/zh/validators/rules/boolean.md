---
outline: deep
---

# rule.boolean()

是否发布、是否精选、JSON 里的 `isAdmin`，都是开关。`rule.boolean()` 把入参收成 `true` 或 `false`。

默认认这些值为真：`1`、`'1'`、`true`、`'true'`。默认认这些值为假：`0`、`'0'`、`false`、`'false'`。其它值挂到 [查询字符串](/zh/web/query) 后通常 **422**。本规则没有 `strict()`，松紧完全靠真值 / 假值列表。可选 / 默认值见 [通用链式](../chain)。

三档状态（未选 / 是 / 否）不要硬塞 boolean：用 [optional](../chain) 表示「没选」，或改用 [enum](./enum)。

列表筛选写在 `src/schemas/list-query.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  published: rule.boolean().default(false),
});
```

- `GET /posts?published=1` → 通过，得到 `true`
- 省略 `published` → `false`
- `?published=yes`（默认列表里没有）→ 422

## setTruthyValues(values)

**覆盖**默认真值列表（不是追加）。之后只有列表里的值会变成 `true`。老系统或 HTML 表单提交 `yes` / `on` / `Y` 时再改。

```typescript
import { rule } from '@aomex/common';

rule.boolean().setTruthyValues(['yes', 'on', 'Y', 1, true]);
```

覆盖后，默认的 `'true'` 可能不再被认成 true。若你还要认 `false` 一侧，请同时改 `setFalsyValues`。

## setFalsyValues(values)

**覆盖**默认假值列表。和真值列表成对使用，对方用 `no` / `off` 表示关。

```typescript
import { rule } from '@aomex/common';

rule
  .boolean()
  .setTruthyValues(['yes', 'on', 1, true])
  .setFalsyValues(['no', 'off', 0, false]); // [!code highlight]
```

- `'on'` → `true`
- `'off'` → `false`
- `'maybe'` → 422

只改真值、忘了改假值时，会出现「开得了、关不掉」。
