---
outline: deep
---

# rule.file()

頭像、證件照、CSV 匯入，客戶端用 **multipart** 上傳。`rule.file()` 過關後得到 formidable 的檔案物件（含臨時路徑、體積、型別、MD5 等），不是 `Buffer`。

`rule.file()` 由 [`@aomex/web`](/zh-TW/web/) 註冊。只 `import { rule } from '@aomex/common'` 時，編輯器裡可能還看不到 `file()`。路由檔案裡 `import` 過 `@aomex/web` 之後即可使用。完整上傳流程見 [檔案上傳](/zh-TW/web/attach)。掛到 [請求實體](/zh-TW/web/body) 後：不是檔案、超過體積、或 MIME 不在允許列表時，通常 **422**。請求體本身超過應用級上限時，可能先回 **413**。

本規則公開的通用鏈主要是 `optional()` / `required()` / `transform()` / `docs()`。型別提示裡沒有 `default()` / `nullable()` / `refine()` 時，以編輯器為準。JSON 裡的 base64 位元組用 [buffer](./buffer)。

為了讓 `rule.file()` 在型別上可用，`src/schemas/user.schema.ts` 頂部加上對 `@aomex/web` 的引入：

```typescript
import { rule, schema } from '@aomex/common';
import '@aomex/web';

export const createUserBody = schema({
  name: rule.string().trim().length({ min: 1, max: 32 }),
  avatar: rule.file().maxSize('2mb').mimeTypes('image/jpeg', 'image/png'), // [!code highlight]
});
```

客戶端用 `multipart/form-data`：`name` 是普通欄位，`avatar` 是檔案。過關後常用 `filepath`、`size`、`mimetype`、`hash`、`originalFilename`。

- 上傳一張小於 2MB 的 JPEG → 通過
- 沒選檔案、傳了一段普通字串、超過 2MB、或實際型別不是 JPEG / PNG → 422

響應結束後，臨時檔案會被清掉。在返回之前，把檔案搬走或上傳到物件儲存。多檔案同一欄位：`rule.array(rule.file()).length({ max: 5 })`。

## maxSize(byte: number | string)

限制該欄位允許的最大體積。數字按位元組；字串可以寫 `'15kb'`、`'2mb'` 這類寫法。防止一張圖把磁碟打滿。和應用級 `formData` 上限一起用時，更嚴的一側生效。

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().maxSize('2mb');
rule.file().maxSize(500_000);
```

超過上限 → 422。

## mimeTypes(...tokens 或 tokens[])

限制允許的媒體型別。可以寫副檔名（`'.png'`、`'png'`）或 MIME（`'image/jpeg'`、`'image/*'`）。能從檔案內容認出型別時，以檔案內容為準。頭像只收圖片、匯入只收 CSV 時用它。

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().mimeTypes('.png', 'image/jpeg');
rule.file().mimeTypes(['image/*']);
rule.file().mimeTypes('.csv', 'text/csv');
```

無法識別的副檔名會在配置階段拋錯，避免允許列表被悄悄清空。

認不出檔案簽名時，**預設拒絕**。純文本、HTML、CSV 等沒有穩定檔案頭，需要再呼叫 `fallbackToMimetype()`。

## fallbackToMimetype(enable?: boolean)

認不出檔案簽名時，改用客戶端宣告的 `Content-Type`，再去對照 `mimeTypes()`。引數預設 `true`。不呼叫時，認不出簽名就拒絕。

你確實要收純文本、CSV、Markdown、CSS、JSON、HTML，以及部分 SVG 時再開。公網頭像一般不要開：客戶端可以隨便報型別。

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file()
  .mimeTypes('.html', 'text/plain', 'text/csv')
  .fallbackToMimetype(); // [!code highlight]
```

- 開了之後，CSV 等認不出簽名的檔案，會按客戶端宣告的型別判斷
- 沒開時，這類檔案即使副檔名是 `.csv`，也可能 422

帶 `<?xml` 開頭的內容可能被認成 `application/xml`。若你限制的是 `image/svg+xml`，對不上就會失敗。
