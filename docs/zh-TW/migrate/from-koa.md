---
outline: deep
---

# 從 Koa 遷移

[Koa](https://koajs.com/) 用洋蔥中介軟體和 `ctx` 處理 HTTP。你如果已經習慣 `await next()`，中介軟體這一層會覺得眼熟。遷到 aomex 時，響應改成 `ctx.send`。校驗放進路由的 mount。往 ctx 掛欄位時寫上泛型。路由用 `routers('./src/routers')` 按檔案掛上，代替手寫 `app.use(router.routes())` 清單。

先按 [快速安裝](/zh-TW/starting/installation) 建好 aomex 專案，確認首頁是 `Hello World`，Docker 保持執行。再開啟原來的 Koa 專案，先挑一條不用登入的 GET。腳手架已寫好 `src/web.ts` 的 logger、language、proxyIP，先不要刪。整倉順序見 [遷移指南總覽](/zh-TW/migrate/)。

## 應用入口對上 WebApp

Koa：

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

aomex 腳手架生成的 `src/web.ts` 已經包含下面這些必填項。遷的時候先確認 `mount` 末尾有 `routers('./src/routers')`：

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

| Koa | aomex | 說明 |
| --- | --- | --- |
| `app.proxy = true` | `proxyIP` | `detect` 方便本地。生產按反向代理層數用 `specify`，並寫明 `header` 和 `hops` |
| `koa-bodyparser` / `koa-body` | 路由上的 [body()](/zh-TW/web/body) | 按介面宣告。整站上限用 `body.payload.maxSize` |
| `app.on('error', …)` | 預設把未處理錯誤打到 `logger` | 改對外錯誤 JSON 用 [formatError](/zh-TW/web/errors)，不要只在 error 事件裡改響應體 |
| 自己處理 SIGTERM | 應用關停鏈路 | 見 [Web 應用入口](/zh-TW/web/) |

`language` 管校驗失敗等框架提示，業務多語言見 [業務國際化](/zh-TW/advanced/i18n)。`pnpm start` 後首頁仍是 `Hello World`，說明入口還能起來。

## `@koa/router` 收成 Router 檔案

`@koa/router`：

```typescript
import Router from '@koa/router';

const router = new Router({ prefix: '/users' });

router.get('/', async (ctx) => {
  ctx.body = [{ id: 1, name: 'Ada' }];
});

router.get('/:id', async (ctx) => {
  ctx.body = { id: ctx.params.id };
});

app.use(router.routes()).use(router.allowedMethods());
```

aomex 裡每個檔案匯出一個 `Router`，響應必須 `ctx.send`。路徑引數要先用 `params()` 檢查。

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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
```

確認 `src/web.ts` 裡已有：

```typescript
mount: [routers('./src/routers')],
```

自測：

```bash
curl -i http://localhost:3000/users
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/abc
```

前兩條應是 200 JSON；`/users/abc` 應是 422。

| `@koa/router` | aomex |
| --- | --- |
| `prefix` 選項 | `Router({ prefix })` |
| `router.use(middleware)` | `Router({ mount: [...] })` |
| 單條 `router.get(path, mw1, mw2, handler)` | 物件形式：`mount: [mw1, mw2]` + `action` |
| `allowedMethods()` | 不允許的方法由框架處理，不必再掛一層 |
| 多份 `app.use(a.routes())` | 目錄掃描，或測試時 `routers([a, b])` |

只寫 `ctx.body = …` 在 aomex 不會按 Koa 的習慣把響應發出去。一律改成 `ctx.send` / `ctx.throw` / `ctx.redirect`。細則見 [介面路由](/zh-TW/web/router)。

## 中介軟體簽名像，型別要宣告

簽名仍是 `(ctx, next)`，記得 `await next()`。和 Koa 最大的差別是：只給 ctx 賦值、不寫泛型時，執行時有這個欄位，TypeScript 仍當它不存在。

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

| Koa | aomex |
| --- | --- |
| `app.use(...)` | `WebApp` 的 `mount` |
| `router.use(...)` | `Router({ mount: [...] })` |
| `router.get(path, mw, handler)` | 該路由物件的 `mount` + `action` |

開啟 `src/web.ts`，在 `routers('./src/routers')` 前面加上 `withRequestId`，並補上 import。不要刪掉腳手架已有項。最小對照：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:4]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

全站 mount 往 ctx 掛了欄位時，`src/web.ts` 裡要保留 `declare module '@aomex/web'`。見 [Web 應用入口](/zh-TW/web/)。中介軟體專頁：[中介軟體](/zh-TW/core/middleware)。

如果你已有「只讀 header、寫日誌、不改響應體」的 Koa 中介軟體，遷的時候通常改兩處：讀欄位改成 `ctx.request.headers`，並匯出為 aomex 中介軟體。真正費事的是把散落在 action 裡的校驗收進 `rule`。Koa 中介軟體不能原樣塞進 aomex 的 `mount`。官方 CORS、壓縮、Helmet、限流請用對應 `@aomex/*` 包。

## 引數不要再在 action 裡解析

Koa 裡常見：

```typescript
router.get('/', async (ctx) => {
  const page = Number(ctx.query.page) || 1;
  ctx.body = { page, items: [] };
});

router.post('/', async (ctx) => {
  const body = ctx.request.body as { username?: string };
  if (!body.username || body.username.length < 2) {
    ctx.throw(400, 'username invalid');
  }
  ctx.body = { username: body.username };
  ctx.status = 201;
});
```

改成 mount 上的驗證器。把 `src/routers/user.router.ts` 裡的列表和建立改成：

```typescript
// 把這些 import 補進 src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

router.get('/', { // [!code focus:12]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, keyword } = ctx.query;
    ctx.send({ page, keyword, items: [] });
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

自測：

```bash
curl -i "http://localhost:3000/users?page=2"
curl -i "http://localhost:3000/users?page=0"
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

`default(1)` 讓沒傳 page 時型別上仍是必填的 number。沒掛 `query()` 時只有較寬的 `ctx.request.query`，不要當可信輸入。`page=0` 應得到 422。查詢串見 [查詢字串](/zh-TW/web/query)，JSON / 表單見 [請求實體](/zh-TW/web/body)，`:id` 見 [路徑引數](/zh-TW/web/params)，上傳見 [檔案上傳](/zh-TW/web/attach)，複用欄位表見 [schema](/zh-TW/validators/schema)。

## 響應和錯誤怎麼對

| Koa | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)` |
| `ctx.status = 204` | `ctx.send(204)` |
| `ctx.throw(404, 'msg')` | `ctx.throw(404, 'msg')`（保持） |
| `ctx.redirect('/x')` | `ctx.redirect('/x')` |
| `ctx.set('X-Foo', '1')` | 用 `ctx.response.setHeader(...)`（以編輯器型別提示為準） |
| `app.on('error')` 裡拼 JSON | 優先 [formatError](/zh-TW/web/errors) |

把按 id 取使用者寫成可貼上版本。將下面內容合併進 `src/routers/user.router.ts`，替換原來的 `GET /:id`：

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

應分別得到 200、404 和 422。成功體形狀要進文件時用 [response()](/zh-TW/web/response)。整站套一層 `{ code, data }` 用 [envelope](/zh-TW/web/envelope)。

## 登入改掛 `@aomex/auth`

Koa 裡的 `koa-session`、自研 JWT 中介軟體，對到 [`@aomex/auth`](/zh-TW/web/auth/)（Bearer / Session / JWT / API Key）。腳手架預設會勾上 Bearer。建立時選了「無」的話：

```bash
pnpm add @aomex/auth
```

為了立刻驗證，下面先認開發令牌 `dev-token`。接上使用者表後再改 `onLoaded`。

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

應分別得到 401 和 200。策略細節見 [身份認證](/zh-TW/web/auth/)。

## 查庫收進服務層

Koa 專案常把資料訪問直接寫在路由檔案或 `ctx.state` 裡。遷到 aomex 後，建議收進 Service，再用 `combineServices` 登記，這樣 Console / Cron 也能呼叫同一套方法。

先放一個不連資料庫的示例，方便你跑通。新建 `src/services/user.service.ts`：

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

開啟 `src/services/index.ts`，在已有的 `combineServices({ ... })` 裡增加一行（保留原來的鍵，不要刪 `passport` 等）：

```typescript
user: () => import('./user.service.js'),
```

然後改路由：

```typescript
// src/routers/user.router.ts 的 GET /
import { services } from '@/services';

router.get('/', {
  action: async (ctx) => { // [!code focus:4]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

瀏覽器再開啟 `/users`，應看到使用者陣列。見 [服務層](/zh-TW/core/service)。自己 `new UserService()` 而不登記的話，關停時框架管不到這份例項。正式程式碼裡的懶載入工廠保持 `() => import('./user.service.js')` 這種寫法。其它框架的對照見 [遷移指南總覽](/zh-TW/migrate/)。
