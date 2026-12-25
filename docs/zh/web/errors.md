---
outline: deep
---

# 错误格式

接口里用 `ctx.throw` 拒绝请求时，如果什么都不配，客户端拿到的是一段**纯文本**（例如 `Not Found`）。很多前端希望失败时也是 JSON，例如 `{ "code": "NOT_FOUND", "message": "..." }`。

`formatError` 就是做这件事的中间件：挂在 mount 上，用 `handler` 决定最终 JSON，用 `content` 锁定字段形状，并供 OpenAPI 借用。改错误形状走这里。不要在 `app.on('error')` 里改响应体——那时往往已经晚了。

服务还没起来、或路由里还不会 `ctx.throw` 时，先看 [Web 应用入口](/zh/web/)、[接口路由](/zh/web/router)、[约束响应](/zh/web/response)。`formatError` 从 `@aomex/web` 导入；`rule` 从 `@aomex/common` 导入。校验失败的提示语言跟 [WebApp.language](/zh/web/#language) 走。若成功和失败还要再包进同一层 `{ success, data }`、外层 HTTP 固定 200，见 [响应体套壳](/zh/web/envelope)。套壳之前，通常先用本页把错误收成 JSON。

脚手架项目里往往已有 `src/middleware/format-error.md.ts`。你可以对照本页改那一份，或按下面从零挂到 `src/web.ts`。

## 先看不配时的样子

任意一条会失败的路由，例如：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(404, 'user not found');
  },
});
```

启动后：

```bash
curl -i http://localhost:3000/users/0
```

在**还没挂** formatError 时，状态是 404，body 是纯文本。挂上之后，同样的请求会变成 JSON。

## 全站改成 `{ code, message }`

打开 `src/web.ts`，把 `formatError` 放在 `routers(...)` **前面**。这样任意路由里 throw，都会先经过这一层。

```typescript
// src/web.ts
import { rule } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web'; // [!code --]
import { formatError, routers, WebApp } from '@aomex/web'; // [!code ++]
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({ // [!code ++]
      content: { // [!code ++]
        code: rule.string(), // [!code ++]
        message: rule.string(), // [!code ++]
      }, // [!code ++]
      handler(err) { // [!code ++]
        return { // [!code ++]
          code: err.code ?? 'ERROR', // [!code ++]
          message: err.message, // [!code ++]
        }; // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

再请求一次 `/users/0`：

```bash
curl -i http://localhost:3000/users/0
```

状态仍是 404，body 类似 `{ "code": "ERROR", "message": "user not found" }`。`ctx.throw(404, 'user not found')` 没有传业务码时，`err.code` 是空的，所以落到你写的 `'ERROR'`。

`handler` 收到的 `err` 里，常用这些字段：

| 字段             | 含义                                                                       |
| ---------------- | -------------------------------------------------------------------------- |
| `err.statusCode` | HTTP 状态码，如 404、422                                                   |
| `err.code`       | 业务码。`ctx.throw(403, { code: 'FORBIDDEN' })` 时能读到                   |
| `err.message`    | 已经按规则处理过的文案：允许公开时用你传入的说明，否则用该状态码的标准短句 |
| `err.expose`     | 是否允许把细节给客户端。4xx 默认允许，5xx 默认不允许                       |

`handler` 的返回值必须和 `content` 一致。多写字段、少写字段，TypeScript 会报错。

::: warning
不要把堆栈、SQL、内部路径写进 `handler` 的返回值。需要记日志时用 [logger](/zh/core/logger)，不要把内部细节回给客户端。
:::

## handler 以外还能配什么

都写在 `formatError({ ... })` 里。

| 选项          | 必填 | 做什么                                                                        |
| ------------- | ---- | ----------------------------------------------------------------------------- |
| `handler`     | 是   | 根据错误生成响应 body                                                         |
| `content`     | 否   | body 的字段形状。写了之后，handler 返回值必须对得上；OpenAPI 也可借用这份形状 |
| `statusCodes` | 否   | 只处理列出的 4xx / 5xx。不写则处理全部错误状态                                |
| `contentType` | 否   | 文档里的媒体类型。不写时，有对象型 `content` 则按 JSON                        |
| `description` | 否   | 写进文档的说明                                                                |
| `example`     | 否   | 文档里的示例                                                                  |
| `headers`     | 否   | 文档里声明的响应头形状                                                        |

`handler` 必填，所以上面的最小例子已经包含它。`content` 强烈建议写上，否则类型和文档都锁不住形状。

只处理校验失败（422）、其它错误交给外层时，用 `statusCodes`：

```typescript
formatError({
  statusCodes: [422], // [!code highlight]
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  handler(err) {
    return {
      code: err.code ?? 'VALIDATION',
      message: err.message,
    };
  },
}),
```

不在列表里的状态（例如业务里 `ctx.throw(403)`）会继续交给更外层的 formatError。若外层也没有，客户端仍可能看到默认纯文本。可以这样对照：先让某条路由在校验失败时 422、在业务里 `ctx.throw(403)`，再分别请求。422 应走这份 JSON；403 若没有外层 formatError，仍是纯文本。

给文档补说明和示例：

```typescript
formatError({
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  description: '统一错误体',
  example: { code: 'ERROR', message: 'user not found' },
  contentType: 'json',
  handler(err) {
    return {
      code: err.code ?? 'ERROR',
      message: err.message,
    };
  },
}),
```

错误状态要出现在 OpenAPI 里，还须在路由上写 [response()](/zh/web/response)，例如 `response({ statusCode: 422 })`。只挂 formatError、路由不声明 422，生成的文档不会凭空出现这条错误响应。成功状态（2xx）和 204 不会去借用错误形状。鉴权中间件声明的 401 / 403，在没手写 content 时也可以借用这里的形状，见 [身份认证](/zh/web/auth/)。

## 只改 /admin 的字段名

全局 formatError 管整站默认形状。若 `/admin` 要改成 `error` / `detail`，在对应 Router 的 mount 里再挂一层。更靠近路由的那一层会先接到 throw，因此 `/admin` 下走内层形状，其它路径仍用外层。

```typescript
// src/routers/admin.router.ts
import { rule } from '@aomex/common';
import { formatError, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [
    formatError({ // [!code focus:12]
      content: {
        error: rule.string(),
        detail: rule.string().optional(),
      },
      handler(err) {
        return {
          error: err.code ?? 'ADMIN_ERROR',
          detail: err.message,
        };
      },
    }),
  ],
});

router.get('/ping', {
  action: async (ctx) => {
    ctx.throw(403, { code: 'FORBIDDEN' });
  },
});
```

访问 `/admin/ping`，应看到 `{ "error": "FORBIDDEN", "detail": "..." }`。访问其它路径上的 throw，仍是全局的 `{ code, message }`。

把内层 formatError 挂到全局 `routers` **后面**是无效的：请求进不了那一层。组内专用形状要挂在该 Router 上。

## 路由里怎么 throw

`ctx.throw` 会结束当前请求，并进入错误处理。常用写法：

```typescript
ctx.throw(404);
ctx.throw(400, 'name required');
ctx.throw(403, { code: 'FORBIDDEN' });
```

第三种把业务码放进对象。formatError 的 handler 从 `err.code` 读取。

默认情况下，5xx 不会把你写的说明原文给客户端（避免漏出内部信息）。若这条 5xx 的说明可以公开：

```typescript
ctx.throw(500, 'payment gateway timeout', { expose: true });
```

`expose: true` 时，响应里会出现你写的 message。不要把 SQL、磁盘路径写进去。

若还要顺便带上响应头，可以放在第三个参数的 `headers` 里。需要让客户端稍后再试时，带上 `Retry-After`：

```typescript
ctx.throw(429, 'too many requests', {
  headers: { 'Retry-After': '30' },
});
```

只有 `Set-Cookie` 允许写成字符串数组，其它头用字符串或数字。

`if (!user) { return ctx.throw(404); }` 这种写法，能让后面的代码把 `user` 当成一定存在。

formatError 挂在 `routers` 后面时，路由里的 throw 走不到它，客户端仍是纯文本。`handler` 返回的字段和 `content` 不一致时，类型检查失败。业务失败却 `ctx.send(404, ...)`：挂了 response() 之后类型对不上，也和「失败走 throw」的约定不一致。

没接住的异常会打到入口传入的 logger。一般不必为了记日志去听 `app.on('error')`。**不要在那里改响应体。** 见 [应用入口 · app.on('error')](/zh/web/#apponerror)。

成功和失败还要共用同一层外壳、外层 HTTP 固定 200 时，接着看 [响应体套壳](/zh/web/envelope)。
