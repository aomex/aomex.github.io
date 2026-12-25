---
outline: deep
---

# 從 Egg 遷移

Egg（及同類約定式企業框架）靠目錄約定、`exports` Controller、`config.*.js` 和框架擴充套件物件組織應用。遷到 aomex 時：

| Egg                                | aomex                                             |
| ---------------------------------- | ------------------------------------------------- |
| 框架載入 + 約定啟動                | 顯式 `new WebApp` + `listen`                      |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts`（路徑與 action 同文件） |
| `config.middleware = ['a','b']`    | `WebApp.mount` / `Router.mount` 陣列              |
| `ctx.service.user`                 | `import { services }` + `await services.user`     |
| `ctx.body = …`                     | `ctx.send`                                        |
| `app/schedule`                     | Console + [Cron](/zh-TW/console/cron)                |
| Egg 外掛往 `ctx` 掛能力            | `@aomex/*` 包、專案中介軟體或 Service               |

共性心智見 [遷移指南總覽](/zh-TW/migrate/)。若還沒有 aomex 專案，先走 [快速安裝](/zh-TW/starting/installation)。

## 這一頁帶你做什麼

1. 用顯式入口代替約定啟動與 `config` 中介軟體名單
2. 把 `router.js` + Controller 收成 Router 檔案
3. 用 `combineServices` 替代 `ctx.service`
4. 把校驗與 `ctx.body` 對齊到 mount / `ctx.send`
5. 對照外掛、定時任務與多程序

## 目錄怎麼對

| Egg                        | aomex 建議                                              |
| -------------------------- | ------------------------------------------------------- |
| `app.js` / 框架啟動        | `src/web.ts`、`src/cli.ts`                              |
| `config/config.default.js` | `WebApp` 選項 + [環境變數](/zh-TW/core/env) + `.env`       |
| `app/router.js`            | 各 Router 檔案內的路徑註冊                              |
| `app/controller/**`        | `src/routers/**`                                        |
| `app/service/**`           | `src/services/**`                                       |
| `app/middleware/**`        | `src/middleware/**`，再掛進 mount                      |
| `app/extend/context.js`    | `middleware.web<{…}>` 或 declare module（慎用全域性擴充套件） |
| `app/schedule/**`          | Console commander + [Cron](/zh-TW/console/cron)            |
| `agent.js`                 | 一般不需要；後臺任務走 Console / 獨立程序               |

## 應用入口與配置

Egg 由框架載入配置，你很少自己 `listen`：

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

aomex 要在入口顯式建立應用：

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:10]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' }, // 生产按反代用 specify
  body: {
    payload: { maxSize: '1mb' },
  },
  mount: [withRequestId, routers('./src/routers')],
});

app.listen(Number(process.env.PORT) || 3000);
```

| Egg config                           | aomex                                              |
| ------------------------------------ | -------------------------------------------------- |
| `exports.middleware`                 | `mount` 陣列順序（靠前更外層）                     |
| `exports.proxy`                      | `proxyIP`                                          |
| `bodyParser.jsonLimit`               | `body.payload.maxSize`                             |
| `exports.security.csrf`              | [CSRF](/zh-TW/web/security/csrf) 等包，按需掛 mount        |
| `exports.cors`                       | [CORS](/zh-TW/web/middleware/cors)                           |
| `config.local.js` / `config.prod.js` | `.env` + 程式碼裡讀 env；見 [環境變數](/zh-TW/core/env) |

完整欄位見 [Web 應用入口](/zh-TW/web/)。

## 路由：router + Controller → Router 檔案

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
    ctx.throw(404, '用户不存在');
  }
  ctx.body = user;
};

exports.create = async (ctx) => {
  const user = await ctx.service.user.create(ctx.request.body);
  ctx.status = 201;
  ctx.body = user;
};
```

aomex 把路徑與處理寫在同一檔案，不再維護「router.js → controller」對映表：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:12]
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
      return ctx.throw(404, '用户不存在');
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

`routers('./src/routers')` 負責發現檔案，相當於 Egg 自動載入 controller 目錄。見 [介面路由](/zh-TW/web/router)。

::: warning
Egg 裡賦值 `ctx.body` 就會出站；aomex 必須 `ctx.send`。只寫 `ctx.body = …` 不會按舊習慣生效。
:::

## 中介軟體陣列 → mount

Egg：

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

// config/config.default.js 里还可配 match / ignore
exports.requestId = {
  enable: true,
};
```

aomex：順序寫在 `mount` 裡；只對某組 URL 生效的不要塞進全域性：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

new WebApp({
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

僅 `/admin` 需要登入時，用 [`@aomex/auth`](/zh-TW/web/auth/)，不要把 Egg 的 `auth` 中介軟體名原樣搬進 mount：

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

requestId、審計一類非登入中介軟體繼續用 `middleware.web`，見 [中介軟體](/zh-TW/core/middleware)。策略說明見 [身份認證](/zh-TW/web/auth/)。

Egg 的 `match` / `ignore` 對到：拆公開 / 私有 Router，或中介軟體 `.skip((ctx) => …)`（注意 skip 不改 Props 型別）。

## ctx.service → 服務層

Egg service 約定在 `app/service`，執行時掛到 `ctx.service`：

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

aomex：

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  protected override async onInit(): Promise<void> {
    // 预热连接…
  }

  async list(page: number) {
    return [{ id: 1, name: 'Ada', page }];
  }

  async find(id: number) {
    return { id, name: 'Ada' };
  }

  async create(input: { username: string }) {
    return { id: 1, ...input };
  }
}
```

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  {
    user: () => import('@/services/user.service'),
  },
  // { eager: ['user'] },
);
```

沒有掛在 ctx 上的魔法 `service` 屬性——顯式 `import { services }`。生命週期與 eager 見 [服務層](/zh-TW/core/service)。

## 輸入校驗

Egg 裡常在 controller 手寫，或用 egg-validate：

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

aomex 把規則放進 mount，失敗自動 422：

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

多處複用抽到 `src/schemas/*.schema.ts`。見 [驗證器](/zh-TW/validators/)。

## 響應與錯誤

| Egg                             | aomex                         |
| ------------------------------- | ----------------------------- |
| `ctx.body = data`               | `ctx.send(data)`              |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)`         |
| `ctx.throw(404)`                | `ctx.throw(404, '…')`         |
| `ctx.redirect`                  | `ctx.redirect`                |
| 統一錯誤中介軟體                  | [formatError](/zh-TW/web/errors) |

## 外掛、擴充套件與定時任務

| Egg                               | aomex                                               |
| --------------------------------- | --------------------------------------------------- |
| 外掛 `exports.xxx` 進 `ctx`/`app` | `@aomex/*`、專案 middleware、或 Service             |
| `app/extend/helper.js`            | 普通工具函式 `import`，不必掛 ctx                   |
| `app/extend/context.js`           | 優先中介軟體 Props；全域性 declare 僅在確有全站欄位時用 |
| `app/schedule`                    | [Cron](/zh-TW/console/cron) 掛在 Console               |
| `egg-scripts` / 叢集              | [多程序與擴容](/zh-TW/advanced/cluster)                |

指令與 HTTP 可共用同一只 `services` 袋——遷移指令碼、刷快取很適合做成 [Console 指令](/zh-TW/console/)。

## 接下來

1. [快速安裝](/zh-TW/starting/installation) — 用腳手架代替約定目錄
2. [Web 應用入口](/zh-TW/web/) — 顯式配置替代 config 檔案清單
3. [介面路由](/zh-TW/web/router) — 替代 router.js + controller
4. [服務層](/zh-TW/core/service) — 替代 `ctx.service`
5. [中介軟體](/zh-TW/core/middleware) — 替代 middleware 名單與 match/ignore
6. [遷移指南總覽](/zh-TW/migrate/)
