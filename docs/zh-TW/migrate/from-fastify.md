---
outline: deep
---

# 從 Fastify 遷移

Fastify 強調外掛封裝、JSON Schema 校驗和鉤子生命週期。遷到 aomex 時：

| Fastify                            | aomex                                               |
| ---------------------------------- | --------------------------------------------------- |
| `fastify.get` / `route`            | `Router` + `action` + `ctx.send`                    |
| 路由 `schema.querystring` / `body` | mount 上的 `query()` / `body()` + `rule`            |
| `preHandler` / `onRequest`         | 同級或外層 `mount` 中介軟體                           |
| `fastify-plugin` + `decorate`      | `middleware.web<{…}>` 或 [服務層](/zh-TW/core/service) |
| `setErrorHandler`                  | [formatError](/zh-TW/web/errors)                       |
| `register` 外掛樹                  | `WebApp.mount` 順序 + 路由目錄                      |

共性心智見 [遷移指南總覽](/zh-TW/migrate/)。若還沒有 aomex 專案，先走 [快速安裝](/zh-TW/starting/installation)。

## 這一頁帶你做什麼

1. 用 `WebApp` 起服，代替 `Fastify()` + `listen`
2. 把一條帶 schema 的路由改成 `rule` + mount
3. 對照 `preHandler` 與三層 mount
4. 把外掛裝飾遷成中介軟體或 services
5. 對齊 `reply.send` / 錯誤處理與 OpenAPI

## 應用入口

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

aomex：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:8]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify                   | aomex                                                           |
| ------------------------- | --------------------------------------------------------------- |
| 內建 `logger: true`       | 必填 [`Logger`](/zh-TW/core/logger) 例項（腳手架已生成）           |
| `trustProxy`              | `proxyIP`（生產用 `specify`）                                   |
| `register(plugin)`        | `mount` 裡的中介軟體 / `routers`；業務外掛改成包或本地 middleware |
| `prefix` 在 register 選項 | `Router({ prefix })`                                            |
| `close` 鉤子              | 應用關停 + Service `onDestroy`                                  |

見 [Web 應用入口](/zh-TW/web/)。

## 路由註冊

Fastify 支援函式式與 `route` 物件：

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

aomex——**返回值不會自動當響應體**，要 `ctx.send`；schema 進 mount：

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

