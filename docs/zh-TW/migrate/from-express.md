---
outline: deep
---

# 從 Express 遷移

把 Express 裡「`app.get` + `req` / `res` / `next`」的寫法對到 aomex：入口換成 `WebApp`，路由拆到 `Router` 檔案，校驗進 mount，響應用 `ctx.send`。查庫、算價等業務函式多數可以直接 `import` 進 action 或收進 [服務層](/zh-TW/core/service)。

共性心智與推薦順序見 [遷移指南總覽](/zh-TW/migrate/)。若還沒有 aomex 專案，先走 [快速安裝](/zh-TW/starting/installation)。

## 這一頁帶你做什麼

1. 用 `WebApp` 代替 `express()` + `listen`
2. 把一條 `app.get` 寫成 `src/routers` 裡的 action
3. 用 `query()` / `body()` / `params()` 換掉手寫 parse
4. 把 `(req, res, next)` 中介軟體改成 `middleware.web`
5. 用 `ctx.send` / `ctx.throw` 對齊 `res.json` / `next(err)`

## 應用入口

Express 常見是建立 `app`、掛全域性中介軟體、再 `listen`：

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

aomex 裡用 `new WebApp`。**logger、language、proxyIP 三個必填**——漏一個編譯器就會報錯。路由通過 `mount` 掛上，而不是 `app.use('/users', userRouter)` 散落呼叫：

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

| Express                     | aomex                                               | 說明                                                              |
| --------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| `express.json()`            | 路由上的 [body()](/zh-TW/web/body)                     | 按介面宣告解析；整站體積上限用 `WebApp` 的 `body.payload.maxSize` |
| `app.set('trust proxy', …)` | `proxyIP`                                           | 決定 `ctx.request.ip`；生產別用可偽造的 detect 湊合               |
| `morgan` / 自寫 access log  | [訪問日誌](/zh-TW/plugins/access-log) 等，掛進 `mount` | 順序在 `routers` 前                                               |
| 程序收到 SIGTERM 自己收尾   | 應用關停 + 服務 `onDestroy`                         | 見 [Web 應用入口](/zh-TW/web/) · [服務層](/zh-TW/core/service)          |

本地試跑：

```bash
node --import tsx/esm --watch src/web.ts
```

## 路由註冊

Express 可以把處理函式直接掛在 `app` 上，或拆 `express.Router()`：

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

aomex 約定：**一個領域一個 `*.router.ts` 檔案**，匯出 `Router`，再用 `routers('./src/routers')` 掃目錄掛上（測試時可傳例項陣列；只有 `*.router.ts` 會被掃到）：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});
```

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger、language、proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

| Express                           | aomex                                                       |
| --------------------------------- | ----------------------------------------------------------- |
| `Router({ mergeParams })`         | 路徑引數在**本條**路由的 `params()` 裡宣告                  |
| `router.route('/x').get().post()` | 分別 `router.get` / `router.post`                           |
| `app.use('/v1', v1Router)`        | `new Router({ prefix: '/v1' })` 或多個字首檔案              |
| 404 兜底中介軟體                    | 未匹配路由由框架處理；業務「找不到資源」用 `ctx.throw(404)` |

方法級與路由級 mount、文件欄位、停用路由等見 [介面路由](/zh-TW/web/router)。

## 讀請求：headers、IP、原始 query

遷中介軟體或日誌時，欄位名會對一下：

| Express                       | aomex（常見）                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------- |
| `req.method` / `req.url`      | `ctx.request.method` / 路徑相關欄位（以型別提示為準）                         |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']`                                         |
| `req.ip`                      | `ctx.request.ip`（依賴 `proxyIP`）                                            |
| `req.query`（未校驗）         | 業務輸入用掛了 `query()` 之後的 `ctx.query`；原始寬型別在 `ctx.request.query` |
| `req.params`                  | 掛了 `params()` 之後的 `ctx.params`                                           |
| `req.body`                    | 掛了 `body()` 之後的 `ctx.body`                                               |

::: warning
沒掛 `query()` / `body()` / `params()` 時，不要把 `ctx.request.*` 當已經校驗過的業務輸入——型別寬、也不會自動 400。
:::

## 輸入校驗

Express 本身不校驗。常見是手寫，或掛 Zod / celebrate / express-validator：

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

在 aomex 裡把規則掛到路由 mount；過關後型別收窄，失敗自動 **400**，**不進 action**：

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:14]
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

路徑引數同樣先驗：

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:8]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

多條列表介面共用分頁時，抽到 `src/schemas/*.schema.ts` 再 `query(listQuerySchema)`。見 [查詢字串](/zh-TW/web/query) · [請求實體](/zh-TW/web/body) · [路徑引數](/zh-TW/web/params) · [驗證器](/zh-TW/validators/)。

