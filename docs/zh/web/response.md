---
outline: deep
---

# 约束响应

接口处理完之后，要把结果写回给客户端。成功用 `ctx.send`，业务拒绝用 `ctx.throw`，跳转用 `ctx.redirect`，下载文件用 `ctx.download`。

若还要在 TypeScript 和 OpenAPI 里写清「这条接口可能返回哪些状态码、成功时 body 长什么样」，再在路由 mount 里挂 `response()`。它**不会**在运行时再检查一遍你 send 出去的内容，但会收窄上述方法的类型，并写进接口文档。声明了只能 200，action 里却 `send(201, ...)`，编译器会报错——这是有意的。

服务还没起来、或还没有路由时，先看 [Web 应用入口](/zh/web/) 和 [接口路由](/zh/web/router)。`response()` 从 `@aomex/web` 导入；成功体的字段规则用 `@aomex/common` 的 `rule`。入参校验见 [查询字符串](/zh/web/query)、[路径参数](/zh/web/params)、[请求实体](/zh/web/body)。错误 JSON 要不要统一成 `{ code, message }`，见 [错误格式](/zh/web/errors)。全站再包一层外壳见 [响应体套壳](/zh/web/envelope)。

不挂 `response()` 也可以 `ctx.send`。上线前建议把成功状态和常见的 404 / 422 补上，否则 OpenAPI 和类型里的响应是空的。

## 先把结果写回去

省略状态码时，`ctx.send` 默认 **200**。201、204 等要显式写在第一个参数。

业务拒绝走 `ctx.throw`，状态码只能是 **4xx / 5xx**。不要用 `throw new Error(...)` 代替：那样更容易被当成未处理的服务器错误。`if (!user)` 之后还要用 `user` 时，写 `return ctx.throw(...)`，后面的类型才能当成「用户一定存在」。

跳转用 `ctx.redirect`。永久跳转用 **301**，临时跳转常用 **302**（只传目标地址、不写状态码时，默认 302）。

先把下面几条都登记到 `src/routers/demo.router.ts`，用来对照不同状态码怎么发。为了先跑通，demo 里用了内存数据。

```typescript
// src/routers/demo.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/ping', {
  action: async (ctx) => {
    ctx.send('plain text');
  },
});

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.delete('/sessions/current', {
  action: async (ctx) => {
    ctx.send(204);
  },
});

router.get('/users/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const id = ctx.params.id;
    if (id !== 1) {
      return ctx.throw(404);
    }
    ctx.send({ id, name: 'Ada' });
  },
});

router.get('/old-profile', {
  action: async (ctx) => {
    ctx.redirect(301, '/profile');
  },
});
```

启动后：

```bash
curl -i http://localhost:3000/ping
curl -i -X POST http://localhost:3000/users
curl -i -X DELETE http://localhost:3000/sessions/current
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/2
curl -i http://localhost:3000/old-profile
```

对照：`/ping` 是 200 纯文本；POST `/users` 是 **201**；DELETE 是 **204** 且没有 JSON；`/users/1` 是 200；`/users/2` 是 **404**；`/old-profile` 是 **301**，并带 `Location`。

| 你要的结果 | 怎么写 |
| --- | --- |
| 200 + body | `ctx.send(body)` 或 `ctx.send(200, body)` |
| 其它 2xx | `ctx.send(状态码, body)` |
| 204 等没有 body | `ctx.send(状态码)` |
| 3xx 跳转 | `ctx.redirect(状态码, 地址)`；省略状态码时默认 302 |
| 4xx / 5xx | `ctx.throw(状态码, …)` |

缺资源用 `throw(404)`，成功用 `send`。不要写成 `send(404, ...)` 来表示失败——挂了 `response()` 之后，404 应对应 `throw`。

`ctx.throw` 还可以带文案或业务码，细节见 [错误格式](/zh/web/errors)。例如 `ctx.throw(403, { code: 'FORBIDDEN' })`。

## 把磁盘文件交给客户端

`ctx.download(文件路径)` 把磁盘上的文件流式写给客户端。默认按附件下载（`Content-Disposition: attachment`）。第二个参数传 `'inline'` 时，浏览器会尝试直接打开，而不是弹出下载。

