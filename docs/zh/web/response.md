---
outline: deep
---

# 约束响应

路由 action 里写出响应，靠 `ctx.send` / `ctx.throw` / `ctx.redirect`。再在 mount 里挂 response()，声明「可能返回哪些状态码、成功体长什么样」——不改变怎么发数据，但会收窄这三个方法的类型，并写进 OpenAPI。声明了 200 却 send(201)，编译器会红——这是刻意的。

## 怎么写出响应

省略状态码时，`ctx.send` 默认 **200**；201、204 等要显式写第一位参数。业务拒绝走 `ctx.throw`（只用 **4xx / 5xx**），别 `throw new Error`——公开的 4xx 不会当 5xx 刷脏日志。`if (!user) { … }` 之后还要用 `user` 时写 `return ctx.throw(...)`，类型才能收窄；只 throw 不 return，后面仍可能被当成空值。跳转用 `ctx.redirect`：永久 **301**，临时常用 **302**（省略状态码时默认 302）。

```typescript
router.get('/ping', {
  action: async (ctx) => {
    ctx.send('plain text'); // [!code highlight]
  },
});
```

```typescript
router.post('/users', {
  action: async (ctx) => {
    const user = await createUser(ctx.body);
    ctx.send(201, { id: user.id }); // [!code highlight]
  },
});
```

```typescript
router.delete('/sessions/current', {
  action: async (ctx) => {
    await revokeSession(ctx);
    ctx.send(204); // [!code highlight]
  },
});
```

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router();

router.get('/users/:id', {
  // [!code focus:12]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404); // [!code highlight]
    }
    if (!canView(ctx, user)) {
      return ctx.throw(403, { code: 'FORBIDDEN' });
    }
    ctx.send(user);
  },
});
```

```typescript
router.get('/old-profile', {
  action: async (ctx) => {
    ctx.redirect(301, '/profile'); // [!code highlight]
  },
});
```

| 状态码        | 常见做法是怎么发                              |
| ------------- | --------------------------------------------- |
| `200`         | `send(body)` 或 `send(200, body)`             |
| 其它 2xx      | `send(status, body)`                          |
| 204 等无 body | `send(status)`                                |
| 3xx           | `redirect(status, url)`（省略状态码默认 302） |
| 4xx / 5xx     | `throw(status, …)`                            |

`ctx.download(path)` 把文件流写给客户端，流结束后 Promise 才会 settled，适合「下完就删」的临时文件。持续推送见 [SSE](/zh/web/sse)。

## 用 response() 收窄类型

缺资源用 throw(404)，成功用 send——别混成 send(404)。response() 约束的是编译期和文档，**不会**在运行时再验一遍 send 的 body。

```typescript
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/me', {
  // [!code focus:19]
  mount: [
    response({
      // [!code highlight]
      statusCode: 200,
      content: {
        id: rule.int(),
        name: rule.string(),
      },
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) {
      return ctx.throw(404, 'not found');
    }
    ctx.send({ id: user.id, name: user.name });
  },
});
```

挂了 200 的 content 后，ctx.send({ id, name }) 必须与验证器推断一致。声明了 `response({ statusCode: 404 })` 后，ctx.throw(404, …) 才「合法出口」。**201**、其它非 200 的 2xx 要在 send 里**显式写状态码**；**204** 用 ctx.send(204)，不要再塞 {}。**3xx** 走 ctx.redirect(status, url)。可以多次挂 response()，分别写成功态和错误态。

## 创建资源 201

REST 里「新建成功」常用 **201**，body 里带新资源的 id 等字段。在 mount 里声明 `response({ statusCode: 201, content: ... })`，action 里用 `ctx.send(201, body)`，类型和 OpenAPI 才会把 201 当成合法出口。

```typescript
import { body } from '@aomex/web';

