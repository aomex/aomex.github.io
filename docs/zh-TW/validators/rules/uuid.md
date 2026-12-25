---
outline: deep
---

# rule.uuid()

路徑裡的資源 id、`parentId`、事件 `correlationId`，很多專案用帶連字元的 UUID 字串。`rule.uuid()` 檢查這串字元是不是 UUID 形態。大小寫一般都能過。過關後型別是 `string`。

不傳版本時，接受常見的 v1～v8。指定版本後，其它版本會失敗。格式不對時，掛到 [路徑引數](/zh-TW/web/params) 後通常 **422**。先確認「長得像 UUID」；查無此人再用 404。

schema 見 [schema](../schema)。可選 / 預設值見 [通用鏈式](../chain)。自增數字 id 用 [int](./int)；ULID 用 [ulid](./ulid)。

使用者詳情的 params 寫在 `src/schemas/user-params.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const userParams = schema({
  id: rule.uuid('v4'),
});
```

- `/users/550e8400-e29b-41d4-a716-446655440000`（v4）→ 通過
- `/users/123` 或你限定了 v4 卻傳來 v1 → 422

## 工廠引數：版本

版本只在工廠裡選，沒有 `.v4()` 這種鏈式方法。

| 寫法 | 什麼時候用 |
| --- | --- |
| `rule.uuid()` | 不關心版本，只要是 UUID |
| `rule.uuid('v4')` | 你們發的 id 都是 v4 |
| `rule.uuid(['v4', 'v7'])` | 允許幾種版本 |

```typescript
import { rule } from '@aomex/common';

rule.uuid();
rule.uuid('v4');
rule.uuid(['v4', 'v7']);
```

## match(pattern: RegExp)

UUID 已經合法之後，再疊一層正則。多數專案把業務字首放在單獨欄位裡，這一步很少用到。

```typescript
import { rule } from '@aomex/common';

rule.uuid('v4').match(/^550e8400-/);
```

能過 UUID、但對不上正則 → 422。
