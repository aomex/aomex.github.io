---
outline: deep
---

# rule.array()

標籤列表、一批 ID、訂單行，都是**同質陣列**：每一項用同一條規則。`rule.array(元素規則)` 過關後得到陣列，元素型別跟元素規則走。寫物件形狀時，等價於 `rule.array(rule.object({ ... }))`。

不傳元素規則的 `rule.array()` 得到 `unknown[]`，一般只在你稍後自己收窄時使用。每一位含義不同、長度也固定的陣列，用 [tuple](./tuple)。可選 / 預設值見 [通用鏈式](../chain)。元素不合法、長度不對、或要求唯一卻出現重複時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。

把這段貼進 `src/schemas/batch.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const batchBody = schema({
  ids: rule.array(rule.int()).length({ min: 1, max: 100 }), // [!code highlight]
  tags: rule.array(rule.string()).length({ min: 1, max: 20 }),
});
```

- `{ ids: [1, 2], tags: ['a'] }` → `ids` 是 `number[]`，`tags` 是 `string[]`
- `{ ids: [] }`、超過 100 個、或某個 id 不是整數 → 422

query 裡「一個值和多個值形態不一樣」，見下面的 `forceToArray`。

## length(n | { min?, max? })

限制陣列長度。`length(2)` 表示必須正好 2 項；`length({ min: 1, max: 20 })` 限制最少 / 最多。至少一個標籤、一次最多提交 100 條時用它。兩位含義相同（兩個數字座標）也可以 `length(2)`；含義不同用 [tuple](./tuple)。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).length({ min: 1, max: 20 });
rule.array(rule.number()).length(2);
```

長度不在範圍內 → 422。

## unique()

按**整項**去重。比較方式和 `Set` / `Map` 的鍵相同：`NaN` 與 `NaN` 算相同，`+0` 與 `-0` 算相同。物件按引用判斷：兩個內容一樣、但是不同物件，不算重複。字串標籤、數字 id 不能重複時用它。OpenAPI 會帶上 `uniqueItems: true`。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique();
```

`['a', 'a']` → 422。`['a', 'b']` 通過。

## unique(key)

當元素是物件時，按物件上的某個**固定鍵**去重。不支援 `'a.b'` 這種路徑。這種寫法**不會**寫入 OpenAPI 的 `uniqueItems`。訂單行按 `sku` 去重、成員按 `userId` 去重時用它。

```typescript
import { rule } from '@aomex/common';

rule.array({ sku: rule.string(), qty: rule.int() }).unique('sku');
```

兩行 `sku` 相同 → 422。

## unique(fn)

先對每一項抽出一個指紋，再按指紋去重。指紋比較同樣是 `Set` 語義。也不會寫入 OpenAPI 的 `uniqueItems`。標籤大小寫不敏感、按歸一化後的欄位去重時用它。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique((s) => {
  return s.toLowerCase();
});
```

`['Ada', 'ada']` → 422。

## forceToArray('separator', separator?)

把**字串**按分隔符拆成陣列。預設分隔符是逗號（兩側空白可有可無）。query 寫成 `?tags=a,b,c` 或 `?ids=1,2,3`，進來是一整段字串時用它。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('separator');
rule.array(rule.int()).forceToArray('separator', '|');
```

`'a,b,c'` → `['a', 'b', 'c']`。已經是陣列時仍按陣列校驗。

## forceToArray('block')

把非陣列輸入當成**只有一項**的陣列。單選 `?tag=news` 進來是字串 `'news'`，多選 `?tag=news&tag=dev` 才是陣列。不處理的話，單值和多值形態不一致，容易 422。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('block');
```

`'news'` → `['news']`。已經是 `['news']` 時保持陣列。JSON body 裡已經是陣列時，一般不需要 `forceToArray`。
