---
outline: deep
---

# rule.string()

暱稱、標題、搜尋詞、備註，本質都是一段文本。`rule.string()` 要求這個欄位是字串，過關後型別是 `string`。預設會把空串 `''` 當成「沒傳」：欄位必填時，提交 `''` 會失敗。

schema（欄位表）的寫法見 [schema](../schema)。可選、預設值見 [通用鏈式](../chain)。掛到路由見 [請求實體](/zh-TW/web/body) 或 [查詢字串](/zh-TW/web/query)；校驗失敗時，路由通常回 **422**。

把這段貼進 `src/schemas/profile.schema.ts`（沒有這個檔案就新建）：

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  displayName: rule.string().trim().length({ min: 1, max: 32 }), // [!code highlight]
  bio: rule.string().trim().optional(),
});
```

- `{ displayName: '  Ada  ' }` → `displayName` 為 `'Ada'`（先去掉兩端空格，再量長度）
- `{ displayName: '' }` 或超過 32 個字元 → 422
- `bio` 沒傳或傳 `''` → `undefined`（`optional()` 把空串當成沒傳）

郵箱、連結、UUID 請用專用工廠，見文末。下面只講 string 自己的方法。

## trim(is?: boolean)

去掉兩端空格，再做後面的長度、正則檢查。表單、貼上、輸入法經常帶空格；不 trim 時，`' Ada'` 和 `'Ada'` 看起來一樣，查庫卻對不上。

```typescript
import { rule } from '@aomex/common';

rule.string().trim();
rule.string().trim().length({ min: 1, max: 32 });
```

預設**不**去空格。要保留兩端空格時不必呼叫；已經開過、又要關掉，寫 `trim(false)`。

## length(n | { min?, max? })

限制長度。`length(6)` 表示必須正好 6 個字元；`length({ min: 8, max: 128 })` 表示最短 8、最長 128。長度按 JavaScript 的 `.length` 計算（UTF-16 碼元）。

驗證碼固定位數、密碼最短長度、備註上限，都適合用它。

```typescript
import { rule } from '@aomex/common';

rule.string().length(6);
rule.string().length({ min: 8, max: 128 });
```

和 `trim()` 一起用時，長度按 **trim 之後** 的字串計算。太短或太長 → 422。

## match(pattern: RegExp)

要求字串匹配你給的正則。使用者名稱只允許字母開頭、邀請碼固定格式，可以用它。

```typescript
import { rule } from '@aomex/common';

rule.string().trim().match(/^[a-z][a-z0-9_]{2,31}$/i);
```

- `'ada_01'` → 通過
- `'Ada!'` → 422

「必須是郵箱」請用 [rule.email()](./email)，「必須是連結」請用 [rule.url()](./url)。自己拼正則，OpenAPI 裡的 format 往往不準。

## allowEmptyString()

預設 `''` 會被當成沒傳。開了 `allowEmptyString()` 之後，空串是合法的 string，會原樣留下。

搜尋框清空仍提交 `q=`、備註允許顯式存空串、前端受控元件的 `value=""`，都需要這一步。

```typescript
import { rule } from '@aomex/common';

rule.string().allowEmptyString().default('');
```

- 傳入 `''` → `''`
- 沒開 `allowEmptyString()` 又開了 `optional()` 時，`''` 往往會變成 `undefined`

欄位可以不傳、同時又要把空串當合法值時，記得呼叫 `allowEmptyString()`。

專用形態：[email](./email) · [url](./url) · [uuid](./uuid) · [ulid](./ulid) · [ip](./ip) · [hash](./hash)。
