---
outline: deep
---

# 遷移指南總覽

專案如果是用 Express、Koa、NestJS、Fastify、Hono 或 Egg 寫的，這一頁幫你遷到 aomex。查庫、算價、調第三方這類純業務多數可以原樣搬過來。要換的是：應用怎麼啟動、路由怎麼登記、輸入怎麼先檢查、響應怎麼寫出去。

不必停機把整倉重寫一遍。常見做法是腳手架拉新專案，先遷一條只讀介面，再遷登入和寫介面，最後切流量。舊服務可以暫時並存。每個源框架的逐行對照在下面的子篇裡。還沒有 aomex 專案時，先按 [快速安裝](/zh-TW/starting/installation) 建好，並確認瀏覽器能開啟 `Hello World`。本機需要 Node.js `>=26.13.0`，Docker 也要在執行。

## 先把舊詞對上新詞

遷的時候不要按舊習慣去找 Module、`app.use(express.json())` 這類入口。先看這張表：

| 你習慣的東西 | 在 aomex 裡 | 深入閱讀 |
| --- | --- | --- |
| `app.listen` / `NestFactory` / 約定式啟動 | `new WebApp({ logger, language, proxyIP, mount })` 再 `listen` | [Web 應用入口](/zh-TW/web/) |
| `app.get` / `@Controller` / `router.get` | `new Router()`，再用 `routers('./src/routers')` 掛上 | [介面路由](/zh-TW/web/router) |
| DTO、手寫 parse、Zod、JSON Schema | `src/schemas/*.schema.ts`，再掛 `query()` / `body()` / `params()` | [schema](/zh-TW/validators/schema) · [驗證器](/zh-TW/validators/) |
| 全域性 `app.use`、Guard、外掛 | `WebApp` 的 `mount`、`Router({ mount })`、單條路由的 `mount` | [中介軟體](/zh-TW/core/middleware) |
| 注入 Service / `ctx.service` | `combineServices` 登記後，業務裡 `import { services }` | [服務層](/zh-TW/core/service) |
| `res.json` / `ctx.body =` / `c.json` | 成功用 `ctx.send`；業務拒絕用 `ctx.throw` | [約束響應](/zh-TW/web/response) |
| 統一錯誤 JSON | `formatError` 掛在 routers 外側 | [錯誤格式](/zh-TW/web/errors) |
| 響應套一層 `{ code, data }` | 應用級 `envelope` | [響應體套殼](/zh-TW/web/envelope) |

第一次看到的詞：

- **mount**：把中介軟體或路由掛到應用上。數組裡越靠前，越先碰到請求。
- **Router**：一組 HTTP 路徑的登記處。每個領域通常一個 `*.router.ts` 檔案。
- **action**：真正處理這一條請求的函式。
- **ctx**：這一次請求的上下文。讀引數、寫響應都通過它。

同一套中介軟體也能掛到 [Console](/zh-TW/console/)。HTTP 遷完後，把「刷快取、導資料」寫成指令，往往比再開一個獨立指令碼清楚。路由上掛了校驗之後，業務程式碼裡的欄位型別會收窄；漏掛就不會有可信的 `ctx.query`。同一套校驗規則既擋髒資料，也參與 [生成 OpenAPI](/zh-TW/openapi/)。

## 目錄怎麼擺

腳手架生成後，和遷移相關的目錄大致是：

```text
src/
  web.ts                 # WebApp 入口（listen）
  cli.ts                 # Console 入口（指令 / Cron）
  ws.ts                  # WebSocket 入口（選了 websocket 時）
  routers/               # *.router.ts，每個檔案一個 Router
  channels/              # *.channel.ts（有 websocket 時）
  commanders/            # *.cmd.ts
  schemas/               # 可複用的 query/body 欄位表
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts，再掛進 mount
  configs/               # 環境配置
  models/                # *.model.ts（Drizzle / Mongoose）
  generated/             # Prisma 生成物
```

| 舊專案常見位置 | 建議落到 |
| --- | --- |
| `routes/`、`controllers/` | `src/routers/*.router.ts` |
| DTO、Zod schema、校驗類 | `src/schemas/*.schema.ts`，再掛 `query` / `body` |
| `services/`、`providers/` | `src/services/*.service.ts` |
| 全域性 middleware 檔案 | `src/middleware/`，再掛進 `WebApp` 的 `mount` |
| 配置檔案裡的中介軟體名單 | `src/web.ts` 裡 `mount` 陣列的順序 |

Prisma / Drizzle / Mongoose 可以繼續用現有表結構，接入方式見 [Prisma](/zh-TW/orm/prisma) · [Drizzle](/zh-TW/orm/drizzle) · [Mongoose](/zh-TW/orm/mongoose)。不必為了換框架重寫庫表。

## 按這個順序遷

每一步都有能親眼看到的檢查點。跳步時，常見卡點是型別裡沒有、執行時卻有，或者髒資料已經進了 action。

### 1. 拉空專案，先起服

```bash
pnpm create aomex
cd <project>
pnpm start
```

瀏覽器開啟 `http://localhost:3000` 能看到 `Hello World`。引數說明見 [快速安裝](/zh-TW/starting/installation)。

### 2. 遷一條最簡單的只讀介面

開啟你原來那個框架對應的子篇，把一條 GET、不用登入、沒有複雜請求體的介面寫成 `src/routers/xxx.router.ts`。先寫死返回值也可以，不必馬上接資料庫。

確認 `src/web.ts` 的 `mount` 裡已有：

```typescript
mount: [routers('./src/routers')],
```

路徑、狀態碼、JSON 應和舊介面一致。

### 3. 把校驗挪進 mount

