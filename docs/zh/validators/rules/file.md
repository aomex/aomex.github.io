---
outline: deep
---

# rule.file()

头像、证件照、CSV 导入，客户端用 **multipart** 上传。`rule.file()` 过关后得到 formidable 的文件对象（含临时路径、体积、类型、MD5 等），不是 `Buffer`。

`rule.file()` 由 [`@aomex/web`](/zh/web/) 注册。只 `import { rule } from '@aomex/common'` 时，编辑器里可能还看不到 `file()`。路由文件里 `import` 过 `@aomex/web` 之后即可使用。完整上传流程见 [文件上传](/zh/web/attach)。挂到 [请求实体](/zh/web/body) 后：不是文件、超过体积、或 MIME 不在允许列表时，通常 **422**。请求体本身超过应用级上限时，可能先回 **413**。

本规则公开的通用链主要是 `optional()` / `required()` / `transform()` / `docs()`。类型提示里没有 `default()` / `nullable()` / `refine()` 时，以编辑器为准。JSON 里的 base64 字节用 [buffer](./buffer)。

为了让 `rule.file()` 在类型上可用，`src/schemas/user.schema.ts` 顶部加上对 `@aomex/web` 的引入：

```typescript
import { rule, schema } from '@aomex/common';
import '@aomex/web';

export const createUserBody = schema({
  name: rule.string().trim().length({ min: 1, max: 32 }),
  avatar: rule.file().maxSize('2mb').mimeTypes('image/jpeg', 'image/png'), // [!code highlight]
});
```

客户端用 `multipart/form-data`：`name` 是普通字段，`avatar` 是文件。过关后常用 `filepath`、`size`、`mimetype`、`hash`、`originalFilename`。

- 上传一张小于 2MB 的 JPEG → 通过
- 没选文件、传了一段普通字符串、超过 2MB、或实际类型不是 JPEG / PNG → 422

响应结束后，临时文件会被清掉。在返回之前，把文件搬走或上传到对象存储。多文件同一字段：`rule.array(rule.file()).length({ max: 5 })`。

## maxSize(byte: number | string)

限制该字段允许的最大体积。数字按字节；字符串可以写 `'15kb'`、`'2mb'` 这类写法。防止一张图把磁盘打满。和应用级 `formData` 上限一起用时，更严的一侧生效。

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().maxSize('2mb');
rule.file().maxSize(500_000);
```

超过上限 → 422。

## mimeTypes(...tokens 或 tokens[])

限制允许的媒体类型。可以写扩展名（`'.png'`、`'png'`）或 MIME（`'image/jpeg'`、`'image/*'`）。能从文件内容认出类型时，以文件内容为准。头像只收图片、导入只收 CSV 时用它。

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().mimeTypes('.png', 'image/jpeg');
rule.file().mimeTypes(['image/*']);
rule.file().mimeTypes('.csv', 'text/csv');
```

无法识别的扩展名会在配置阶段抛错，避免允许列表被悄悄清空。

认不出文件签名时，**默认拒绝**。纯文本、HTML、CSV 等没有稳定文件头，需要再调用 `fallbackToMimetype()`。

## fallbackToMimetype(enable?: boolean)

认不出文件签名时，改用客户端声明的 `Content-Type`，再去对照 `mimeTypes()`。参数默认 `true`。不调用时，认不出签名就拒绝。

你确实要收纯文本、CSV、Markdown、CSS、JSON、HTML，以及部分 SVG 时再开。公网头像一般不要开：客户端可以随便报类型。

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file()
  .mimeTypes('.html', 'text/plain', 'text/csv')
  .fallbackToMimetype(); // [!code highlight]
```

- 开了之后，CSV 等认不出签名的文件，会按客户端声明的类型判断
- 没开时，这类文件即使扩展名是 `.csv`，也可能 422

带 `<?xml` 开头的内容可能被认成 `application/xml`。若你限制的是 `image/svg+xml`，对不上就会失败。
