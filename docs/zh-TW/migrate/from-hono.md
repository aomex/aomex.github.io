---
outline: deep
---

# 從 Hono 遷移

[Hono](https://hono.dev/) 的路由可以鏈式書寫，處理函數里用 `c.json` / `c.req` 讀寫請求。遷到 aomex 時，可以先對上這些名字：

| Hono | aomex |
| --- | --- |
| `new Hono()` + 介面卡 `serve` | `new WebApp` + `listen`（跑在 Node 程序裡） |
| `app.get(path, handler)` | `Router` + `action` |
| `c.json` / `c.text` | `ctx.send` |
| `c.req.query` / `param` / `json` | mount 上的 `query` / `params` / `body`，然後讀 `ctx.*` |
| `c.set` / `c.get` | 中介軟體把欄位掛到 ctx 上 |
| `app.route('/api', sub)` | 多個 `Router({ prefix })`，或目錄下多個檔案 |
| Zod 校驗中介軟體 | `rule` + `query()` / `body()` |

aomex 面向 Node.js。腳手架和框架都要求 Node `>=26.13.0`。它跑在 Node 程序裡，Cloudflare Workers、Deno Deploy、`Bun.serve` 那一套邊緣執行時對不上。如果你現在的 Hono 應用跑在邊緣，遷過來等於換執行時和部署方式——先確認伺服器能跑 Node，再搬路由。

終端執行 `node -v`，確認本機是 Node.js `>=26.13.0`。然後按 [快速安裝](/zh-TW/starting/installation) 建好 aomex 專案，首頁能看到 `Hello World`，Docker 保持執行。舊的 Hono 服務準備改到 Node 上部署；若必須留在邊緣執行時，這一頁的步驟無法原樣落地。腳手架已寫好 `src/web.ts` 的必填項。整倉順序見 [遷移指南總覽](/zh-TW/migrate/)。

## 先確認是 Node，再用 WebApp 起服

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

邊緣環境則可能是 `export default app`，把 `fetch` 交給平臺。aomex 是在程序裡 `listen`：

```typescript
// 僅作對照。日常請改腳手架生成的 src/web.ts。
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:5]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Hono | aomex |
| --- | --- |
| `app.fetch` 交給執行時 | `app.listen(port)`，或腳手架裡的 `app.http(...).listen(...)` |
| 沒有強制 logger | 必填 [`Logger`](/zh-TW/core/logger) |
| 中介軟體 `app.use('*', …)` | `WebApp` 的 `mount` |
| 是否信任代理（看執行時） | `proxyIP` |

`pnpm start` 後，終端出現 `HTTP server is listening`，瀏覽器開啟首頁是 `Hello World`。見 [Web 應用入口](/zh-TW/web/)。Node 版本低於 `26.13.0` 時，腳手架或依賴安裝會失敗。仍按邊緣方式 `export default` 卻沒有 `listen`，本機不會出現監聽埠。

## 鏈式路由收進 Router 檔案

Hono：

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

aomex 按檔案拆分。路徑引數和請求體放進 mount。處理函式必須 `ctx.send`，只 `return` 資料不會發出響應。

新建 `src/routers/user.router.ts`：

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

router.get('/:id', { // [!code focus:6]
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

自測（注意字首是 `/api/users`）：

```bash
curl -i http://localhost:3000/api/users
curl -i http://localhost:3000/api/users/1
curl -i http://localhost:3000/api/users/abc
curl -i -X POST http://localhost:3000/api/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

`/api/users/1` 裡的 `id` 已是 number；`abc` 為 422；合法 POST 為 201。

| Hono | aomex |
| --- | --- |
| `.basePath('/api')` | `Router({ prefix: '/api/…' })`，或每個檔案自己寫字首 |
| `app.route('/users', usersApp)` | 獨立 Router 檔案 + 各自的 prefix |
| 鏈式 `.get().post()` 同一路徑 | 分別寫 `router.get` / `router.post` |
| 處理函式 `return c.json(...)` | `ctx.send(...)` |

見 [介面路由](/zh-TW/web/router)。

## `c.set` 改成掛到 ctx 的欄位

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

aomex 用欄位名，不用字串鍵的 `get` / `set`。往 ctx 掛欄位時寫上泛型，後面的 action 才能補全。

新建 `src/middleware/request-id.md.ts`：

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

開啟 `src/web.ts`，在 `routers('./src/routers')` 前面加上 `withRequestId`：

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:3]
    routers('./src/routers'),
  ],
});
```

日常請在腳手架已有的 `mount` 數組裡插入這一項，不要刪掉 CORS、錯誤格式等。全站擴充套件了 ctx 時，保留 `declare module '@aomex/web'`。見 [Web 應用入口](/zh-TW/web/) · [中介軟體](/zh-TW/core/middleware)。

然後可以加一條除錯路由，確認欄位能讀到。新建 `src/routers/debug.router.ts`：

```typescript
// src/routers/debug.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