檔案上傳在 Express 常用 multer；aomex 用 [檔案上傳 attach](/zh-TW/web/attach)（`rule.file()`），不要再給同一條路由套一層 multer。

## 中介軟體

Express 是 `(req, res, next)`；出錯常 `next(err)`。aomex 是洋蔥模型 `(ctx, next)`：**務必 `await next()`**，業務拒絕用 `ctx.throw` / throw，不要靠 `next(err)`。

Express：

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex——往 ctx 掛欄位時用泛型宣告，後面的 action 才能補全：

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

掛到全站（放在 `routers` 前）：

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middlewares/request-id';
import { logger } from '@/services/logger.service';

const app = new WebApp({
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

一組資源要登入時，用 [`@aomex/auth`](/zh-TW/plugins/auth)（別再掛自研 JWT / 只認自定義頭的 Express 中介軟體）：

```typescript
// src/middleware/auth.ts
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
import { auth } from '@/middleware/auth.js';

export const router = new Router({
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});
```

| 掛哪兒              | 什麼時候                                        |
| ------------------- | ----------------------------------------------- |
| `WebApp.mount`      | CORS、訪問日誌、requestId、formatError          |
| `Router({ mount })` | `/admin` 整組要登入（上例）                     |
| 單條路由的 `mount`  | 本條獨有的 body/query，或 `auth.authorize(...)` |

更多層級、`.skip`、型別合併見 [中介軟體](/zh-TW/core/middleware)。策略說明見 [身份認證](/zh-TW/plugins/auth)。

::: warning
不要把 Express 中介軟體原樣 `mount: [expressCors()]` 塞進 aomex——簽名是 `req/res/next`，也沒有 Props 合併。改寫成 `middleware.web`，或在包裝函數里讀 `ctx.request`、調 `ctx.send`。官方 CORS / Helmet / 壓縮等直接裝對應 `@aomex/*` 包。
:::

## 響應與錯誤

| Express                                    | aomex                                                          |
| ------------------------------------------ | -------------------------------------------------------------- |
| `res.json(data)`                           | `ctx.send(data)`（預設 200）                                   |
| `res.status(201).json(data)`               | `ctx.send(201, data)`                                          |
| `res.sendStatus(204)`                      | `ctx.send(204)`                                                |
| `res.type('html').send(html)`              | 按 [約束響應](/zh-TW/web/response) 的能力傳送；優先明確狀態與型別 |
| `res.redirect(302, '/x')`                  | `ctx.redirect('/x')`（省略狀態碼時預設 302）                   |
| `next(err)` / `res.status(404).json(...)`  | `ctx.throw(404, '未找到')`                                     |
| 中央 `app.use((err, req, res, next) => …)` | [formatError](/zh-TW/web/errors)                                  |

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

統一錯誤 JSON 信封：把 `formatError` 掛在 `routers` **外面、靠前**。需要約束成功體並寫進 OpenAPI 時再掛 [response()](/zh-TW/web/response)。

## 非同步與錯誤傳播

Express 4 裡 async 拋錯經常要靠包裝函式或 `express-async-errors`，否則變成未處理 rejection。aomex 的 action / 中介軟體按 Promise 傳播；未捕獲會進應用錯誤處理並打到 `logger`。

| 場景                 | 建議                                           |
| -------------------- | ---------------------------------------------- |
| 資源不存在、許可權不足 | `ctx.throw(404                                 | 403, '…')` |
| 校驗失敗             | 交給 `query`/`body`/`params`，不必手寫 400     |
| 程式設計錯誤、驅動異常   | 可拋 Error，由框架記 5xx；別把堆疊返回給客戶端 |

## 靜態檔案與跨域

| Express                    | aomex                                |
| -------------------------- | ------------------------------------ |
| `express.static('public')` | [靜態檔案](/zh-TW/plugins/serve-static) |
| `cors` 包                  | [跨域 CORS](/zh-TW/plugins/cors)        |

都掛進 `WebApp.mount`（或需要的 Router），注意與 `routers` 的順序。

## 和 Console 一起遷

Express 專案裡常有 `scripts/migrate.js`、獨立的 `bin/`。aomex 可以把這些做成 [Console 指令](/zh-TW/console/)，與 Web **共用** `services` / `schemas`，避免兩套校驗與資料訪問。定時任務見 [Cron](/zh-TW/plugins/cron)。

## 接下來

1. [Web 應用入口](/zh-TW/web/) — 必填項、mount 順序、關停、body 上限
2. [介面路由](/zh-TW/web/router) — prefix、方法級 mount、docs
3. [驗證器](/zh-TW/validators/) — `rule.*` 怎麼收窄型別
4. [服務層](/zh-TW/core/service) — 把查庫從 action 挪出去
5. [身份認證](/zh-TW/plugins/auth) — 替代自研 JWT 中介軟體
6. 其它框架對照見 [遷移指南總覽](/zh-TW/migrate/)
