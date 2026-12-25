---
outline: deep
---

# rule.boolean()

是否釋出、是否精選、JSON 裡的 `isAdmin`，都是開關。`rule.boolean()` 把入參收成 `true` 或 `false`。

預設認這些值為真：`1`、`'1'`、`true`、`'true'`。預設認這些值為假：`0`、`'0'`、`false`、`'false'`。其它值掛到 [查詢字串](/zh-TW/web/query) 後通常 **422**。本規則沒有 `strict()`，鬆緊完全靠真值 / 假值列表。可選 / 預設值見 [通用鏈式](../chain)。

三檔狀態（未選 / 是 / 否）不要硬塞 boolean：用 [optional](../chain) 表示「沒選」，或改用 [enum](./enum)。

列表篩選寫在 `src/schemas/list-query.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  published: rule.boolean().default(false),
});
```

- `GET /posts?published=1` → 通過，得到 `true`
- 省略 `published` → `false`
- `?published=yes`（預設列表裡沒有）→ 422

## setTruthyValues(values)

**覆蓋**預設真值列表（不是追加）。之後只有列表裡的值會變成 `true`。老系統或 HTML 表單提交 `yes` / `on` / `Y` 時再改。

```typescript
import { rule } from '@aomex/common';

rule.boolean().setTruthyValues(['yes', 'on', 'Y', 1, true]);
```

覆蓋後，預設的 `'true'` 可能不再被認成 true。若你還要認 `false` 一側，請同時改 `setFalsyValues`。

## setFalsyValues(values)

**覆蓋**預設假值列表。和真值列表成對使用，對方用 `no` / `off` 表示關。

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

只改真值、忘了改假值時，會出現「開得了、關不掉」。
