---
outline: deep
---

# rule.uint8array()

校驗 **Uint8Array** 位元組：瀏覽器 / 通用執行時裡的原始位元組、簽名、密文。Buffer 是 Uint8Array 的子類，也會被接受。

通用鏈見 [通用鏈式](../chain)，下文只寫**本規則專屬**方法。

```typescript
import { rule, schema } from '@aomex/common';

export const attestationSchema = schema({
  signature: rule.uint8array().parseFrom('base64').required(), // [!code highlight]
});
// 'SGVsbG8=' → Uint8Array
```

- 預設只收真 Uint8Array（含 Buffer）；未開 parseFrom 時 JSON 字串不會自動轉。
- parseFrom('hex', 'base64') 後欄位推斷仍為 Uint8Array。
- 只要 Node.js Buffer、不要普通 Uint8Array 時，用 [rule.buffer()](./buffer)。
- 瀏覽器 JSON body 不能直接傳二進位制——對外幾乎都走字串 + parseFrom。

### parseFrom(...encodings: 'hex' | 'base64')

**什麼時候用：** REST JSON 傳 hex 簽名、base64 圖片位元組；可列多種按實現嘗試。

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64').required();
rule.uint8array().parseFrom('hex', 'base64');
```

只驗「像 hex 的字串」不轉位元組時用 [string](./string) + match 或定長 [hash](./hash)。

通用鏈見 [通用鏈式](../chain)；[buffer](./buffer)、[file](./file)、[hash](./hash)、[string](./string)。
