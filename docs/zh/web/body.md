---
outline: deep
---

# 请求实体

POST / PUT / PATCH 提交的那段内容，常见是 JSON 或表单，叫请求实体（也叫 body、请求体）。带请求体的 [HTTP QUERY](/zh/web/router#http-方法) 也走同一套。

在路由 mount 里挂 `body()`，用 [验证器](/zh/validators/) 描述字段。通过之后，`ctx.body` 的类型会收窄。字段形状不对返回 **422**；整包太大返回 **413**（上限在 [Web 应用入口](/zh/web/#body) 的 `body.payload` / `body.formData` 里改，默认 JSON 上限是 `'2mb'`）。上传解析失败时，状态码常见是 **400** 或 **413**，和字段校验的 422 分开。QUERY 请求缺少 `Content-Type` 也会 **400**。

服务还没起来时，先看 [Web 应用入口](/zh/web/) 和 [接口路由](/zh/web/router)。`body()` 从 `@aomex/web` 导入，`rule` 从 `@aomex/common` 导入。上传文件见 [文件上传](/zh/web/attach)；本页先做 JSON。不必为解析 JSON 再装 `body-parser` 一类的包。不要自己去读原始请求流再 `JSON.parse`——容易和已经解析好的内容冲突，体积上限也不统一。

常见 Content-Type：`application/json`、`application/x-www-form-urlencoded`、`text/*`。字段里出现 `rule.file()` 时，按 `multipart/form-data` 解析。

## 用 JSON 创建用户

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:12]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      age: rule.int().min(0).max(150).optional(),
    }),
  ],
  action: async (ctx) => {
    const { username, age } = ctx.body;
    ctx.send(201, { username, age });
  },
});
```

`username` 必填，长度 2 到 32。`age` 可省略；若传了，必须是 0 到 150 的整数。通过之后，`ctx.body.username` 是 string，`age` 是 `number | undefined`。

启动后：

```bash
curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"ada","age":20}'

curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"a"}'
```

第一条 HTTP 状态 **201**，body 类似 `{ "username": "ada", "age": 20 }`。第二条 `username` 太短，**422**。

没挂 body() 时，不要把 `ctx.body` 当成已经检查过的输入。客户端忘了带 `Content-Type: application/json` 时，框架可能解析不到 JSON 字段，必填项会 422，或看起来像空对象。

JSON 整包超过应用级 `payload.maxSize` 时，还没轮到字段校验就会 **413**。字段规则管的是「形状对不对」，管不住「包大到解析不完」。

## 把整站 JSON 上限收到 1mb

开放给公网的接口、webhook，若担心超大 JSON 占满内存，在 `src/web.ts` 收紧整站上限：

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:3]
    payload: { maxSize: '1mb' },
  },
  mount: [routers('./src/routers')],
});
```

超过 1mb 的 JSON 会 **413**。各子属性的默认值和 formData 上限，见 [Web 应用入口 · body](/zh/web/#body)。可以先准备一个超过 1mb 的 `too-big.json`，再：

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d @./too-big.json
```

应看到 **413**。合法的短 JSON 仍按上一节的字段规则走。

## 根级直接提交数组

有的客户端把 JSON 根建成数组（一批 id、事件列表），而不是 `{ items: [...] }`。在 `body()` 里传入 `rule.array(...)`，通过后 `ctx.body` 就是数组。

把下面这条追加到 `src/routers/user.router.ts`：

```typescript
router.post('/batch-delete', {
  mount: [body(rule.array(rule.int()))], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ deleted: ctx.body.length });
  },
});
```

```bash
curl -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '[1,2,3]'

