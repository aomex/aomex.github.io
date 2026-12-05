---
outline: deep
---

# 從 Koa 遷移

Koa 的洋蔥中介軟體和 `ctx` 與 aomex 最接近：你已經習慣 `await next()`。遷過來時重點不是「再學一套 ctx」，而是——

- 響應用 `ctx.send`，不要再 `ctx.body = …`
- 校驗進路由 mount，不要在 action 裡 `Number(ctx.query.page)`
- 往 ctx 掛欄位時寫上 `middleware.web<{ … }>` 泛型，型別才會流向 action
- 用 `routers('./src/routers')` 按檔案掛路由，代替手寫 `app.use(router.routes())` 清單

共性心智見 [遷移指南總覽](/zh-TW/migrate/)。若還沒有 aomex 專案，先走 [快速安裝](/zh-TW/starting/installation)。

## 這一頁帶你做什麼

1. 把 `new Koa()` 換成帶必填項的 `WebApp`
2. 把 `@koa/router` 遷成 aomex `Router` + 目錄掃描
3. 對照中介軟體掛載層級與 Props 型別
4. 用 `query` / `body` / `params` 換掉手寫 parse
5. 對齊 `ctx.throw` / 響應寫法，並處理全域性錯誤信封

## 應用入口

Koa：

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

aomex：

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' }, // 本地；生产常用 mode: 'specify'
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Koa                           | aomex                                 | 說明                                                                         |
| ----------------------------- | ------------------------------------- | ---------------------------------------------------------------------------- |
| `app.proxy = true`            | `proxyIP`                             | `detect` 方便本地；生產按反代層數用 `specify` + `header` + `hops`            |
| `koa-bodyparser` / `koa-body` | 路由 [body()](/zh-TW/web/body)           | 按介面宣告；整站上限 `body.payload.maxSize`                                  |
| `app.on('error', …)`          | `app.on('error')` + 預設打到 `logger` | 改對外錯誤 JSON 用 [formatError](/zh-TW/web/errors)，別隻在 error 事件裡改 body |
| 自管 SIGTERM                  | 應用關停鏈路                          | 見 [Web 應用入口](/zh-TW/web/)                                                  |

`language` 管的是校驗失敗等**框架文案**，不是業務 i18n——業務詞條見 [業務國際化](/zh-TW/advanced/i18n)。

## 路由註冊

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

aomex——每個檔案匯出一個 `Router`，響應必須 `ctx.send`：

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

router.get('/:id', {
  // [!code focus:8]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

掛到應用：

```typescript
mount: [routers('./src/routers')],
```

| `@koa/router`                                     | aomex                                    |
| ------------------------------------------------- | ---------------------------------------- |
| `prefix` 選項                                     | `Router({ prefix })`                     |
| `router.use(middleware)`                          | `Router({ mount: [...] })`               |
| 單條 `router.get(path, mw1, mw2, handler)`        | 物件形式：`mount: [mw1, mw2]` + `action` |
| `allowedMethods()`                                | 未允許的方法由框架處理；不必單獨掛一層   |
| 多路由 `app.use(a.routes()); app.use(b.routes())` | 目錄掃描，或 `routers([a, b])`           |

細則見 [介面路由](/zh-TW/web/router)。

## 中介軟體：很像，型別要宣告

簽名仍是 `(ctx, next)`，記得 `await next()`。和 Koa 最大的工程差異是：**Props 泛型**——只賦值不寫泛型，執行時有欄位，TypeScript 當它不存在。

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

掛載層級與 Koa 對照：

| Koa                             | aomex                           |
| ------------------------------- | ------------------------------- |
| `app.use(...)`                  | `WebApp.mount`                  |
| `router.use(...)`               | `Router({ mount: [...] })`      |
| `router.get(path, mw, handler)` | 該路由物件的 `mount` + `action` |

全站示例：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middlewares/request-id';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(),
    withRequestId,
    routers('./src/routers'),
  ],
});
```

全域性 mount 往 ctx 掛了欄位時，還要在入口寫 `declare module '@aomex/web'`，全站型別才能看見——見 [Web 應用入口](/zh-TW/web/) 的提示。中介軟體專頁：[中介軟體](/zh-TW/core/middleware)。

::: tip
若你已有「只讀 header、寫 log、不賦 `ctx.body`」的 Koa 中介軟體，遷邏輯時往往只改：讀欄位名（`ctx.request.headers`）+ 匯出為 `middleware.web`。真正費事的是把散落在 action 裡的校驗收進 `rule`。
:::

## 輸入校驗：別再在 action 裡 parse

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

改成 mount 上的驗證器：

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:12]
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

這時 `ctx.query.page` 是 number；`default(1)` 讓預設時型別上仍是必填 number。沒掛 `query()` 時只有較寬的 `ctx.request.query`，別當可信輸入。

| 需求        | 文件                            |
| ----------- | ------------------------------- |
| 查詢串      | [查詢字串](/zh-TW/web/query)     |
| JSON / 表單 | [請求實體](/zh-TW/web/body)        |
| `:id`       | [路徑引數](/zh-TW/web/params)      |
| 上傳        | [檔案上傳](/zh-TW/web/attach)      |
| 複用欄位表  | [schema](/zh-TW/validators/schema) |

## 響應與錯誤

| Koa                                 | aomex                                       |
| ----------------------------------- | ------------------------------------------- |
| `ctx.body = data`                   | `ctx.send(data)`                            |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)`                       |
| `ctx.status = 204`                  | `ctx.send(204)`                             |
| `ctx.throw(404, 'msg')`             | `ctx.throw(404, 'msg')`（保持）             |
| `ctx.redirect('/x')`                | `ctx.redirect('/x')`                        |
| `ctx.set('X-Foo', '1')`             | 按響應 API / 中介軟體設定頭（以型別提示為準） |
| `app.on('error')` 裡拼 JSON         | 優先 [formatError](/zh-TW/web/errors)          |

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

::: warning
只寫 `ctx.body = …` 在 aomex **不會**按你在 Koa 裡的習慣出站。統一改成 `ctx.send` / `ctx.throw` / `ctx.redirect`，型別與 OpenAPI 才能跟上。
:::

成功體形狀要進文件時用 [response()](/zh-TW/web/response)；整站套 `{ code, data }` 用 [envelope](/zh-TW/web/envelope)。

## 狀態與會話、鑑權

Koa 裡 `koa-session`、自研 JWT 中介軟體，對到 [`@aomex/auth`](/zh-TW/plugins/auth)（Bearer / Session / JWT / API Key），不要繼續 `app.use` 一套手寫驗 token：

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

CORS、壓縮、Helmet、限流等用對應 `@aomex/*` 包，掛法與 Koa `app.use(cors())` 類似，但例項來自 aomex 包而不是隨意 `npm` 的 Koa 中介軟體。

## 服務層

Koa 專案常把資料訪問直接寫在路由檔案或 `ctx.state`。遷到 aomex 後，建議收進 `Service` + `combineServices`，讓 Console / Cron 也能 `await services.user.find`：

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    // [!code focus:3]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

見 [服務層](/zh-TW/core/service)。

## 接下來

1. [Web 應用入口](/zh-TW/web/) — logger / language / proxyIP / 關停
2. [介面路由](/zh-TW/web/router) — 方法級與路由級 mount
3. [驗證器](/zh-TW/validators/) — 替代手寫 parse
4. [中介軟體](/zh-TW/core/middleware) — Props、skip、dependsOn
5. [服務層](/zh-TW/core/service) — 與 Web / Console 共用
6. [遷移指南總覽](/zh-TW/migrate/)
