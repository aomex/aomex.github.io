---
outline: deep
---

# rule.enum()

排序方向、訂單狀態、成員角色，取值只有幾種。`rule.enum()` 把欄位限制在有限集合裡。過關後型別收成聯合字面量（例如 `'asc' | 'desc'`），OpenAPI 裡會寫成 `enum`。

不在集合裡的值，掛到 [查詢字串](/zh-TW/web/query) 後通常 **422**。只能等於某一個值時，用 [literal](./literal)。可選 / 預設值見 [通用鏈式](../chain)。

列表排序寫在 `src/schemas/list-query.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  sort: rule.enum(['asc', 'desc']).default('desc'),
});
```

- `?sort=asc` → `'asc'`
- 省略 `sort` → `'desc'`
- `?sort=hot` → 422

## 直接傳入 TypeScript enum

業務裡已經有 `enum` 時，不必再手抄一份陣列。可以寫在 `src/schemas/color.schema.ts`：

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

- `{ color: 'red' }` → 通過，型別是 `Color`，可以和 `Color.Red` 比較
- `{ color: 'green' }` → 422

數字 enum 同理：

```typescript
import { rule } from '@aomex/common';

enum Status { // [!code focus:6]
  Off = 0,
  On = 1,
}

rule.enum(Status);
```

沒有 `enum` 關鍵字、只有常量物件時，加上 `as const`：

```typescript
import { rule } from '@aomex/common';

const Role = { Admin: 'admin', User: 'user' } as const;

rule.enum(Role);
```

這時型別是 `'admin' | 'user'`。物件的值只能是 string 或 number；布林列舉寫成 `rule.enum([true, false])`。

## pick(...values 或 values[])

只**保留**列出的取值，得到新的列舉規則。`optional` / `nullable` / `default` 會跟著留下來。管理端能看到全部狀態、使用者釋出介面只允許 `draft` 和 `published` 時用它。

```typescript
import { rule } from '@aomex/common';

const status = rule.enum(['draft', 'published', 'archived']);
status.pick('draft', 'published');
status.pick(['draft', 'published']);
```

傳入 TS enum 時，用成員本身：`rule.enum(Color).pick(Color.Red, Color.Blue)`。

`pick` 之後若集合變空，配置階段會拋錯。若原來有 `default('archived')`，`pick` 掉 `archived` 後預設值不在集合裡，同樣會在配置階段拋錯。

## omit(...values 或 values[])

**去掉**列出的取值，得到新的列舉規則。建立時不能選 `archived`、篩選下拉去掉內部狀態時用它。

```typescript
import { rule } from '@aomex/common';

rule.enum(['draft', 'published', 'archived']).omit('archived');
```

去掉之後，`'archived'` 會 422。同樣要保證 `default` 仍落在新集合裡。

## strict(is?: boolean)

預設情況下，query 裡的 `'1'` 可以收成數字列舉 `1`，`'true'` 可以收成布林 `true`。開啟 strict 後，不再做這種轉換。JSON body 裡數字列舉已經是 number 時可以開；query 字串通常保持預設。

```typescript
import { rule } from '@aomex/common';

rule.enum([0, 1, 2]).strict();
```

- `1` → 通過
- `'1'` → 422
