---
outline: deep
---

# rule.buffer()

簽名位元組、密文、佇列任務裡的原始資料，在 Node.js 裡常常是 `Buffer`。`rule.buffer()` 過關後得到 `Buffer`。預設只接受真正的 `Buffer`。瀏覽器或普通 JSON body 傳不了 Buffer，對外介面幾乎都要配合 `parseFrom()`，先收 hex / base64 字串。

不是 Buffer、也解不出編碼時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。只要通用 `Uint8Array`、不限定 Node Buffer 時，用 [uint8array](./uint8array)。只檢查「像不像 hex」、並不轉成位元組時，用 [hash](./hash) 或 [string](./string)。可選 / 預設值見 [通用鏈式](../chain)。

把這段貼進 `src/schemas/attestation.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.buffer().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Buffer`（內容是 `Hello`）
- 沒開 `parseFrom` 時，同樣的字串 → 422
- `{ signature: '!!!' }` → 422

## parseFrom(...encodings)

嘗試從字串還原成 `Buffer`。可以寫 `'hex'`、`'base64'`，也可以兩種都寫，按你列出的順序嘗試。REST JSON 傳十六進位制簽名、base64 圖片位元組時用它。hex 允許帶 `0x` 字首；十六進位制長度必須是偶數。

```typescript
import { rule } from '@aomex/common';

rule.buffer().parseFrom('base64');
rule.buffer().parseFrom('hex', 'base64');
```

- `parseFrom('hex')` 時 `'48656c6c6f'` 或 `'0x48656c6c6f'` → `Buffer`
- 奇數長度的 hex（例如 `'abc'`）→ 422
- 已經是 `Buffer` 的值，不必經過字串解碼，直接通過

相近：[uint8array](./uint8array)、[file](./file)、[hash](./hash)、[string](./string)。