router.post('/users', {
  // [!code focus:15]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1 }),
    }),
    response({
      // [!code highlight]
      statusCode: 201,
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 400 }),
  ],
  action: async (ctx) => {
    const user = await createUser(ctx.body);
    ctx.send(201, { id: user.id, name: user.name });
  },
});
```

## 删除成功 204

删除成功且**不需要返回 JSON** 时用 **204 No Content**。声明 `response({ statusCode: 204 })` 后，`ctx.send(204)` 才是收窄后的正确写法；别在 204 里再塞 `{}`。

```typescript
import { params } from '@aomex/web';

router.delete('/users/:id', {
  mount: [
    params({ id: rule.int().min(1) }),
    response({ statusCode: 204 }), // [!code highlight]
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const ok = await deleteUser(ctx.params.id);
    if (!ok) {
      return ctx.throw(404);
    }
    ctx.send(204);
  },
});
```

## 重定向 3xx

短链、登录后跳转、旧 URL 迁到新域名时走 **3xx**，业务里用 `ctx.redirect(status, url)` 而不是手写 Location。在 mount 里挂上对应 `response({ statusCode: 302 })`（或其它 3xx），类型里才会把 redirect 算进合法出口。可写状态码是 **300 / 301 / 302 / 303 / 307 / 308**（不含已废弃的 305）。

```typescript
router.get('/go', {
  mount: [
    response({ statusCode: 302 }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.redirect(302, 'https://example.com');
  },
});
```

## 分页列表信封

列表接口常在 200 里返回 `{ total, items }` 这类固定信封，而不是裸数组。用 `response({ statusCode: 200, content: { total, items: rule.array(...) } })` 和 [query()](/zh/web/query) 对齐分页入参，前端和 OpenAPI 都能看到同一形状。

```typescript
import { query } from '@aomex/web';

router.get('/users', {
  // [!code focus:22]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(1).max(50).default(20),
    }),
    response({
      // [!code highlight]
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
    const { total, items } = await listUsers({ page, size });
    ctx.send({ total, items });
  },
});
```

错误状态要进 OpenAPI，须在这里显式声明。只挂校验类 400、不写字段形状时，正文常跟全局 formatError 对齐（formatError 本身不写文档槽，由本条 `response()` 借用；仅 **4xx / 5xx** 会借；成功码不写 content 时不会挂上错误信封）：

```typescript
response({ statusCode: 400 }),
```

SSE 出口用 `contentType: 'sse'`（或 `text/event-stream`），`content` 写成**事件名 → data 规则**，会收窄 `ctx.sse().send`；细节与完整 demo 见 [服务端推送 SSE](/zh/web/sse)。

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

## 跳过响应套壳

全站配了 [envelope](/zh/web/envelope) 时，某个状态码仍要**裸写出**，在对应 `response()` 上加 `skipEnvelope: true`。只影响本条的 `statusCode`；同路由其它状态码照常套壳。运行时与 OpenAPI 一起登记。

```typescript
router.get('/report.pdf', {
  // [!code focus:12]
  mount: [
    response({
      statusCode: 200,
      contentType: 'application/pdf',
      content: rule.string(),
      skipEnvelope: true, // [!code highlight]
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    ctx.send(await loadPdf());
  },
});
```

文档页、裸 OpenAPI JSON 这类基础设施出口，也可在 action 里设 `ctx.response.skipEnvelope = true`（无条件跳过本次）。业务路由优先用上面的选项，避免文档漏记。

不挂 response() 也能 ctx.send；上线前补上成功态和常见的 400/404，避免 OpenAPI 和类型里响应是空洞。声明 200 却在 action 里 `send(201)` 会直接类型报错——改状态码或改 response() 声明。

## 下一步

- [错误格式](/zh/web/errors)（4xx/5xx JSON 与 response 配合）
- [响应体套壳](/zh/web/envelope)（外层固定 200、body 统一外壳；`skipEnvelope`）
- [请求实体](/zh/web/body) / [查询参数](/zh/web/query)（入参侧对称写法）
- [OpenAPI 文档生成](/zh/openapi/)