若編輯器不認識 `ctx.requestId`，先檢查 `src/web.ts` 是否已掛上該中介軟體，以及 `declare module` 是否還在。然後：

```bash
curl -i http://localhost:3000/debug
```

應返回帶 `requestId` 的 JSON。

`app.use('/admin/*', authMiddleware)` 對到 `Router({ prefix: '/admin', mount: […] })`，比維護一長串路徑模式更清楚。Hono 專用中介軟體不能直接放進 aomex 的 `mount`，上下文物件不是同一個。

## 手寫 query 或 Zod 換成驗證器

Hono 常手寫，或掛 `@hono/zod-validator`：

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

把使用者列表改成帶校驗。可另建 `src/routers/users-page.router.ts`，或把帶 prefix `/users` 的列表路由單獨放一個檔案，避免和前面的 `/api/users` 示例攪在一起。下面用 `/users`：

```typescript
// src/routers/users-page.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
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

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i 'http://localhost:3000/users?page=abc'
```

| Hono | aomex |
| --- | --- |
| `c.req.query('page')` | `query({ page: rule… })`，然後讀 `ctx.query.page` |
| `c.req.param('id')` | `params({ id: rule… })`，然後讀 `ctx.params.id` |
| `await c.req.json()` | `body({ … })`，然後讀 `ctx.body`（框架負責解析和校驗） |
| `zValidator('json', schema)` | `body(schema)` 或 `body({ … })` |

見 [查詢字串](/zh-TW/web/query) · [請求實體](/zh-TW/web/body) · [驗證器](/zh-TW/validators/)。

## 響應和錯誤怎麼寫

| Hono | aomex |
| --- | --- |
| `c.json(data)` | `ctx.send(data)` |
| `c.json(data, 201)` | `ctx.send(201, data)` |
| `c.body(null, 204)` | `ctx.send(204)` |
| `c.text('…', 404)` | `ctx.throw(404, '…')` |
| `c.notFound()` | `ctx.throw(404, '…')`，或交給框架處理未匹配路由 |
| `c.redirect('/x')` | `ctx.redirect('/x')` |

把按 id 取使用者寫成可驗證版本。可以放進 `src/routers/users-page.router.ts`：

```typescript
import { params, query, Router } from '@aomex/web';
import { rule } from '@aomex/common';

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

應分別得到 200、404 和 422。統一錯誤 JSON 見 [錯誤格式](/zh-TW/web/errors)。腳手架的 `src/web.ts` 通常已經掛了 formatError。

## 登入、跨域、限流

登入校驗用 [`@aomex/auth`](/zh-TW/web/auth/)。不要把 Hono 裡自研的 bearer、或 `c.set('user')` 那一套直接搬進 mount。腳手架預設會勾上 Bearer。建立時選了「無」的話：

```bash
pnpm add @aomex/auth
```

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

跨域見 [跨域 CORS](/zh-TW/web/middleware/cors)，限流見 [請求限速](/zh-TW/web/security/rate-limit)。

## 業務放進服務層

Hono 常在模組頂層建立客戶端。遷到 aomex 後，建議收進 [服務層](/zh-TW/core/service)，讓 Console / Cron 共用。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

在 `src/services/index.ts` 的 `combineServices` 裡登記：

```typescript
user: () => import('./user.service.js'),
```

路由裡：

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

若你前面已經建了 `/users` 的列表路由，把 action 改成呼叫 `services.user.findAll()` 即可，不必再新建一份衝突的 `GET /users`。

## JSX、RPC、客戶端

| Hono 能力 | 在 aomex |
| --- | --- |
| JSX 輸出 HTML | API 用 JSON，頁面交給獨立前端 |
| `hc` RPC 客戶端 | 用 OpenAPI 生成客戶端，或手寫 fetch。見 [生成 OpenAPI](/zh-TW/openapi/) |
| 邊緣 Streams 特化 | 按 Node 環境重新評估。服務端推送見 [SSE](/zh-TW/web/sse) |

先把 JSON API 遷完，再決定頁面層是否留在別的執行時。其它框架的對照見 [遷移指南總覽](/zh-TW/migrate/)。
