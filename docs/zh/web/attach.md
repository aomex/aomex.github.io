---
outline: deep
---

# 文件上传

浏览器里选文件的控件、以及很多 App 选图，提交的是 `multipart/form-data`：同一份表单里既有普通文本字段，也有文件。这就是文件上传。

在 aomex 里，你在路由的 `body()` 中把文件字段标成 [`rule.file()`](/zh/validators/rules/file)。校验通过后，从 `ctx.body` 取出临时文件的路径和摘要，在**这一次请求结束前**搬走（上传到对象存储，或复制到本地目录都可以）。没挂 `body()` 的 multipart 请求，不会按你的字段去收文件。

先会写 [请求实体](/zh/web/body) 的 `body()`。`rule.file()` 由 `@aomex/web` 提供：路由文件里导入 `body`、`Router` 即可让类型带上 `file()`。整站上传上限在 [Web 应用入口 · body](/zh/web/#body) 的 `formData` 里，默认单文件最大 50mb，单次最多 10 个文件。专属方法见 [rule.file()](/zh/validators/rules/file)。不必再装 multer。不要把文件接口改成收 JSON 里的 Base64，除非客户端只能那样传。

## 提交 name 和 avatar

新建 `src/routers/avatar.router.ts`：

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

客户端必须用 multipart：`name` 是普通字段，`avatar` 是文件。不要手动把 `Content-Type` 设成 `application/json`。

启动后，准备任意小图片，例如当前目录的 `./logo.png`：

```bash
curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada' \
  -F 'avatar=@./logo.png'
```

成功时状态 **201**，JSON 里有 `name`、`size`、`hash`。漏传 `avatar` 会 **422**。

校验通过后，文件对象上常用这些字段：

| 字段 | 含义 |
| --- | --- |
| `filepath` | 服务器上的临时路径。处理文件时读这里 |
| `size` | 字节数 |
| `mimetype` | 识别出的类型 |
| `hash` | 文件摘要 |
| `hashAlgorithm` | 摘要算法，当前为 `'md5'` |
| `originalFilename` | 客户端原来的文件名 |

业务里最常用 `filepath` 和 `hash`。真正上线时，应在 action 里把文件上传到对象存储或复制走，再返回。

::: warning
返回响应之前若还没把文件搬走或上传完，临时路径不保证下一时刻还能读到。请求结束后临时文件会被删除。
:::

多个文件若用同一个字段名提交，写成 `rule.array(rule.file())`，这时 `ctx.body` 里对应字段是文件对象数组。见下文。

## 限制体积和图片类型

`rule.file().maxSize()` / `.mimeTypes()` 在校验阶段就拦住过大或类型不对的文件，不必进 action 再读一遍盘。和应用级 `formData` 同时存在时，**取更严**的一方。只改了路由、出现 413 时，两层都要查。

只收不超过 2mb 的文件：

```typescript
body({
  avatar: rule.file().maxSize('2mb'),
});
```

只收 png，或所有图片：

```typescript
body({
  avatar: rule.file().mimeTypes('.png', 'image/*'),
});
```

`maxSize` 可以写字节数，或 `'2mb'`、`'15KB'` 这类字符串。`mimeTypes` 可以写扩展名（`'.png'`）或 MIME（`'image/jpeg'`、`'image/*'`）。能认出文件内容类型时，以文件内容为准，而不是只信客户端报的类型。

纯文本、CSV、HTML、SVG 等往往没有稳定的文件头。默认情况下，认不出类型就会拒绝。这类文件需要再调用 `fallbackToMimetype()`，改为对照客户端声明的 Content-Type：

```typescript
rule.file().mimeTypes('image/svg+xml').fallbackToMimetype(),
```

::: warning
公网头像不要轻易开 `fallbackToMimetype()`。打开后更依赖客户端自己报的类型，只适合内网等你能控制上传方的场景。
:::

`mimeTypes` 里写了无法识别的值时，会在配置阶段就报错，避免误以为已经限制了类型、实际上却全部放行。

字段级 `maxSize` 只收窄这一个字段。例如字段允许 2mb、应用级仍是 50mb 时，超过 2mb 会在校验阶段失败（字段规则失败是 **422**）。应用级单文件上限被突破时，是 **413**。

## 同一字段一次传多个附件

HTML 里多个同名文件字段，或一次选择多个文件时，用 `rule.array(rule.file())` 收成数组。用 `.length({ max: n })` 限制这一字段一次最多几个，避免塞进过多大文件。

新建 `src/routers/ticket.router.ts`：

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

第一条应看到 `"count": 2`。第二条没传 `attachments`，**422**。先在当前目录准备好 `a.png` 和 `b.png`。同一请求里所有文件加起来，还受应用级 `formData.maxFiles` 限制，和路由上的个数一起取更严。

## 先改全站 formData 上限

文件限制分两层：

| 层 | 你在哪改 | 管什么 |
| --- | --- | --- |
| `WebApp.body.formData` | `src/web.ts` | 全站默认：单文件体积、文件个数、字段总个数 |
| `body()` + `rule.file()` | 路由 | 这条接口收哪些字段、这一字段的类型和体积 |

大文件站点先调全站上限，再在具体字段上收紧。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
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

| 子属性 | 默认 | 超限时 |
| --- | --- | --- |
| `maxFileSize` | `50mb` | **413** |
| `maxFiles` | `10` | **413** |
| `maxFields` | `100`（文本字段和文件字段合计） | **413** |

上传的文件会先落到磁盘临时目录，而不是整份读进内存，便于你再流式传到对象存储。JSON 请求体的上限是另一项 `payload.maxSize`，和上传不是同一档，见 [请求实体](/zh/web/body)。

不要把 `rule.file()` 写进嵌套对象里，例如 `{ profile: { avatar: rule.file() } }`。multipart 的字段名是平铺的，对不上嵌套名字，文件收不到。请让客户端用平铺的字段名，schema 也写成平铺。

用 JSON 提交文件、或 curl 忘了 `-F` 改用 `-d`，都对不上 `rule.file()`，会 422。只改了路由上的 `maxSize('20mb')`、应用级仍更严时，以更严的为准。action 里只把 `filepath` 返回给客户端、自己不搬走：响应结束后文件没了，客户端也访问不到你机器上的临时路径。

JSON 和表单字段怎么校验，见 [请求实体](/zh/web/body)。
