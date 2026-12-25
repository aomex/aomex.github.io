---
outline: deep
---

# 從 Fastify 遷移

[Fastify](https://fastify.dev/) 強調外掛封裝、用 JSON Schema 做校驗，以及按鉤子安排請求生命週期。遷到 aomex 時，可以先對上這些名字：

| Fastify | aomex |
| --- | --- |
| `fastify.get` / `route` | `Router` + `action` + `ctx.send` |
| 路由上的 `schema.querystring` / `body` | mount 上的 `query()` / `body()` + `rule` |
| `preHandler` / `onRequest` | 同級或外層的 `mount` 中介軟體 |
| `fastify-plugin` + `decorate` | 中介軟體掛到 ctx，或放進 [服務層](/zh-TW/core/service) |
| `setErrorHandler` | [formatError](/zh-TW/web/errors) |
| `register` 外掛樹 | `WebApp` 的 `mount` 順序 + 路由目錄 |

先按 [快速安裝](/zh-TW/starting/installation) 建好 aomex 專案，首頁能看到 `Hello World`，Docker 保持執行。整倉順序見 [遷移指南總覽](/zh-TW/migrate/)。再開啟原來的 Fastify 專案，先挑一條帶 schema 的 GET。腳手架已寫好 `src/web.ts`。遷的時候先加路由檔案，確認 `mount` 末尾仍是 `routers('./src/routers')`。

## 應用入口對上 WebApp

Fastify：

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

aomex 必須傳入 [`Logger`](/zh-TW/core/logger) 例項。腳手架已經生成 `src/services/logger.service.ts`。下面僅作對照，不要覆蓋腳手架檔案：

```typescript
// 僅作對照。日常請改腳手架生成的 src/web.ts。
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:7]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify | aomex |
| --- | --- |
| 內建 `logger: true` | 必填 Logger 例項（腳手架已生成） |
| `trustProxy` | `proxyIP`。本地可用 `detect`，生產改 `specify` |
| `register(plugin)` | `mount` 裡的中介軟體或 `routers`。可複用能力改成 `@aomex/*` 包或本地中介軟體 |
| `register` 時的 `prefix` | `Router({ prefix })` |
| `close` 鉤子 | 應用關停 + Service 釋放 |

`pnpm start` 後首頁仍是 `Hello World`。見 [Web 應用入口](/zh-TW/web/)。

## 路由改成 Router 檔案，並顯式 send

Fastify 支援直接返回值，也支援 `route` 物件：

```typescript
app.get('/users', async () => {
  return [{ id: 1, name: 'Ada' }];
});

app.route({
  method: 'POST',
  url: '/users',
  schema: {
    body: {
      type: 'object',
      required: ['username'],
      properties: {
        username: { type: 'string', minLength: 2 },
      },
    },
  },
  handler: async (req, reply) => {
    reply.code(201);
    return req.body;
  },
});
```

aomex 不會把返回值自動當成響應體，必須 `ctx.send`。校驗寫在 mount 裡。

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});

router.post('/', { // [!code focus:11]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      email: rule.email().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});
```

自測：

```bash
curl -i http://localhost:3000/users
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a"}'
```

前兩條應成功；使用者名稱太短應是 422。

| Fastify | aomex |
| --- | --- |
| `return data` / `reply.send(data)` | `ctx.send(data)` |
| `reply.code(201).send(data)` | `ctx.send(201, data)` |
| 同一路徑登記多個方法 | 分別寫 `router.get` / `router.post` |
| 封裝路由的 plugin | 一個 `src/routers/*.router.ts` 檔案 |

action 裡只 `return` 陣列的話，客戶端拿不到 JSON。見 [介面路由](/zh-TW/web/router)。

## JSON Schema 換成驗證器

Fastify 用 JSON Schema 做執行時校驗，TypeScript 型別往往還要再寫一份介面。aomex 的 `rule` 同時負責檢查和型別推導，並參與 OpenAPI。

Fastify 查詢串：

```typescript
app.get('/users', {
  schema: {
    querystring: {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1, default: 1 },
        size: { type: 'integer', minimum: 5, maximum: 50, default: 10 },
      },
    },
  },
  handler: async (req) => {
    return { page: req.query.page, items: [] };
  },
});
```

把 `src/routers/user.router.ts` 的 `GET /` 換成：

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

router.get('/', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(5).max(50).default(10),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, size, keyword } = ctx.query;
    ctx.send({ page, size, keyword, items: [] });
  },
});
```

```bash
curl -i "http://localhost:3000/users?page=2&size=10"
curl -i "http://localhost:3000/users?page=abc"
```

合法請求裡 `page`、`size` 已是 number；`page=abc` 為 422。

| JSON Schema | aomex `rule` |
| --- | --- |
| `type: 'integer'` | `rule.int()` |
| `type: 'number'` | `rule.number()` |
| `type: 'string', format: 'email'` | `rule.email()` |
| `minLength` / `maxLength` | `.length({ min, max })` |
| `minimum` / `maximum` | `.min` / `.max` |
| `default` | `.default(…)` |
| 可選屬性 | `.optional()` |
| `type: 'object', properties` | `rule.object({ … })` 或 `schema({ … })` |
| `type: 'array'` | `rule.array(…)`。根級陣列正文見 [請求實體](/zh-TW/web/body) |
| `oneOf` / `anyOf` | `rule.oneOf` / `rule.anyOf` |

複用欄位表放到 `src/schemas/*.schema.ts`。見 [驗證器](/zh-TW/validators/) · [schema](/zh-TW/validators/schema)。

路徑引數：

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

記得在檔案頂部加上 `params` 的 import。`/users/1` 應返回 `{"id":1}`。

Fastify 的 `schema.response` 對到 [response()](/zh-TW/web/response)：它約束 `ctx.send` 並寫進 OpenAPI，但不會替你真正發出響應。

## 鉤子改成 mount

| Fastify 鉤子 | aomex 怎麼做 |
| --- | --- |
| `onRequest` | `WebApp` 或 Router 的 mount 裡靠前的中介軟體 |
| `preParsing` / `preValidation` | 一般直接用 `body()` / `query()`，不必再拆一層 |
| `preHandler`（鑑權、掛使用者） | 路由或 Router 的 `mount` |
| `preSerialization` / `onSend` | 中介軟體裡 `await next()` 之後，或 envelope |
| `onResponse` | 訪問日誌等，見 [訪問日誌](/zh-TW/web/middleware/access-log) |
| `onError` / `setErrorHandler` | [formatError](/zh-TW/web/errors) |

`preHandler` 裡做登入校驗時，用 [`@aomex/auth`](/zh-TW/web/auth/)。不要手寫讀取 `authorization` 頭。腳手架預設會勾上 Bearer。建立時選了「無」的話：

```bash
pnpm add @aomex/auth
```

先用開發令牌，方便你馬上驗證：

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        if (token !== 'dev-token') {
          return false;
        }
        return { id: 1, name: 'Ada' };
      },
    }),
  },
});
```

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  prefix: '/admin', // [!code focus:3]
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});
```

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
```

應分別得到 401 和 200。策略細節見 [身份認證](/zh-TW/web/auth/) · [Bearer 策略](/zh-TW/web/auth/auth-bearer-strategy)。

## decorate 改掛到 ctx 或服務層

Fastify：

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

跟這一次請求有關的欄位，用中介軟體掛到 ctx。登入態用上一節的 `@aomex/auth`。程序級客戶端（資料庫、Redis）放進 [服務層](/zh-TW/core/service)，或用腳手架裡已經生成的 `cache` / `prisma`。

請求編號示例。新建 `src/middleware/request-id.md.ts`：

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID(); // [!code focus:3]
  await next();
});
```

然後在 `src/web.ts` 的 `mount` 裡、`routers(...)` 前面加上 `withRequestId`。全站掛上後，保留檔案末尾的 `declare module '@aomex/web'`。

`fastify-plugin` 封裝的可複用能力：做成專案內 `src/middleware`，或獨立包，匯出中介軟體函式，在 `mount` 裡呼叫。不必保留 Fastify 的 `register` 封裝形式。Fastify 外掛也不能原樣放進 aomex 的 `mount`。

## 響應和錯誤怎麼寫

| Fastify | aomex |
| --- | --- |
| `return data` | `ctx.send(data)` |
| `reply.send(data)` | `ctx.send(data)` |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')` |
| `reply.redirect('/x')` | `ctx.redirect('/x')` |
| `setErrorHandler` | `formatError` |
| 校驗錯誤的預設形態 | 框架返回 422。對外信封用 formatError 和 language |

把按 id 取使用者寫成可驗證版本。將下面內容合併進 `src/routers/user.router.ts`：

```typescript
const findUser = async (id: number) => {
  if (id === 1) {
    return { id: 1, name: 'Ada' };
  }
  return null;
};

router.get('/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '使用者不存在');
    }
    ctx.send(user);
  },
});
```

```bash
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
```

應分別得到 200、404 和 422。

## 靜態資源、限流、壓縮

| Fastify 生態 | aomex |
| --- | --- |
| `@fastify/static` | [靜態檔案](/zh-TW/web/middleware/serve-static) |
| `@fastify/cors` | [CORS](/zh-TW/web/middleware/cors) |
| `@fastify/rate-limit` | [請求限速](/zh-TW/web/security/rate-limit) |
| `@fastify/compress` | [壓縮](/zh-TW/web/middleware/compress) |
| `@fastify/swagger` | [生成 OpenAPI](/zh-TW/openapi/) + 文件 UI 包 |

掛進 `WebApp` 的 `mount` 時：跨域、日誌靠前，`routers` 靠後。生產環境的按 IP 限流和壓縮，通常優先放在 Nginx，而不是 Node 程序裡。校驗規則見 [驗證器](/zh-TW/validators/)。其它框架的對照見 [遷移指南總覽](/zh-TW/migrate/)。
