---
outline: deep
---

# rule.object()

body 裡的 `profile`、巢狀配置、把已有 [schema](../schema) 嵌進更大的形狀，都是具名 JSON 物件。`rule.object({ 欄位表 })` 按你宣告的鍵校驗。過關後得到物件。

預設是白名單：你沒宣告的欄位會被丟掉，請求仍然算成功。客戶端多傳的欄位預設會靜默消失。業務必須看到多出來的鍵時，用下面的 `additional()`。欄位形狀不對時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。

鍵名不固定、值型別統一時，優先 [record](./record)。可選 / 預設值見 [通用鏈式](../chain)。

巢狀也可以寫成裸物件 `{ bio: rule.string().optional() }`，效果和再包一層 `rule.object(...)` 相同。也可以傳入已有 schema：`rule.object(userSchema)`。

把這段貼進 `src/schemas/user.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const userBody = schema({
  id: rule.int(),
  profile: rule.object({ // [!code highlight]
    bio: rule.string().optional(),
  }),
});
```

- `{ id: 1, profile: { bio: 'hi' } }` → 通過，`profile` 的型別是 `{ bio?: string }`
- `{ id: 1, profile: { bio: 'hi', extra: true } }` → 仍通過，但 `extra` 會被丟掉
- `{ id: 1, profile: 'hi' }` → 422（非嚴格模式下，合法 JSON 物件字串會先被 parse，見 `parseFromString`）

不傳欄位表的 `rule.object()` 只要求「是個物件」，鍵原樣留下，型別很寬。日常巢狀請寫出欄位表。

## additional()

保留物件裡**所有**未在欄位表宣告的鍵，值原樣留下。Webhook 原樣透傳、代理場景多出來的鍵也要入庫時用它。能白名單就仍儘量白名單。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional();
```

`{ id: 1, traceId: 'x' }` 兩個鍵都在。過關後型別會變寬，多出來的鍵是 `unknown`。

## additional({ key?, value? })

按規則保留額外部索引鍵。可以只限制鍵名、只限制值型別，或兩者同時滿足才留下。只保留 `meta_` / `ext_` 字首、額外值必須是 string 時用它。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional({ key: /^(meta|ext)_/ });
rule.object().additional({ value: rule.string() });
rule.object({ id: rule.int() }).additional({ value: rule.number() });
```

- `additional({ key: /^(meta|ext)_/ })`：`meta_source` 留下，`foo` 丟掉
- 額外部索引鍵的值過不了 `value` 規則時，這個鍵不會出現在結果裡（不會因此讓整次校驗失敗）
- 沒有固定欄位、每個值都同一規則時，用 [rule.record()](./record) 更直接

## parseFromString(is?: boolean)

嘗試用 `JSON.parse` 把字串轉成物件。非嚴格模式下，這一步**預設是開著的**。表單或 query 把 JSON 塞進單個字串（例如 `filter={"status":"on"}`）時用它。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).parseFromString();
```

`'{"id":1}'` → `{ id: 1 }`。JSON 壞了或 parse 出來不是物件 → 422。傳 `parseFromString(false)` 可以關掉。

## strict(is?: boolean)

開啟後，**不會**自動從字串 parse 出物件，除非你再呼叫 `parseFromString(true)`。JSON body 已經是物件、你不希望一段普通字串被誤當成 JSON 時用它。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

真正的 `{ id: 1 }` 通過；字串 `'{"id":1}'` → 422。