返回的 Promise 要等传输结束（发完或连接关掉）才会完成，适合「下完再删临时文件」。

把下面这条追加到 `src/routers/demo.router.ts`：

```typescript
router.get('/reports/today', {
  action: async (ctx) => {
    await ctx.download('./data/today.csv');
  },
});
```

先在项目里放好 `./data/today.csv`，否则客户端会看到错误响应。

```bash
curl -i http://localhost:3000/reports/today
```

应看到附件下载头。文件不存在时不会得到那份 CSV。持续推送事件流见 [服务端推送 SSE](/zh/web/sse)，不要用 download 去推 SSE。

## 给 /me 声明 200 和 404

下面这条 `/me`：找到用户就 200 返回 `{ id, name }`，否则 404。把两份 `response()` 都挂上。

```typescript
// src/routers/me.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

let loggedIn = true;

router.get('/me', { // [!code focus:18]
  mount: [
    response({
      statusCode: 200,
      content: {
        id: rule.int(),
        name: rule.string(),
      },
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (!loggedIn) {
      return ctx.throw(404, 'not found');
    }
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

启动后访问 `/me`，应 200 并看到 `{ "id": 1, "name": "Ada" }`。把文件里的 `loggedIn` 改成 `false` 再请求，应 **404**。

挂了 200 的 `content` 之后，`ctx.send({ id, name })` 必须和声明一致：少字段、多字段、类型不对，编辑器会报错。声明了 `response({ statusCode: 404 })` 之后，`ctx.throw(404, …)` 才是这条路由类型上允许的失败出口。

可以在同一条路由上多次挂 `response()`，分别写成功和失败。同一种状态码不要挂两次。

**201** 以及其它不是 200 的成功状态，必须在 `send` 里写出状态码。**204** 用 `ctx.send(204)`，不要再塞 `{}`。**3xx** 用 `ctx.redirect`。

## response() 上还能写哪些说明

`statusCode` 必填。其余都可选，按需要加：

| 选项 | 做什么 | 什么时候写 |
| --- | --- | --- |
| `content` | 成功时 body 的形状 | 要收窄 `ctx.send`、并写进 OpenAPI |
| `contentType` | 文档里的媒体类型，如 `'application/json'`、`'pdf'`、`'sse'` | 不是默认推断出的 JSON / 文本时；SSE 必须写 |
| `description` | 这一状态在文档里的说明文字 | 给对接的人看 |
| `example` | 文档里的示例值 | 希望 Swagger 里直接看到样例 |
| `headers` | 响应头的形状（每个头一份 rule） | 要在文档里声明自定义响应头 |
| `skipEnvelope` | 全站套壳时，**仅这一状态码**原样写出 | 下载 CSV、PDF 等，见下文 |

`contentType` 不写时：对象或数组按 JSON，普通字符串按文本。完整可写的简写包括 `'json'`、`'csv'`、`'pdf'` 等，以类型提示为准。

带说明和示例的写法：

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
  description: '当前登录用户',
  example: { id: 1, name: 'Ada' },
  headers: {
    'X-Request-Id': rule.string(),
  },
}),
```

这些字段主要进入 OpenAPI，不改变你在 action 里怎么 `send`。真正要写出 `X-Request-Id` 这个头，仍需在中间件或 action 里设置响应头。

## 创建资源时声明 201

