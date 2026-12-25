---
outline: deep
---

# 响应体套壳

有的团队希望：**成功和失败都走同一种 JSON 外壳**（例如 `{ success, data, statusCode }`），并且外层 HTTP 状态码固定为 **200**。真正的业务状态码写在 body 里。前端只解析这一种结构，不必按每个接口各自的 HTTP 码分支。

`WebApp` 的 `envelope` 选项做的就是这件事：在响应交给客户端之前，把原来的 body 和状态码按你声明的结构包一层。路由里仍照常 `ctx.send(201, …)` / `ctx.throw(400, …)`，不必在每个 action 里手写外壳。

不配 `envelope` 时，HTTP 状态码就是你 `send` / `throw` 写下的那个，body 也不套外壳。服务还没起来、路由里还不会 `send` / `throw` 时，先看 [Web 应用入口](/zh/web/) 和 [约束响应](/zh/web/response)。建议先按 [错误格式](/zh/web/errors) 挂上 `formatError`，失败时 `data` 里才是 JSON，而不是一段纯文本。`envelope` 从 `@aomex/web` 导入，和 `WebApp` 写在同一个 `src/web.ts` 里。生成 OpenAPI 时，要把**配了 envelope 的同一份** `app` 传进去，见 [生成OpenAPI](/zh/openapi/)。

## 在入口打开套壳

打开 `src/web.ts`。`envelope.content` 描述外壳有哪些键。下面这种最常见：`success` 表示成败，`statusCode` 是原来的 HTTP 码，`data` 是原来的 body。

同时把 `formatError` 挂在 `routers` 前面。

```typescript
// src/web.ts
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:7]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
  },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

再准备两条会成功、会失败的路由（可写在 `src/routers/hello.router.ts`）：

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(400, 'invalid id');
  },
});
```

启动后：

```bash
curl -i -X POST http://localhost:3000/users
curl -i http://localhost:3000/users/0
```

两次响应的 **HTTP 状态都是 200**。第一次 body 类似：

```json
{ "success": true, "statusCode": 201, "data": { "id": 1 } }
```

第二次类似：

```json
{
  "success": false,
  "statusCode": 400,
  "data": { "code": "ERROR", "message": "invalid id" }
}
```

客户端必须看 body 里的 `success` / `statusCode`，**不能只看 HTTP 状态码**。跳转、没有 body 的响应除外，见下文「哪些响应保持原样」。

只开 envelope、不挂 formatError 时，失败的 `data` 往往是纯文本字符串。客户端若仍按「HTTP 非 200 即失败」来写，会把业务失败当成成功。

## content 和 description

| 选项 | 必填 | 做什么 |
| --- | --- | --- |
| `content` | 是 | 外壳 JSON 的结构 |
| `description` | 否 | 写进 OpenAPI 里、套壳后那个 200 响应的说明 |

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
  },
  description: '统一业务外壳',
},
```

`content` 可以嵌套普通对象。每一片叶子只能是下面的内置槽，或 `envelope.slot(...)`。不要直接写 `rule.string()`——那种规则没有「运行时从哪取值」。

## 三个内置槽位

| 槽位 | 运行时填什么 |
| --- | --- |
| `envelope.success` | 原来的状态码是否小于 400。小于 400 为 `true` |
| `envelope.payload` | 套壳前的响应 body（JSON 对象、字符串或空） |
| `envelope.statusCode` | 套壳前的 HTTP 状态码。写出之后，外层仍改成 200 |

外壳上的键名由你定。想叫 `result` 而不是 `data`，就把 `envelope.payload` 挂到 `result` 上：

```typescript
envelope: {
  content: {
    ok: envelope.success,
    result: envelope.payload, // [!code highlight]
  },
},
```

## 外壳里再带上版本号或当前路径

外壳里还要带版本号、当前路径这类值时，用 `envelope.slot(规则, 取值函数)`。第一个参数给 OpenAPI 用；第二个参数在真正写响应时调用。

取值函数的第一个参数是 `{ success, payload, statusCode }`（和上面三个内置槽相同）。第二个参数是当前请求的 ctx，可以读路径、请求头等。

只要一个常量时，可以不用这两个参数：

```typescript
import { rule } from '@aomex/common';
import { envelope } from '@aomex/web';

