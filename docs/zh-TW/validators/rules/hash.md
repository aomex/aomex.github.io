---
outline: deep
---

# rule.hash()

上傳回調裡的 `contentMd5`、物件儲存 etag、檔案 sha256 指紋，長得像一段十六進位制摘要。`rule.hash(演算法)` **不會**替你計算雜湊，只看這串字元：長度是否符合該演算法，並且只允許 `0-9`、`a-f`（大小寫均可）。過關後型別是 `string`。

長度不對、帶 `0x`、或含 `g` 這類非十六進位制字元時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。本規則沒有專屬鏈式方法；演算法只在工廠引數裡選。可選 / 預設值見 [通用鏈式](../chain)。

「任意 hex、不限演算法長度」用 [string](./string) 加 `match`；要轉成位元組用 [buffer](./buffer) 或 [uint8array](./uint8array)。客戶端傳來的是 Base64 時，本規則不會自動解碼。

把這段貼進 `src/schemas/callback.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const callbackBody = schema({
  contentMd5: rule.hash('md5'),
});
```

- `'d41d8cd98f00b204e9800998ecf8427e'`（32 位 hex）→ 通過
- 少一位、多一位、或含 `g` → 422

## 工廠引數：演算法

演算法寫在 `rule.hash(...)` 的括號裡。寫錯名字時以型別提示為準。

| 演算法 | 十六進位制長度 | 常見場景 |
| --- | --- | --- |
| `md5` / `md4` | 32 | 舊系統校驗和 |
| `sha1` | 40 | Git、舊 etag |
| `sha256` | 64 | 檔案指紋、物件儲存 |
| `sha384` | 96 | 更長的 SHA-2 |
| `sha512` | 128 | 更長的 SHA-2 |
| `ripemd128` / `tiger128` | 32 | 少見演算法對接 |
| `ripemd160` / `tiger160` | 40 | 少見演算法對接 |
| `tiger192` | 48 | 少見演算法對接 |
| `crc32` / `crc32b` | 8 | 短校驗 |

物件儲存 etag 常用 sha256：

```typescript
import { rule, schema } from '@aomex/common';

export const objectBody = schema({
  etag: rule.hash('sha256'),
});
```

64 位 hex 通過；改成 md5 那種 32 位長度會 422。