新建成功常用 **201**，body 里带新资源的 id。mount 里声明 `statusCode: 201`，action 里必须 `ctx.send(201, body)`。

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, response, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:15]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1 }),
    }),
    response({
      statusCode: 201,
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send(201, { id: 1, name: ctx.body.name });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada"}'

curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":""}'
```

第一条成功是 201。第二条 `name` 为空，**422**。若声明了 201，却写成 `ctx.send({ id, name })`（默认 200），类型检查会失败。

## 删除成功用 204

删除成功且不必返回 JSON 时用 **204**。声明 `response({ statusCode: 204 })` 之后，正确写法是 `ctx.send(204)`。

新建或改 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, response, Router } from '@aomex/web';

export const router = new Router();

router.delete('/users/:id', {
  mount: [
    params({ id: rule.int().min(1) }),
    response({ statusCode: 204 }), // [!code highlight]
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (ctx.params.id !== 1) {
      return ctx.throw(404);
    }
    ctx.send(204);
  },
});
```

```bash
curl -i -X DELETE http://localhost:3000/users/1
curl -i -X DELETE http://localhost:3000/users/99
```

第一条 **204** 且没有 JSON。第二条 **404**。不要在 204 里再 `send` 一个 `{}`。

## 短链和旧地址用 3xx

短链、登录后跳转、旧地址迁到新地址时用 3xx。业务里写 `ctx.redirect`，不要自己拼 `Location` 头。mount 里挂上对应的 `response({ statusCode: 302 })`（或其它 3xx），类型里才会把 redirect 算进允许的出口。

可写的状态码是 **300 / 301 / 302 / 303 / 307 / 308**。

新建 `src/routers/go.router.ts`：

```typescript
// src/routers/go.router.ts
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/go', {
  mount: [
    response({ statusCode: 302 }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.redirect(302, 'https://example.com');
  },
});
```

```bash
curl -i http://localhost:3000/go
```

应看到 302 和指向 `https://example.com` 的 `Location`。

## 列表返回 `{ total, items }`

列表常常返回 `{ total, items }`，而不是光秃秃的数组。用 `response()` 声明这个形状，并和 [query()](/zh/web/query) 的分页入参对齐，前端和 OpenAPI 看到的是同一份结构。

把 `src/routers/user.router.ts` 的列表改成：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:25]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(1).max(50).default(20),
    }),
    response({
      statusCode: 200,
      content: {
        total: rule.int(),
        items: rule.array({
          id: rule.int(),
          name: rule.string(),
        }),
      },
    }),
  ],
  action: async (ctx) => {
    const { page, size } = ctx.query;
    ctx.send({
      total: 1,
      items: [{ id: page, name: `page-${size}` }],
    });
  },
});
```

```bash
curl 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=0'
```

第一条应 200，body 含 `total` 和 `items`。第二条 `page=0` 应 **422**。

错误状态要出现在 OpenAPI 里，必须在这里显式声明。只写状态码、不写 `content` 时：

```typescript
response({ statusCode: 422 }),
```

若全局挂了 [formatError](/zh/web/errors)，**4xx / 5xx** 且没写 `content` 的声明，会借用 formatError 的错误形状。成功状态码不会去借错误信封。formatError 自己不会往文档里添加错误状态——路由不写 `response({ statusCode: 422 })`，生成的文档里就不会凭空出现 422。

## 推送接口声明事件表

推送接口把 `contentType` 写成 `'sse'` 或 `'text/event-stream'`。`content` 写成「事件名 → 这条事件 data 的规则」，会收窄 `ctx.sse().send`。只能搭配 `statusCode: 200`。完整 demo 见 [服务端推送 SSE](/zh/web/sse)。

```typescript
response({
  statusCode: 200,
  contentType: 'sse', // [!code highlight]
  content: {
    ready: { ok: rule.boolean() },
    tick: rule.object({ n: rule.number() }),
  },
}),
```

## 全站套壳时，某一状态仍要原样返回

全站配了 [envelope](/zh/web/envelope) 时，某个状态仍要**不套外壳**（例如直接返回 PDF），在对应的 `response()` 上加 `skipEnvelope: true`。只影响这一条声明里的 `statusCode`；同一路由的其它状态仍套壳。运行时和 OpenAPI 会一起按这个登记。

新建 `src/routers/report.router.ts`：

```typescript
// src/routers/report.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/report.pdf', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'application/pdf',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    await ctx.download('./data/report.pdf', 'inline');
  },
});
```

先在项目里放好 `./data/report.pdf`。

文档页、直接返回 OpenAPI JSON 这类基础设施响应，也可以在 action 里写 `ctx.response.skipEnvelope = true`，本次响应全部不套壳。业务路由优先用上面的 `skipEnvelope` 选项，这样文档能登记到对应状态。

声明了 200，action 里却 `send(201)`，类型会报错：要么改 send 的状态码，要么改 `response()` 的声明。`response()` 不在运行时核对 body，所以 action 里仍要自己保证查出的数据和声明一致。

失败时客户端拿到的 JSON 形状，见 [错误格式](/zh/web/errors)。