envelope: {
  content: {
    meta: {
      ok: envelope.success,
      code: envelope.statusCode,
      version: envelope.slot(rule.string(), () => { // [!code highlight]
        return '1.0';
      }),
    },
    result: envelope.payload,
  },
},
```

要从当前请求取值时，用第二个参数 `ctx`：

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
    path: envelope.slot(rule.string(), (_vars, ctx) => { // [!code highlight]
      return ctx.request.pathname;
    }),
  },
},
```

取值函数的返回值必须符合第一个参数那份规则。多返回字段，类型会报错。

访问任意接口，body 里应多出 `"path": "/users"` 这类字段。

## 和 formatError、response() 怎么配合

[formatError](/zh/web/errors) 先把 `ctx.throw` 收成统一的错误 JSON，再作为 `envelope.payload` 装进外壳。建议一起配。

[response()](/zh/web/response) 仍按**原来的**状态码声明成功 / 失败的 body 形状。套壳不改变 action 里怎么 send / throw，只改变最终写出的外壳。业务代码继续写 `send(201)`、`throw(404)`，不要改成「永远 send 200」。

某几个状态码不要套壳时，在对应的 `response({ skipEnvelope: true })` 上登记，见下文「导出接口不要套壳」。

若某段中间件已经把 JSON 编成了字符串，并且 Content-Type 是 `application/json`，套壳时会先解析回对象再放进 `data`，避免 `data` 变成一整段带转义符的文本。

## 哪些响应保持原样

下面这些响应**原样写出**，不包外壳，也不改成 HTTP 200：

| 情况 | 为什么 |
| --- | --- |
| **3xx** 跳转 | 要靠 `Location` 头跳转，不能改成 JSON 外壳 |
| **204 / 205 / 304** 等没有 body 的状态 | 本身就没有 body |
| **SSE**（`text/event-stream`） | 事件是一条条推的，不能收成一个 JSON |
| 文件流、Buffer | 下载或二进制，不适合套 JSON |

普通的 JSON、字符串、空 body（包括没匹配到路由时的默认 404）都会套壳。

若同时挂了 [ETag](/zh/web/middleware/etag)，套壳改写 body 之后，原来的 ETag 会被去掉，避免校验值和套壳后的内容对不上。需要条件缓存的接口，确认这一点，或对该出口跳过套壳。

## 导出接口不要套壳

全站开了 envelope，个别出口仍要原来的响应（下载、兼容旧客户端、HTML 文档页）时，有两种写法。

**业务路由优先用 `response({ skipEnvelope: true })`。** 只跳过这一条声明里的那个状态码；其它状态码仍套壳。文档也会按这个登记。

```typescript
// src/routers/export.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/export.csv', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'text/csv',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send('id,name\n1,Ada\n');
  },
});
```

上面这条：成功时直接返回 CSV 文本；若校验失败走到 422，仍套全站外壳。

```bash
curl -i http://localhost:3000/export.csv
```

成功时应看到 CSV 正文，而不是 `{ success, data }` 外壳。

同一路由可以多次挂 `response()`，各自决定要不要 `skipEnvelope`。

文档页、直接返回 OpenAPI JSON 时，可以在 action 里写 `ctx.response.skipEnvelope = true`：这一次响应不论最终状态码都不套壳。业务接口请优先用 `response({ skipEnvelope: true })`，这样文档能对应到具体状态。

```typescript
action: async (ctx) => {
  ctx.response.skipEnvelope = true;
  ctx.send({ openapi: '3.2.0' });
},
```

## 生成 OpenAPI 时传入同一份 app

调用 `generateOpenapi` 或 Console 的 `openapi()` 时，传入**已经配了 envelope 的同一份** `WebApp`（`app`）。生成结果里，原来的 2xx 与 4xx / 5xx 会收成 HTTP **200** 下的外壳结构（成功、失败常常分成两支，`success` 分别为 `true` / `false`）。3xx、204 这类不套壳的状态，以及 `skipEnvelope: true` 登记过的状态，会按原样保留。

若同一条接口既有「跳过套壳的 200」，又有需要套壳的成功 / 失败，文档里这个 200 的 JSON 会同时列出两种形状。`envelope.description` 会写到收拢后的 200 说明上。

漏传这份 `app` 时，文档仍可能写成「201 + 原来的 body」，线上却是「200 + 外壳」，对接会踩坑。详见 [生成OpenAPI](/zh/openapi/)。
