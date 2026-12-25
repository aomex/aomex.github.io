---
outline: deep
---

# 從 Hono 遷移

Hono 的鏈式路由和 `Context`（`c.json` / `c.req`）很輕。遷到 aomex 時：

| Hono                             | aomex                                            |
| -------------------------------- | ------------------------------------------------ |
| `new Hono()` + 介面卡 `serve`    | `new WebApp` + `listen`（Node 程序）             |
| `app.get(path, handler)`         | `Router` + `action`                              |
| `c.json` / `c.text`              | `ctx.send`                                       |
| `c.req.query` / `param` / `json` | mount 上的 `query` / `params` / `body` → `ctx.*` |
| `c.set` / `c.get`                | `middleware.web<{ … }>` 掛到 ctx 欄位            |
| `app.route('/api', sub)`         | 多個 `Router({ prefix })` 或目錄下多檔案         |
| Zod validator 中介軟體             | `rule` + `query()` / `body()`                    |

::: warning
aomex 面向 **Node.js**（腳手架要求 Node `>=26.13.0`），不是 Cloudflare Workers、Deno Deploy、Bun.serve 邊緣那一套。若你的 Hono 應用跑在邊緣，遷過來等於**換執行時與部署模型**——先確認基礎設施，再搬路由。
:::

共性心智見 [遷移指南總覽](/zh-TW/migrate/)。若還沒有 aomex 專案，先走 [快速安裝](/zh-TW/starting/installation)。

## 這一頁帶你做什麼

1. 確認執行時是 Node，再用 `WebApp` 起服
2. 把鏈式 `app.get` 收進 `src/routers`
3. 用驗證器換掉 `c.req.query` 手寫與 Zod 中介軟體
4. 把 `c.set` 變數槽改成 Props 泛型
5. 對齊響應 / 錯誤，並說明 JSX、RPC 不在核心路徑

## 應用入口

Hono 在 Node 上常見：

```typescript
import { Hono } from 'hono';
import { serve } from '@hono/node-server';

const app = new Hono();
app.get('/health', (c) => {
  return c.json({ ok: true });
});

serve({ fetch: app.fetch, port: 3000 });
```

邊緣則可能是 `export default app`。aomex 是程序內 listen：

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Hono                     | aomex                            |
| ------------------------ | -------------------------------- |
| `app.fetch` 交給執行時   | `app.listen(port)`               |
| 無強制 logger            | 必填 [`Logger`](/zh-TW/core/logger) |
| 中介軟體 `app.use('*', …)` | `WebApp.mount`                   |
| 信任代理（視執行時）     | `proxyIP`                        |

見 [Web 應用入口](/zh-TW/web/)。

## 路由：鏈式 → Router 檔案

```typescript
const app = new Hono().basePath('/api');

app.get('/users', (c) => {
  return c.json([{ id: 1, name: 'Ada' }]);
});

app.get('/users/:id', (c) => {
  return c.json({ id: c.req.param('id') });
});

app.post('/users', async (c) => {
  const body = await c.req.json<{ username: string }>();
  return c.json(body, 201);
});
```

aomex 按檔案拆，路徑與 body 進 mount：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/api/users' });

router.get('/', {
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});

router.get('/:id', {
  // [!code focus:8]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { username: ctx.body.username });
  },
});
```

| Hono                            | aomex                                            |
| ------------------------------- | ------------------------------------------------ |
| `.basePath('/api')`             | `Router({ prefix: '/api/…' })` 或外層統一 prefix |
| `app.route('/users', usersApp)` | 獨立 Router 檔案 + 各自 prefix                   |
| 鏈式 `.get().post()` 同一 path  | 分別 `router.get` / `router.post`                |
| handler `return c.json`         | `ctx.send`（不要只 `return` 資料）               |

見 [介面路由](/zh-TW/web/router)。

## 中介軟體與變數槽

Hono：

```typescript
app.use('*', async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  await next();
});