給這條路由掛上 `query()` / `params()`（有 POST 再掛 `body()`），刪掉 action 裡的 `Number(...)`、`parseInt`、手寫 if。

新建或改路由檔案，例如：

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:10]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
  },
});
```

訪問 `/users` 時 JSON 裡 `page` 是數字 `1`；訪問 `/users?page=abc` 應得到 **422**，並且不會進入 action。

### 4. 接服務層與寫介面

把查庫從 action 挪到 Service，用 `combineServices` 登記；再遷 POST / PATCH 和登入。一條 HTTP 介面和一條 Console 指令應能調到同一個 `services.xxx` 方法。

### 5. 中介軟體、鑑權、文件、關停

全站跨域、訪問日誌放進 `WebApp` 的 `mount`。一組需要登入的介面用 [`@aomex/auth`](/zh-TW/web/auth/) 的 `auth.authenticate(...)`，不要手寫讀 token 的中介軟體。需要對外文件時再接 OpenAPI。上生產前核對 `proxyIP`、關停和多程序，見 [多程序與擴容](/zh-TW/advanced/cluster)。

## 中介軟體掛在哪一層

遷中介軟體時最容易把健康檢查也擋在登入後面。記住三層：

```typescript
// src/web.ts（只演示 mount 順序；logger / language / proxyIP 腳手架已寫好）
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

| 層級 | 幹什麼 | 例子 |
| --- | --- | --- |
| `WebApp` 的 `mount` | 每條 HTTP 都要經過 | CORS、訪問日誌、formatError、requestId |
| `Router({ mount })` | 這一組 URL 都要經過 | `/admin` 掛 `auth.authenticate('bearer')` |
| 單條路由的 `mount` | 只有這一條 | 本條獨有的 `body()`，或 `auth.authorize(...)` |

`routers(...)` 放在依賴「已經進入路由」的邏輯之後。`formatError` 要掛在 routers 外側，才能接到各路由裡的 `ctx.throw`。細則見 [中介軟體](/zh-TW/core/middleware) · [錯誤格式](/zh-TW/web/errors)。把登入掛在全站 `mount` 最前面時，`/` 和健康檢查也會變成 401。

## 輸入先驗再進業務

不論你從哪個框架來，遷完後都儘量：在 mount 裡宣告 `query` / `body` / `params`（上傳用 `attach`）；action 裡只讀 `ctx.query` / `ctx.body` / `ctx.params`，不要把未校驗的 `ctx.request.query` 當業務輸入；多條介面共用的欄位抽到 `src/schemas/*.schema.ts`。

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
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

啟動後自測：

```bash
curl 'http://localhost:3000/users?page=2'
curl -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

欄位校驗失敗是 **422**；JSON 包過大可能是 **413**（在 `WebApp` 裡調 `body.payload.maxSize`）。見 [查詢字串](/zh-TW/web/query) · [請求實體](/zh-TW/web/body)。

## 響應要顯式寫出

aomex 不會把 action 的 `return` 自動當成響應體。成功用 `ctx.send`，業務拒絕用 `ctx.throw`。

先在同一檔案裡放一個可貼上的查詢函式，方便你本地驗證（接上資料庫後再換成真正的查詢）：

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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

自測：

```bash
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
```

你應分別看到 200 + JSON、404、422。

| 場景 | 寫法 |
| --- | --- |
| 200 JSON | `ctx.send(data)` |
| 201 建立 | `ctx.send(201, data)` |
| 204 無正文 | `ctx.send(204)` |
| 4xx / 5xx 給客戶端 | `ctx.throw(status, message)` |
| 跳轉 | `ctx.redirect(url)`，省略狀態碼時預設 302 |

公開的 4xx 用 `ctx.throw`。`if (!user)` 之後還要用 `user` 時，寫成 `return ctx.throw(...)`，型別才能收窄。統一錯誤信封用 [formatError](/zh-TW/web/errors)。只 `return` 資料、不呼叫 `ctx.send` 時，客戶端拿不到你以為已經返回的 JSON。

## 哪些不用重寫、哪些必須改

資料庫模型和遷移指令碼可以留下，換接入與生成流程即可。與框架無關的純函式、領域計算、呼叫第三方 SDK 的薄封裝也可以留下。前端和移動端只有 base URL 或錯誤碼約定變了再改。

必須改的是：所有 HTTP 入口和路由註冊方式；依賴舊框架 `req` / `res` / Context 的中介軟體；散落在處理函數里的輸入解析；把「返回值即響應」改成 `ctx.send`；Nest 的 Module、Egg 的約定載入，改為顯式檔案和 `mount` 順序。

## 按現在用的框架選篇

| 你現在用 | 子篇 | 會特別展開的差異 |
| --- | --- | --- |
| Express | [從 Express 遷移](/zh-TW/migrate/from-express) | `req` / `res` / `next(err)`、無內建校驗、第三方中介軟體怎麼改 |
| Koa | [從 Koa 遷移](/zh-TW/migrate/from-koa) | `ctx.body` 改成 `ctx.send`、與 `@koa/router` 對照 |
| NestJS | [從 NestJS 遷移](/zh-TW/migrate/from-nestjs) | Module / 依賴注入、DTO 改成 `*.schema.ts`、Guard |
| Fastify | [從 Fastify 遷移](/zh-TW/migrate/from-fastify) | JSON Schema、`preHandler`、外掛 |
| Hono | [從 Hono 遷移](/zh-TW/migrate/from-hono) | 鏈式 API、`c.json`、只能跑在 Node 上 |
| Egg | [從 Egg 遷移](/zh-TW/migrate/from-egg) | 約定目錄、`router.js` + Controller、`ctx.service` |

選好子篇後，鑑權、envelope、叢集這些專有概念跟文內連結進現有專頁。
