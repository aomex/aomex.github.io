---
outline: deep
---

# File upload

A file picker in the browser, and many apps that pick images, submit `multipart/form-data`: the same form has ordinary text fields and files. That is a file upload.

In aomex, you mark file fields as [`rule.file()`](/en/validators/rules/file) in the route’s `body()`. After validation passes, take the temporary file path and digest from `ctx.body`, and move the file **before this request ends** (upload to object storage, or copy to a local directory). A multipart request that did not mount `body()` will not collect files by your fields.

You should already know `body()` from [Request body](/en/web/body). `rule.file()` is provided by `@aomex/web`: importing `body` and `Router` in the route file is enough for types to include `file()`. Site-wide upload limits live in `formData` on [Web app entry · body](/en/web/#body). By default a single file can be up to 50mb, and one request can send at most 10 files. Dedicated methods: [rule.file()](/en/validators/rules/file). You do not install multer. Do not change a file API to accept Base64 inside JSON, unless the client can only send it that way.

## Submit name and avatar

Create `src/routers/avatar.router.ts`:

```typescript
// src/routers/avatar.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/avatar', { // [!code focus:16]
  mount: [
    body({
      name: rule.string(),
      avatar: rule.file(),
    }),
  ],
  action: async (ctx) => {
    const { name, avatar } = ctx.body;
    ctx.send(201, {
      name,
      size: avatar.size,
      hash: avatar.hash,
    });
  },
});
```

The client must use multipart: `name` is an ordinary field, `avatar` is a file. Do not set `Content-Type` to `application/json` yourself.

After start, prepare any small image, for example `./logo.png` in the current directory:

```bash
curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada' \
  -F 'avatar=@./logo.png'
```

On success the status is **201**, and the JSON has `name`, `size`, `hash`. Omitting `avatar` is **422**.

After validation, these fields on the file object are common:

| Field | Meaning |
| --- | --- |
| `filepath` | Temporary path on the server. Read here when you process the file |
| `size` | Byte count |
| `mimetype` | Detected type |
| `hash` | File digest |
| `hashAlgorithm` | Digest algorithm, currently `'md5'` |
| `originalFilename` | Original file name from the client |

Business code most often uses `filepath` and `hash`. In production, the action should upload the file to object storage or copy it away, then return.

::: warning
If you have not moved or uploaded the file before returning the response, the temporary path is not guaranteed to still be readable a moment later. Temporary files are deleted after the request ends.
:::

When several files are submitted under the same field name, write `rule.array(rule.file())`. Then that field on `ctx.body` is an array of file objects. See below.

## Limit size and image type

`rule.file().maxSize()` / `.mimeTypes()` reject files that are too large or the wrong type during validation. You do not need to read the disk again in the action. When they exist together with app-level `formData`, the **stricter** one wins. If you only changed the route and see 413, check both layers.

Only accept files no larger than 2mb:

```typescript
body({
  avatar: rule.file().maxSize('2mb'),
});
```

Only accept png, or all images:

```typescript
body({
  avatar: rule.file().mimeTypes('.png', 'image/*'),
});
```

`maxSize` can be a byte count, or a string such as `'2mb'` or `'15KB'`. `mimeTypes` can be an extension (`'.png'`) or a MIME (`'image/jpeg'`, `'image/*'`). When the file content type can be detected, the content wins, not only the type the client reported.

Plain text, CSV, HTML, SVG, and similar often have no stable file header. By default, an unrecognized type is rejected. Those files need another call to `fallbackToMimetype()`, which then compares against the Content-Type the client declared:

```typescript
rule.file().mimeTypes('image/svg+xml').fallbackToMimetype(),
```

::: warning
Do not turn on `fallbackToMimetype()` lightly for public avatars. After it is on, you rely more on the type the client reported. It fits internal networks and other cases where you control who uploads.
:::

If `mimeTypes` contains a value that cannot be recognized, it errors at config time, so you do not think types are limited while everything is actually allowed through.

Field-level `maxSize` only tightens this one field. For example, if the field allows 2mb and the app is still 50mb, anything over 2mb fails during validation (field-rule failure is **422**). When the app-level per-file limit is exceeded, you get **413**.

## Several attachments on the same field

When HTML has several file fields with the same name, or the user picks several files at once, collect them with `rule.array(rule.file())`. Use `.length({ max: n })` to cap how many this field accepts at once, so too many large files are not stuffed in.

Create `src/routers/ticket.router.ts`:

```typescript
// src/routers/ticket.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/tickets', {
  mount: [
    body({
      title: rule.string(),
      attachments: rule.array(rule.file().maxSize('10mb')).length({ max: 5 }), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    ctx.send({
      title: ctx.body.title,
      count: ctx.body.attachments.length,
    });
  },
});
```

```bash
curl -X POST http://localhost:3000/tickets \
  -F 'title=hello' \
  -F 'attachments=@./a.png' \
  -F 'attachments=@./b.png'

curl -i -X POST http://localhost:3000/tickets \
  -F 'title=hello'
```

The first should show `"count": 2`. The second omits `attachments`, so **422**. Prepare `a.png` and `b.png` in the current directory first. All files in the same request are also limited by app-level `formData.maxFiles`, and that cap is taken together with the route’s count, using the stricter one.

## Change site-wide formData limits first

File limits have two layers:

| Layer | Where you change it | What it controls |
| --- | --- | --- |
| `WebApp.body.formData` | `src/web.ts` | Site-wide defaults: per-file size, file count, total field count |
| `body()` + `rule.file()` | Route | Which fields this API accepts, and this field’s type and size |

Sites with large files raise the site-wide limits first, then tighten on the specific field.

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  body: {
    formData: { // [!code focus:5]
      maxFileSize: '20mb',
      maxFiles: 10,
      maxFields: 100,
    },
  },
  mount: [routers('./src/routers')],
});
```

| Nested property | Default | When over the limit |
| --- | --- | --- |
| `maxFileSize` | `50mb` | **413** |
| `maxFiles` | `10` | **413** |
| `maxFields` | `100` (text fields and file fields combined) | **413** |

Uploaded files land in a temporary directory on disk first, instead of being read entirely into memory, so you can stream them to object storage afterwards. The JSON body limit is a different option, `payload.maxSize`, not the same cap as uploads. See [Request body](/en/web/body).

Do not put `rule.file()` inside a nested object, for example `{ profile: { avatar: rule.file() } }`. Multipart field names are flat. Nested names do not match, and the file is not collected. Have the client use flat field names, and write the schema flat too.

Submitting a file as JSON, or using `-d` with curl instead of `-F`, does not match `rule.file()` and returns 422. If you only changed `maxSize('20mb')` on the route and the app-level limit is still stricter, the stricter one wins. If the action only returns `filepath` to the client and does not move the file: after the response ends the file is gone, and the client cannot reach the temporary path on your machine.

How JSON and form fields are validated: [Request body](/en/web/body).
