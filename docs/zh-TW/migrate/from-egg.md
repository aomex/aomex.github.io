---
outline: deep
---

# 從 Egg 遷移

[Egg](https://www.eggjs.org/) 以及同類約定式框架，靠目錄約定、`exports` 出來的 Controller、`config.*.js` 和框架擴充套件物件來組織應用。遷到 aomex 時，可以先對上這些名字：

| Egg | aomex |
| --- | --- |
| 框架載入 + 約定啟動 | 顯式 `new WebApp` + `listen` |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts`（路徑和處理函式寫在同一檔案） |
| `config.middleware = ['a','b']` | `WebApp` 或 `Router` 的 `mount` 陣列 |
| `ctx.service.user` | `import { services }`，再 `await services.user` |
| `ctx.body = …` | `ctx.send` |
| `app/schedule` | Console + [Cron](/zh-TW/console/cron) |
| 外掛往 `ctx` 掛能力 | `@aomex/*` 包、專案中介軟體或 Service |

先按 [快速安裝](/zh-TW/starting/installation) 建好 aomex 專案，首頁能看到 `Hello World`，Docker 保持執行。再開啟原來的 Egg 專案，先鎖定 `app/controller` 裡一個最簡單的查詢介面。腳手架已經用顯式檔案代替了 Egg 的約定啟動。先確認 `src/web.ts` 能起來，再搬 Controller。整倉順序見 [遷移指南總覽](/zh-TW/migrate/)。

## 目錄怎麼對

| Egg | aomex 建議 |
| --- | --- |
| `app.js` / 框架啟動 | `src/web.ts`、`src/cli.ts` |
| `config/config.default.js` | `WebApp` 選項 + [環境變數](/zh-TW/core/env) + `.env` |
| `app/router.js` | 各 Router 檔案裡登記路徑 |
| `app/controller/**` | `src/routers/**` |
| `app/service/**` | `src/services/**` |
| `app/middleware/**` | `src/middleware/**`，再掛進 mount |
| `app/extend/context.js` | 中介軟體往 ctx 掛欄位。全站都要的欄位才考慮擴充套件型別宣告 |
| `app/schedule/**` | Console 指令 + [Cron](/zh-TW/console/cron) |
| `agent.js` | 後臺任務走 Console 或獨立程序 |

## 用顯式入口代替 config 裡的中介軟體名單

Egg 由框架載入配置，你很少自己呼叫 `listen`：

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

aomex 要在入口顯式建立應用。腳手架的 `src/web.ts` 已經寫好必填項。你可以按需補上請求體上限，例如整站 JSON 不超過 `1mb`。開啟 `src/web.ts`，在 `new WebApp({ ... })` 裡、`mount` 旁邊加上 `body`（不要刪 logger / language / proxyIP）：

```typescript
body: {
  payload: { maxSize: '1mb' },
},
```

完整對照用的最小入口如下。日常仍以腳手架檔案為準：

```typescript
// 僅作對照。日常請改腳手架生成的 src/web.ts。
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:10]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: { maxSize: '1mb' },
  },
  mount: [withRequestId, routers('./src/routers')],
});

app.listen(Number(process.env.PORT) || 3000);
```

腳手架實際監聽的是 `configs.http_port`，預設讀環境變數 `PORT`，沒有則 `3000`。

| Egg config | aomex |
| --- | --- |
| `exports.middleware` | `mount` 陣列順序。越靠前，越先碰到請求 |
| `exports.proxy` | `proxyIP`。本地可用 `detect`，生產改 `specify` |
| `bodyParser.jsonLimit` | `body.payload.maxSize` |
| `exports.security.csrf` | 需要時再掛 [CSRF](/zh-TW/web/security/csrf) |
| `exports.cors` | [CORS](/zh-TW/web/middleware/cors)。腳手架通常已掛上 |
| `config.local.js` / `config.prod.js` | `.env` + `src/configs/`。見 [環境變數](/zh-TW/core/env) |

請求體超過 `maxSize` 時，客戶端會收到 **413**，不會進入 action。完整欄位見 [Web 應用入口](/zh-TW/web/)。改完後 `pnpm start`，首頁仍應是 `Hello World`。

## router.js 和 Controller 收成 Router 檔案

Egg 常見：

```javascript
// app/router.js
module.exports = (app) => {
  const { router, controller } = app;
  router.get('/users', controller.user.index);
  router.get('/users/:id', controller.user.show);
  router.post('/users', controller.user.create);
};
```

```javascript
// app/controller/user.js
exports.index = async (ctx) => {
  const page = Number(ctx.query.page) || 1;
  ctx.body = { page, items: await ctx.service.user.list(page) };
};

exports.show = async (ctx) => {
  const user = await ctx.service.user.find(ctx.params.id);
  if (!user) {
    ctx.throw(404, '使用者不存在');
  }
  ctx.body = user;
};

exports.create = async (ctx) => {
  const user = await ctx.service.user.create(ctx.request.body);
  ctx.status = 201;
  ctx.body = user;
};
```

aomex 把路徑和處理寫在同一檔案，不再維護「router.js 指向 controller」這張表。`routers('./src/routers')` 負責發現這些檔案。

先寫不連庫的版本，方便你馬上驗證。後面接服務層那一節再換成 Service。

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send({
      page: ctx.query.page,
      items: [{ id: 1, name: 'Ada' }],
    });
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    if (ctx.params.id !== 1) {
      return ctx.throw(404, '使用者不存在');
    }
    ctx.send({ id: 1, name: 'Ada' });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { id: 1, username: ctx.body.username });
  },
});
```

Egg 裡給 `ctx.body` 賦值就會發出響應。aomex 必須 `ctx.send`。只寫 `ctx.body = …` 不會按舊習慣生效。

自測：

```bash
curl -i "http://localhost:3000/users?page=2"
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

你應分別看到：帶 `page: 2` 的列表、使用者物件、404、422、201。

檔名必須是 `*.router.ts`，並且 `export const router = new Router(...)`。否則目錄掃描掛不上，訪問會 404。見 [介面路由](/zh-TW/web/router)。

## 中介軟體名單改成 mount 陣列

Egg：

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

exports.requestId = {
  enable: true,
};
```

aomex 把順序寫在 `mount` 裡。只對某一組 URL 生效的邏輯，不要塞進全站。

先做 requestId。新建 `src/middleware/request-id.md.ts`：

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

開啟 `src/web.ts`，在現有 `mount` 裡、`routers('./src/routers')` 前面加上 `withRequestId`。最小對照：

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

僅 `/admin` 需要登入時，用 [`@aomex/auth`](/zh-TW/web/auth/)。不要把 Egg 配置裡的 `auth` 這個名字原樣寫進 mount。腳手架預設會勾上 Bearer。建立時選了「無」的話：

```bash
pnpm add @aomex/auth
```

先用開發令牌，方便 curl：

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

Egg 的 `match` / `ignore` 可以改成：拆開公開 Router 和私有 Router；或給中介軟體加 `.skip(...)`。skip 隻影響這次請求執不執行，不會把「已登入」從型別裡拿掉。requestId、審計這類非登入中介軟體繼續用普通中介軟體，見 [中介軟體](/zh-TW/core/middleware)。策略說明見 [身份認證](/zh-TW/web/auth/)。

## `ctx.service` 改成服務層

Egg 的 service 按約定放在 `app/service`，執行時掛到 `ctx.service`：

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

aomex 沒有掛在 ctx 上的 `service` 屬性。你要顯式 `import { services }`。

新建 `src/services/user.service.ts`：

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async list(page: number) {
    return [{ id: 1, name: 'Ada', page }];
  }

  async find(id: number) {
    if (id === 1) {
      return { id, name: 'Ada' };
    }
    return null;
  }

  async create(input: { username: string }) {
    return { id: 1, ...input };
  }
}
```

開啟 `src/services/index.ts`，保留原有鍵，並加上：

```typescript
user: () => import('./user.service.js'),
```

把 `src/routers/user.router.ts` 整檔案換成走服務層的版本：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    const items = await services.user.list(ctx.query.page);
    ctx.send({ page: ctx.query.page, items });
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.find(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '使用者不存在');
    }
    ctx.send(user);
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    const user = await services.user.create(ctx.body);
    ctx.send(201, user);
  },
});
```

再跑一遍上一節的 curl，結果應與剛才相同。從外面呼叫 `services.user` 的方法時一律 `await`。生命週期見 [服務層](/zh-TW/core/service)。繼續寫 `ctx.service.user` 會得到型別錯誤或執行失敗。自己 `new UserService()` 而不登記，關停時框架管不到這份例項。

## 校驗不要再寫在 Controller 裡

Egg 裡常在 controller 手寫，或使用校驗外掛：

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

aomex 把規則放進 mount，失敗自動 422。前面路由檔案裡的 `query()` / `params()` / `body()` 已經是這種寫法。多處複用時抽到 `src/schemas/*.schema.ts`：

```typescript
// src/schemas/user.schema.ts
import { rule, schema } from '@aomex/common';

export const listUsersSchema = schema({
  page: rule.int().min(1).default(1),
  keyword: rule.string().optional(),
});
```

路由上改為：

```typescript
mount: [query(listUsersSchema)],
```

見 [驗證器](/zh-TW/validators/) · [schema](/zh-TW/validators/schema)。

## 響應和錯誤怎麼對

| Egg | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)` |
| `ctx.throw(404)` | `ctx.throw(404, '…')` |
| `ctx.redirect` | `ctx.redirect` |
| 統一錯誤中介軟體 | [formatError](/zh-TW/web/errors) |

腳手架的 `src/web.ts` 通常已經掛了 formatError。有它時，`ctx.throw` 的對外正文會變成 JSON。

## 外掛、擴充套件與定時任務

| Egg | aomex |
| --- | --- |
| 外掛把能力掛到 `ctx` / `app` | `@aomex/*`、專案中介軟體，或 Service |
| `app/extend/helper.js` | 普通工具函式，直接 `import`，不必掛到 ctx |
| `app/extend/context.js` | 優先用中介軟體往 ctx 掛欄位 |
| `app/schedule` | [Cron](/zh-TW/console/cron) 掛在 Console |
| `egg-scripts` / 叢集 | [多程序與擴容](/zh-TW/advanced/cluster) |

指令和 HTTP 可以共用同一份 `services`。遷移指令碼、刷快取很適合做成 [Console 指令](/zh-TW/console/)。HTTP 遷完後，另開終端執行 `pnpm aomex hello` 確認指令入口可用。其它框架的對照見 [遷移指南總覽](/zh-TW/migrate/)。
