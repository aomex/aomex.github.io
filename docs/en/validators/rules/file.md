---
outline: deep
---

# rule.file()

Avatars, ID photos, and CSV imports arrive as **multipart** uploads. After `rule.file()` passes you get a formidable file object (temp path, size, type, MD5, and so on), not a `Buffer`.

`rule.file()` is registered by [`@aomex/web`](/en/web/). If you only `import { rule } from '@aomex/common'`, the editor may not show `file()` yet. After a route file has imported `@aomex/web`, you can use it. The full upload flow is on [File upload](/en/web/attach). After mounting on [Request body](/en/web/body): not a file, over the size limit, or a MIME type not on the allow list, usually returns **422**. If the request body itself exceeds the app-level cap, you may get **413** first.

The common chains this rule exposes are mainly `optional()` / `required()` / `transform()` / `docs()`. If the type hint has no `default()` / `nullable()` / `refine()`, trust the editor. Base64 bytes inside JSON use [buffer](./buffer).

So that `rule.file()` is available in types, add an import of `@aomex/web` at the top of `src/schemas/user.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';
import '@aomex/web';

export const createUserBody = schema({
  name: rule.string().trim().length({ min: 1, max: 32 }),
  avatar: rule.file().maxSize('2mb').mimeTypes('image/jpeg', 'image/png'), // [!code highlight]
});
```

The client uses `multipart/form-data`: `name` is an ordinary field, `avatar` is a file. After a pass you typically use `filepath`, `size`, `mimetype`, `hash`, `originalFilename`.

- Upload a JPEG smaller than 2MB → pass
- No file chosen, an ordinary string sent, over 2MB, or the real type is not JPEG / PNG → 422

After the response ends, the temp file is cleaned up. Before you return, move the file or upload it to object storage. Several files on one field: `rule.array(rule.file()).length({ max: 5 })`.

## maxSize(byte: number | string)

Limit the largest size this field may take. A number is bytes. A string can be forms such as `'15kb'` or `'2mb'`. This stops one image from filling the disk. When used together with the app-level `formData` cap, the stricter side wins.

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().maxSize('2mb');
rule.file().maxSize(500_000);
```

Over the cap → 422.

## mimeTypes(...tokens or tokens[])

Limit allowed media types. You can write an extension (`'.png'`, `'png'`) or a MIME type (`'image/jpeg'`, `'image/*'`). When the type can be recognized from file contents, contents win. Use it when avatars only accept images, or imports only accept CSV.

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().mimeTypes('.png', 'image/jpeg');
rule.file().mimeTypes(['image/*']);
rule.file().mimeTypes('.csv', 'text/csv');
```

An unrecognized extension throws at configuration time, so the allow list is not silently emptied.

When the file signature cannot be recognized, the **default is to reject**. Plain text, HTML, CSV, and similar formats have no stable file header; you then also need `fallbackToMimetype()`.

## fallbackToMimetype(enable?: boolean)

When the file signature cannot be recognized, use the client-declared `Content-Type` and check it against `mimeTypes()`. The argument defaults to `true`. If you never call this, an unrecognized signature is rejected.

Turn it on when you really need to accept plain text, CSV, Markdown, CSS, JSON, HTML, and some SVG. Public avatars generally should not turn it on: the client can claim any type.

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file()
  .mimeTypes('.html', 'text/plain', 'text/csv')
  .fallbackToMimetype(); // [!code highlight]
```

- After turning it on, CSV and other files whose signature cannot be recognized are judged by the type the client declared
- When it is off, those files may still 422 even if the extension is `.csv`

Content that starts with `<?xml` may be recognized as `application/xml`. If you limited the type to `image/svg+xml`, a mismatch fails.