curl -i -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '{"ids":[1,2,3]}'
```

第一条应看到 `{ "deleted": 3 }`。第二条根是对象而不是数组，**422**。

## 同一地址只接受一种形状

同一 URL 可能收到按 `type` 分支的 JSON，但一次只能是其中一种。`rule.oneOf([...])` 会要求**恰好一种**能通过；两种都能过、或一种都不过，都是 **422**。oneOf 的细节见 [rule.oneOf](/zh/validators/rules/one-of)。

新建 `src/routers/event.router.ts`：

```typescript
// src/routers/event.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/events', {
  mount: [ // [!code focus:8]
    body(
      rule.oneOf([
        rule.object({ type: rule.literal('a'), a: rule.int() }),
        rule.object({ type: rule.literal('b'), b: rule.string() }),
      ]),
    ),
  ],
  action: async (ctx) => {
    ctx.send({ ok: true, body: ctx.body });
  },
});
```

```bash
curl -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","a":1}'

curl -i -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","b":"x"}'
```

第一条应 200。第二条对不上任何一种形状，**422**。

## 创建用完整字段，PATCH 用可选版

创建时字段往往都要填；局部更新时客户端只传要改的键。把字段收到 `src/schemas/post.schema.ts`，POST 用完整 schema，PATCH 用 `.partial()`：各字段变为可选，规则仍共用一套。

```typescript
// src/schemas/post.schema.ts
import { schema, rule } from '@aomex/common';

export const createPostSchema = schema({
  title: rule.string(),
  content: rule.string(),
});
```

```typescript
// src/routers/post.router.ts
import { body, Router } from '@aomex/web';
import { createPostSchema } from '@/schemas/post.schema';

export const router = new Router();

router.post('/posts', { // [!code focus:13]
  mount: [body(createPostSchema)],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});

router.patch('/posts/:id', {
  mount: [body(createPostSchema.partial())],
  action: async (ctx) => {
    ctx.send({ id: ctx.request.params['id'], patch: ctx.body });
  },
});
```

真正改库时，路径里的 id 应再挂 [params()](/zh/web/params)。上面为了先跑通，暂时从 `ctx.request.params` 读字符串。

```bash
curl -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello","content":"world"}'

curl -X PATCH http://localhost:3000/posts/1 \
  -H 'Content-Type: application/json' \
  -d '{"title":"new"}'

curl -i -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello"}'
```

前两条应分别 201 和 200。第三条缺 `content`，POST 应 **422**。

::: warning
`partial()` 之后，空对象 `{}` 也能通过校验。若业务要求「至少改一个字段」，在 action 里再判断。客户端忘传 Content-Type 时，空 body 可能被当成 `{}`；字段又全是可选时，会看起来像「什么都没改」却返回成功。
:::

## 请求里带文件

头像、附件在 body() 里把字段标成 `rule.file()`。通过后从 `ctx.body` 拿到临时文件信息。完整步骤、体积和类型限制见 [文件上传](/zh/web/attach)。

新建 `src/routers/avatar.router.ts`：

```typescript
// src/routers/avatar.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/avatar', {
  mount: [ // [!code focus:6]
    body({
      name: rule.string(),
      avatar: rule.file().maxSize('2mb').mimeTypes('image/*'),
    }),
  ],
  action: async (ctx) => {
    const { name, avatar } = ctx.body;
    ctx.send({ name, size: avatar.size });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada' \
  -F 'avatar=@./logo.png'

curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada'
```

第一条应 200，JSON 里有 `name` 和 `size`。第二条漏传 `avatar`，**422**。

| 写法 | 结果 |
| --- | --- |
| `{ avatar: rule.file() }` | 单个文件，字段名等于表单里的 name |
| `{ photos: rule.array(rule.file()).length({ max: 5 }) }` | 同名字段多个文件，最多 5 个 |
| 嵌套对象里再包 `rule.file()` | 通常对不上 multipart 的平铺字段名，不要这样写 |

字段上的 `maxSize` 与应用级 `formData.maxFileSize` **取更严**的一方。出现 413 时两层都要查。

若把很长的过滤条件改成 POST + body()，文档和缓存策略要写清楚，不要再按 GET 对外承诺。

校验失败文案的语言跟 [WebApp.language](/zh/web/#language) 走。成功响应的形状若要写进 OpenAPI，再挂 [response()](/zh/web/response)。
