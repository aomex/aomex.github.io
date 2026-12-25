---
outline: deep
---

# 從 Express 遷移

[Express](https://expressjs.com/) 是常見的 Node.js HTTP 框架：你用 `app.get` 登記路徑，在 `(req, res, next)` 裡讀請求、寫響應。這一頁把這種寫法對到 aomex：入口換成 `WebApp`，路由拆到 `Router` 檔案，校驗放進 mount，響應用 `ctx.send`。查庫、算價等業務函式多數可以直接在 action 裡呼叫，或收進 [服務層](/zh-TW/core/service)。

整倉怎麼排順序，見 [遷移指南總覽](/zh-TW/migrate/)。

先按 [快速安裝](/zh-TW/starting/installation) 建好 aomex 專案，確認 `http://localhost:3000` 能看到 `Hello World`，Docker 保持執行。再開啟原來的 Express 專案，挑一條最簡單的 GET 當第一刀。腳手架已經寫好 `src/web.ts` 裡的 logger、language、proxyIP。遷的過程中先不要刪這三項——漏一項，TypeScript 會報錯，服務也起不來。

## 應用入口對上 WebApp

Express 常見寫法是建立 `app`、掛全域性中介軟體、再 `listen`：

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

aomex 裡用 `new WebApp`。**logger、language、proxyIP 三個必填**。路由通過 `mount` 掛上，而不是到處呼叫 `app.use('/users', userRouter)`。

開啟腳手架生成的 `src/web.ts`，你會看到類似結構（中介軟體多少取決於你建立時的選項）。遷路由時，先確認最後有這一項：

```typescript
mount: [routers('./src/routers')],
```

下面是一份最小可對照的入口，方便你看清三件必填項。腳手架檔案比這更完整，日常以腳手架檔案為準，不要整檔案覆蓋掉已掛好的 CORS、錯誤格式等中介軟體。

```typescript
// 僅作對照。日常請改腳手架生成的 src/web.ts，不要用這份覆蓋它。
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

| Express | aomex | 說明 |
| --- | --- | --- |
| `express.json()` | 路由上的 [body()](/zh-TW/web/body) | 按介面宣告解析。整站體積上限用 `WebApp` 的 `body.payload.maxSize` |
| `app.set('trust proxy', …)` | `proxyIP` | 決定 `ctx.request.ip`。本地可用 `detect`；生產按反向代理層數改成 `specify` |
| `morgan` / 自寫訪問日誌 | [訪問日誌](/zh-TW/web/middleware/access-log) | 掛進 `mount`，順序放在 `routers` 前面 |
| 程序收到 SIGTERM 自己收尾 | 應用關停 + 服務釋放 | 見 [Web 應用入口](/zh-TW/web/) · [服務層](/zh-TW/core/service) |

`language` 管的是校驗失敗等框架提示文案，頁面上的業務多語言見 [業務國際化](/zh-TW/advanced/i18n)。`proxyIP: { mode: 'detect' }` 方便本地。生產環境如果前面有 Nginx，繼續用 detect 時，客戶端可以偽造轉發頭，日誌和風控裡的 IP 會不準。生產寫法見 [Web 應用入口](/zh-TW/web/)。保持 `pnpm start` 執行，瀏覽器仍能開啟首頁的 `Hello World`，說明入口沒壞。

## 把一條 GET 寫成 Router 檔案

Express 可以把處理函式直接掛在 `app` 上，或拆 `express.Router()`：

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

aomex 約定一個領域一個 `*.router.ts` 檔案，匯出名為 `router` 的 Router。`routers('./src/routers')` 會掃描這個目錄。檔名不對、或沒有匯出 Router 時，這條路徑不會出現。

新建 `src/routers/user.router.ts`，貼進：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});
```

`prefix: '/users'` 相當於 Express 的 `app.use('/users', users)`。檔案裡的 `'/'` 最終路徑就是 `/users`。

如果 `pnpm start` 正在跑，儲存後一般會過載。瀏覽器開啟 [http://localhost:3000/users](http://localhost:3000/users)，應看到：

```json
[{ "id": 1, "name": "Ada" }]
```

也可用：

```bash
curl -i http://localhost:3000/users
```

| Express | aomex |
| --- | --- |
| `Router({ mergeParams: true })` | 路徑引數在本條路由的 `params()` 裡宣告 |
| `router.route('/x').get().post()` | 分別寫 `router.get` / `router.post` |
| `app.use('/v1', v1Router)` | `new Router({ prefix: '/v1' })`，或多個帶字首的檔案 |
| 404 兜底中介軟體 | 未匹配的路徑由框架處理。業務上「找不到這條資料」用 `ctx.throw(404, '…')` |

寫成 `export const users = new Router()` 時，掃描時認不到，訪問 `/users` 會 404。漏寫 `ctx.send`，客戶端拿不到 JSON。方法級與路由級 mount、文件欄位、臨時關掉某條路由，見 [介面路由](/zh-TW/web/router)。

## 請求欄位在 ctx 的哪一側

遷中介軟體或日誌時，按這張表找欄位：

| Express | aomex |
| --- | --- |
| `req.method` / `req.url` | `ctx.request.method` / `ctx.request.url` |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']` |
| `req.ip` | `ctx.request.ip`（受 `proxyIP` 影響） |
| `req.query`（未校驗） | 業務輸入用掛了 `query()` 之後的 `ctx.query`。原始值在 `ctx.request.query` |
| `req.params` | 掛了 `params()` 之後的 `ctx.params` |
| `req.body` | 掛了 `body()` 之後的 `ctx.body` |

沒掛 `query()` / `body()` / `params()` 時，不要把 `ctx.request.*` 當成已經檢查過的業務輸入。那些值型別很寬，也不會自動返回 422。

## 手寫解析換成路由上的校驗

Express 本身不校驗。常見是手寫，或再掛別的校驗庫：

```typescript
app.get('/users', async (req, res) => {
  const page = Number(req.query.page) || 1;
  const size = Math.min(Number(req.query.size) || 10, 50);
  res.json({ page, size, items: [] });
});

app.post('/users', async (req, res) => {
  const username = String(req.body?.username ?? '');
  if (username.length < 2) {
    res.status(400).json({ message: 'username invalid' });
    return;
  }
  res.status(201).json({ username });
});
```

在 aomex 裡把規則掛到路由的 mount。檢查通過後型別會收窄；失敗自動 **422**，不會進入 action。

把 `src/routers/user.router.ts` 整檔案換成：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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

router.post('/', {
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

自測：

```bash
curl -i 'http://localhost:3000/users'
curl -i 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=abc'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a"}'
```

不帶引數時 `page` 為 `1`；`page=abc` 為 422；合法 POST 為 201；使用者名稱太短為 422。

路徑引數同樣先檢查。把下面這段追加進同一個路由檔案：

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

同時在檔案頂部的 import 里加上 `params`：

```typescript
import { body, params, query, Router } from '@aomex/web';
```

訪問 `/users/1` 應返回 `{"id":1}`；訪問 `/users/abc` 應是 422。

多條列表介面共用分頁時，抽到 `src/schemas/*.schema.ts` 再 `query(listQuerySchema)`。見 [查詢字串](/zh-TW/web/query) · [請求實體](/zh-TW/web/body) · [路徑引數](/zh-TW/web/params) · [驗證器](/zh-TW/validators/)。檔案上傳在 Express 裡常用 multer；aomex 用 [檔案上傳 attach](/zh-TW/web/attach)（`rule.file()`）。不要給同一條路由再套一層 multer。

## Express 中介軟體改成 `(ctx, next)`

Express 中介軟體是 `(req, res, next)`，出錯常呼叫 `next(err)`。aomex 是 `(ctx, next)`：後面的邏輯要繼續跑時，必須 `await next()`。業務拒絕用 `ctx.throw`，不要再走 `next(err)`。

Express：

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex：往 ctx 掛欄位時，用泛型宣告欄位名和型別，後面的 action 才能補全。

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

掛到全站時，開啟 `src/web.ts`，在現有 `mount` 數組裡、`routers('./src/routers')` 前面加上 `withRequestId`。不要刪掉腳手架已有的其它項。完整最小對照如下：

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

全站掛上、並且往 ctx 加了欄位之後，還要在 `src/web.ts` 保留腳手架裡的 `declare module '@aomex/web'`，否則執行時有 `ctx.requestId`，編輯器卻不認識。見 [Web 應用入口](/zh-TW/web/)。

一組資源要登入時，用 [`@aomex/auth`](/zh-TW/web/auth/)。不要繼續掛自研 JWT、或只認自定義頭的 Express 中介軟體。腳手架預設會勾上 Bearer，這時 `@aomex/auth` 已經裝好。建立時選了「無」的話，在專案根目錄執行：

```bash
pnpm add @aomex/auth
```

為了你能立刻用 curl 驗證，下面的 `onLoaded` 先認一個寫死的開發令牌。接上真實使用者表後，再改成查庫。

如果 `src/middleware/auth.md.ts` 已存在，按下面內容改；不存在就新建：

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

新建 `src/routers/admin.router.ts`：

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

自測：

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
```

第一條應是 401，第二條應是 200，並帶回使用者物件。

| 掛哪兒 | 什麼時候 |
| --- | --- |
| `WebApp` 的 `mount` | CORS、訪問日誌、requestId、formatError |
| `Router({ mount })` | `/admin` 整組要登入（上例） |
| 單條路由的 `mount` | 本條獨有的 body / query，或 `auth.authorize(...)` |

不要把 Express 中介軟體原樣寫進 aomex 的 `mount`。簽名是 `req/res/next`，型別也不會合並。改寫成 aomex 中介軟體，或在包裝函數里讀 `ctx.request`、調 `ctx.send`。官方 CORS / Helmet / 壓縮等直接裝對應 `@aomex/*` 包。更多層級見 [中介軟體](/zh-TW/core/middleware)。策略說明見 [身份認證](/zh-TW/web/auth/)。

## 響應和錯誤怎麼寫

| Express | aomex |
| --- | --- |
| `res.json(data)` | `ctx.send(data)`（預設 200） |
| `res.status(201).json(data)` | `ctx.send(201, data)` |
| `res.sendStatus(204)` | `ctx.send(204)` |
| `res.redirect(302, '/x')` | `ctx.redirect('/x')`（省略狀態碼時預設 302） |
| `next(err)` / `res.status(404).json(...)` | `ctx.throw(404, '未找到')` |
| 中央 `app.use((err, req, res, next) => …)` | [formatError](/zh-TW/web/errors) |

把「按 id 取使用者」寫成可貼上版本。將下面函式和路由合併進 `src/routers/user.router.ts`（若已有 `GET /:id`，用這一段替換）：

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

應分別得到 200、404 和 422。腳手架的 `src/web.ts` 通常已經掛了 `formatError`（匯出名叫 `globalErrorRewrite`）。有它時，錯誤會變成 JSON；沒有時，預設是純文本。統一信封的寫法見 [錯誤格式](/zh-TW/web/errors)。需要約束成功體並寫進 OpenAPI 時，再掛 [response()](/zh-TW/web/response)。

非同步函數里丟擲的錯誤，aomex 會按 Promise 傳下去；沒接住的會記到 `logger`。資源不存在、許可權不足用 `ctx.throw`。校驗失敗交給 `query` / `body` / `params`，不必手寫 422。程式設計錯誤可以拋 `Error`，框架會記成 5xx，但不要把堆疊返回給客戶端。

## 靜態檔案、跨域，以及 Console

| Express | aomex |
| --- | --- |
| `express.static('public')` | [靜態檔案](/zh-TW/web/middleware/serve-static) |
| `cors` 包 | [跨域 CORS](/zh-TW/web/middleware/cors) |

腳手架通常已經掛了 CORS。都放進 `WebApp` 的 `mount`（或需要的 Router），並放在 `routers` 前面。

Express 專案裡常有 `scripts/migrate.js`、獨立的 `bin/`。aomex 可以把這些做成 [Console 指令](/zh-TW/console/)，與 Web 共用 `services` / `schemas`。定時任務見 [Cron](/zh-TW/console/cron)。HTTP 遷完後，可以另開終端執行 `pnpm aomex hello`，確認指令入口也還在。其它框架的對照見 [遷移指南總覽](/zh-TW/migrate/)。