router.post('/', {
  // [!code focus:12]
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

| Fastify                            | aomex                               |
| ---------------------------------- | ----------------------------------- |
| `return data` / `reply.send(data)` | `ctx.send(data)`                    |
| `reply.code(201).send(data)`       | `ctx.send(201, data)`               |
| `method: ['GET','HEAD']`           | 分別註冊或按框架支援的方法 API      |
| 封裝路由的 plugin                  | 一個 `src/routers/*.router.ts` 檔案 |

見 [介面路由](/zh-TW/web/router)。

## JSON Schema → 驗證器

Fastify 用 AJV + JSON Schema，型別往往要再宣告一份 TypeScript 介面。aomex 的 `rule` **同時**負責執行時校驗與型別推導，並參與 OpenAPI。

查詢串對照：

```typescript
// Fastify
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

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

// [!code focus:13]
router.get('/', {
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

| JSON Schema                       | aomex `rule`                                           |
| --------------------------------- | ------------------------------------------------------ |
| `type: 'integer'`                 | `rule.int()`                                           |
| `type: 'number'`                  | `rule.number()`                                        |
| `type: 'string', format: 'email'` | `rule.email()`                                         |
| `minLength` / `maxLength`         | `.length({ min, max })` 等                             |
| `minimum` / `maximum`             | `.min` / `.max`                                        |
| `default`                         | `.default(…)`                                          |
| 可選屬性                          | `.optional()`                                          |
| `type: 'object', properties`      | `rule.object({ … })` 或 `schema({ … })`                |
| `type: 'array'`                   | `rule.array(…)`；根級陣列體見 [請求實體](/zh-TW/web/body) |
| `oneOf` / `anyOf`                 | `rule.oneOf` / `rule.anyOf`                            |

複用欄位表放 `src/schemas/*.schema.ts`。見 [驗證器](/zh-TW/validators/) · [schema](/zh-TW/validators/schema)。

路徑引數：

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Fastify 的 `schema.response` 對到 [response()](/zh-TW/web/response)：約束 `ctx.send` 並寫進 OpenAPI，不代替真正傳送。

## 鉤子 → mount

| Fastify 鉤子                   | aomex 怎麼做                                      |
| ------------------------------ | ------------------------------------------------- |
| `onRequest`                    | `WebApp.mount` 或 Router mount 靠前的中介軟體       |
| `preParsing` / `preValidation` | 一般直接用 `body()`/`query()`；少需再拆           |
| `preHandler`（鑑權、賦使用者）   | 路由 / Router 的 `mount`                          |
| `preSerialization` / `onSend`  | `await next()` 之後，或 envelope                  |
| `onResponse`                   | 訪問日誌等；見 [訪問日誌](/zh-TW/web/middleware/access-log) |
| `onError` / `setErrorHandler`  | [formatError](/zh-TW/web/errors)                     |

`preHandler` 裡做登入校驗時，用 [`@aomex/auth`](/zh-TW/web/auth/)，不要手寫讀 `authorization` / 自定義角色頭：

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false; // false → 401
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
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});
```

策略細節與 `authorize` 見 [身份認證](/zh-TW/web/auth/) · [Bearer 策略](/zh-TW/web/auth/auth-bearer-strategy)。

## 外掛與 decorate

Fastify：

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

aomex 常見兩種落點：

1. **請求相關欄位** → `middleware.web<{ … }>` 掛到 ctx（登入態用上一節的 `@aomex/auth`，不要再手寫一套）
2. **程序級客戶端**（DB、Redis）→ [服務層](/zh-TW/core/service) 或 `registerLifecycle`

```typescript
import { middleware } from '@aomex/common';

export const withRequestId = middleware.web<{
  readonly requestId: string;
}>(async (ctx, next) => {
  // [!code focus:4]
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

`fastify-plugin` 封裝的可複用能力：做成專案內 `src/middleware` 或獨立 npm，匯出中介軟體工廠，在 `mount` 裡呼叫——不必保留 Fastify 的 `register` 封裝形態。

## 響應與錯誤

| Fastify                     | aomex                                       |
| --------------------------- | ------------------------------------------- |
| `return data`               | `ctx.send(data)`                            |
| `reply.send(data)`          | `ctx.send(data)`                            |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')`                       |
| `reply.redirect('/x')`      | `ctx.redirect('/x')`                        |
| `setErrorHandler`           | `formatError`                               |
| 驗證錯誤預設形態            | 框架 422；對外信封用 formatError / language |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';
import { services } from '@/services';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

## 靜態資源、限流、壓縮

| Fastify 生態          | aomex                                |
| --------------------- | ------------------------------------ |
| `@fastify/static`     | [靜態檔案](/zh-TW/web/middleware/serve-static) |
| `@fastify/cors`       | [CORS](/zh-TW/web/middleware/cors)             |
| `@fastify/rate-limit` | [請求限速](/zh-TW/web/security/rate-limit)   |
| `@fastify/compress`   | [壓縮](/zh-TW/web/middleware/compress)         |
| `@fastify/swagger`    | [生成 OpenAPI](/zh-TW/openapi/) + UI 包 |

掛進 `WebApp.mount` 時注意順序：跨域 / 日誌靠前，`routers` 靠後。

## 接下來

1. [驗證器](/zh-TW/validators/) — 替代 JSON Schema 雙份維護
2. [介面路由](/zh-TW/web/router) — 替代 `route` / 外掛內路由
3. [中介軟體](/zh-TW/core/middleware) — 替代 preHandler 鏈
4. [服務層](/zh-TW/core/service) — 替代 decorate 的程序級客戶端
5. [生成 OpenAPI](/zh-TW/openapi/) — 從 rule / response 推導
6. [遷移指南總覽](/zh-TW/migrate/)
