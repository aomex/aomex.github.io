---
outline: deep
---

# rule.uint8array()

通用執行時裡的原始位元組、簽名、密文，更常見的型別是 `Uint8Array`，不綁死 Node 的 `Buffer`。`rule.uint8array()` 過關後得到 `Uint8Array`。`Buffer` 是 `Uint8Array` 的子類，也會被接受。

預設只接受真正的 `Uint8Array`（含 Buffer）。JSON body 傳不了二進位制，對外介面幾乎都要配合 `parseFrom()`，先收 hex / base64 字串。解不出編碼時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。

只要 Node.js 的 `Buffer`、不要普通 `Uint8Array` 時，用 [buffer](./buffer)。只檢查 hex 形態、不轉位元組時，用 [hash](./hash) 或 [string](./string)。可選 / 預設值見 [通用鏈式](../chain)。

把這段貼進 `src/schemas/attestation.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.uint8array().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Uint8Array`
- 沒開 `parseFrom` 時，同樣的字串 → 422

## parseFrom(...encodings)

嘗試從字串還原成 `Uint8Array`。可以寫 `'hex'`、`'base64'`，也可以兩種都寫。REST JSON 傳十六進位制簽名、base64 圖片位元組時用它。hex 允許 `0x` 字首，長度必須是偶數。

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64');
rule.uint8array().parseFrom('hex', 'base64');
```

- `'48656c6c6f'` 在 `parseFrom('hex')` 下 → `Uint8Array`
- 奇數長度 hex → 422
- 已經是 `Uint8Array` 或 `Buffer` 的值直接通過

相近：[buffer](./buffer)、[file](./file)、[hash](./hash)、[string](./string)。