app.get('/debug', (c) => {
  return c.json({ requestId: c.get('requestId') });
});
```

aomex 用欄位名 + 泛型（不是字串鍵 `get/set`）：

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

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:3]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

```typescript
router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

全域性 mount 擴充套件了 ctx 時，入口還要 `declare module '@aomex/web'`，見 [Web 應用入口](/zh-TW/web/)。中介軟體專頁：[中介軟體](/zh-TW/core/middleware)。

`app.use('/admin/*', authMiddleware)` 對到 `Router({ prefix: '/admin', mount: […] })`，比一長串 path 模式好維護。

## 輸入校驗

Hono 常手寫或掛 `@hono/zod-validator`：

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

aomex：

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

// [!code focus:11]
router.get('/', {
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, keyword: ctx.query.keyword, items: [] });
  },
});
```

| Hono                         | aomex                                         |
| ---------------------------- | --------------------------------------------- |
| `c.req.query('page')`        | `query({ page: rule… })` → `ctx.query.page`   |
| `c.req.param('id')`          | `params({ id: rule… })` → `ctx.params.id`     |
| `await c.req.json()`         | `body({ … })` → `ctx.body`（框架解析 + 校驗） |
| `zValidator('json', schema)` | `body(schema)` / `body({ … })`                |

見 [查詢字串](/zh-TW/web/query) · [請求實體](/zh-TW/web/body) · [驗證器](/zh-TW/validators/)。

## 響應與錯誤

| Hono                | aomex                              |
| ------------------- | ---------------------------------- |
| `c.json(data)`      | `ctx.send(data)`                   |
| `c.json(data, 201)` | `ctx.send(201, data)`              |
| `c.body(null, 204)` | `ctx.send(204)`                    |
| `c.text('…', 404)`  | `ctx.throw(404, '…')`              |
| `c.notFound()`      | `ctx.throw(404, '…')` 或未匹配路由 |
| `c.redirect('/x')`  | `ctx.redirect('/x')`               |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

統一錯誤 JSON 見 [錯誤格式](/zh-TW/web/errors)。

## 鑑權、CORS、限流

登入校驗用 [`@aomex/auth`](/zh-TW/web/auth/)，不要把 Hono 自研 bearer / `c.set('user')` 那套直接搬進 mount：

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false;
      },
    }),
  },
});
```

```typescript
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});
```

其它常見能力：

- [跨域 CORS](/zh-TW/web/middleware/cors)
- [請求限速](/zh-TW/web/security/rate-limit)

不要把 Hono 專用中介軟體函式直接丟進 aomex `mount`——Context 型別不同。

## 服務層

Hono 常在模組頂層建客戶端，或用簡單 DI。遷到 aomex 後建議收進 [服務層](/zh-TW/core/service)，讓 Console / Cron 共用：

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

## JSX / RPC / 客戶端

| Hono 能力         | 在 aomex                                                             |
| ----------------- | -------------------------------------------------------------------- |
| JSX 出 HTML       | 不是核心路徑；API 用 JSON + 獨立前端                                 |
| `hc` RPC 客戶端   | 用 OpenAPI 生成客戶端，或手寫 fetch；見 [生成 OpenAPI](/zh-TW/openapi/) |
| 邊緣 Streams 特化 | 按 Node 與 aomex SSE 等能力另估；見 [SSE](/zh-TW/web/sse)               |

先把 JSON API 遷完，再決定頁面層是否保留在別的執行時。

## 接下來

1. [Web 應用入口](/zh-TW/web/) — Node 程序怎麼起
2. [介面路由](/zh-TW/web/router) — 替代鏈式 `app.get`
3. [驗證器](/zh-TW/validators/) — 替代手寫 / Zod 中介軟體
4. [中介軟體](/zh-TW/core/middleware) — Props 替代 `c.set`
5. [服務層](/zh-TW/core/service) — 可複用業務
6. [遷移指南總覽](/zh-TW/migrate/)
