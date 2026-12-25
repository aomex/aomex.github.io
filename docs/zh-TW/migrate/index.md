---
outline: deep
---

# 遷移指南總覽

從 Express、Koa、NestJS、Fastify、Hono、Egg 等專案遷到 aomex：查庫、算價、調第三方這類**純業務**多數可以原樣搬；要換的是**應用怎麼啟動、路由怎麼註冊、輸入怎麼先驗、響應怎麼寫出**。這頁先幫你建立全框架共用的心智，再選對應子篇對照敲程式碼。

::: tip
不必「停機重寫整倉」。常見做法是：腳手架拉新專案 → 先遷一條只讀介面 → 再遷鑑權與寫介面 → 最後切流量。舊服務可暫時並存。
:::

## 遷過去你會得到什麼

- **型別跟著 mount 走**：在路由上掛了 `query()` / `body()` / `params()` 之後，action 裡的欄位型別會收窄；漏掛就沒有可信的 `ctx.query`。
- **校驗與 OpenAPI 同源**：同一套 `rule` 既擋髒資料，又參與 [生成 OpenAPI](/zh-TW/openapi/)，少維護一份 Swagger 裝飾器或手寫 JSON Schema。
- **Web 與 Console 同一套服務**：HTTP、指令、Cron 共用 [服務層](/zh-TW/core/service) 與驗證器，遷移指令碼不必另起一套 DI。

## 先建立這幾條心智

把源框架裡的概念對到 aomex，避免一上來按舊習慣找「Module」「app.use(express.json())」：

| 你習慣的東西                                        | 在 aomex 裡                                                                 | 深入閱讀                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `app.listen` / `NestFactory` / 約定式啟動           | `new WebApp({ logger, language, proxyIP, mount })`                          | [Web 應用入口](/zh-TW/web/)                                    |
| `app.get` / `@Controller` / `router.get`            | `new Router()` + `routers('./src/routers')`                                 | [介面路由](/zh-TW/web/router)                                  |
| DTO、手寫 parse、Zod、class-validator、JSON Schema  | `src/schemas/*.schema.ts` + 路由 mount 的 `query()` / `body()` / `params()` | [schema](/zh-TW/validators/schema) · [驗證器](/zh-TW/validators/) |
| 全域性 `app.use`、Guard、外掛、Egg middleware 列表    | `WebApp.mount` / `Router({ mount })` / 單條路由的 `mount`                   | [中介軟體](/zh-TW/core/middleware)                               |
| 注入 Service / Provider / `ctx.service`             | `combineServices` 懶載入袋；業務裡 `import { services }`                    | [服務層](/zh-TW/core/service)                                  |
| `res.json` / `ctx.body =` / `c.json` / `reply.send` | `ctx.send`；業務拒絕用 `ctx.throw`                                          | [約束響應](/zh-TW/web/response)                                |
| 統一錯誤 JSON / Exception Filter                    | `formatError` 掛在 routers 外層                                             | [錯誤格式](/zh-TW/web/errors)                                  |
| 響應套殼 `{ code, data }`                           | 應用級 `envelope`                                                           | [響應體套殼](/zh-TW/web/envelope)                              |

同一套中介軟體模型還能掛到 [Console](/zh-TW/console/)（指令、Cron、落盤 OpenAPI）。HTTP 只是舞臺之一——遷完 Web 後，把「刷快取、導資料」寫成 commander，往往比再開一個 Express 指令碼乾淨。

## 建議目錄怎麼擺

腳手架生成後，和遷移相關的目錄大致是：

```text
src/
  web.ts                 # WebApp 入口（listen）
  cli.ts                 # Console 入口（指令 / Cron）
  ws.ts                  # WebSocket 入口（選了 websocket 時）
  routers/               # *.router.ts，每個檔案一個 Router（對 Controller / 路由模組）
  channels/              # *.channel.ts，每個檔案一個 Channel（有 websocket 時）
  commanders/            # *.cmd.ts，每個檔案一個 Commander
  schemas/               # 可複用的 query/body 欄位表，*.schema.ts
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts，再掛進 mount
  configs/               # 環境設定
  models/                # *.model.ts（Drizzle / Mongoose）
  generated/             # Prisma 生成物
```

| 舊專案常見位置                               | 建議落到                                           |
| -------------------------------------------- | -------------------------------------------------- |
| `routes/`、`controllers/`、`*.controller.ts` | `src/routers/*.router.ts`                          |
| DTO / `dto/`、Zod schema、class-validator 類 | `src/schemas/*.schema.ts`（再掛 `query` / `body`） |
| `services/`、`providers/`                    | `src/services/*.service.ts`                        |
| 全域性 middleware 檔案                         | `src/middleware/`，再掛進 `WebApp.mount`          |
| `config/config.default.js` 裡的中介軟體名單    | `web.ts` 的 `mount` 陣列順序                       |

Prisma / Drizzle / Mongoose 客戶端：繼續用現有 schema；接入方式見 [Prisma](/zh-TW/orm/prisma) · [Drizzle](/zh-TW/orm/drizzle) · [Mongoose](/zh-TW/orm/mongoose)。不必為了遷框架重寫表結構。

## 建議遷移順序（一步一步）

按這個順序推進，每一步都有可執行的檢查點；跳步容易在「型別沒有、執行時卻有」或「校驗進了 action」上卡住。

### 1. 拉空專案，先起服

```bash
pnpm create aomex
cd <project>
pnpm start
```

腳手架會帶上 logger、language、關停等必填項，比空手 `new WebApp` 少漏欄位。引數與選項見 [快速安裝](/zh-TW/starting/installation)。

檢查點：瀏覽器或 curl 能打到腳手架自帶的健康檢查 / 示例路由。

### 2. 遷一條最簡單的只讀介面

開啟源框架子篇，把一條 **GET、無鑑權、無複雜 body** 的介面寫成 `src/routers/xxx.router.ts`，確認 `mount: [routers('./src/routers')]` 已掛上。

檢查點：路徑、狀態碼、JSON 與舊介面一致（可先寫死返回值，不接庫）。

### 3. 把校驗挪進 mount

給這條路由掛上 `query()` / `params()`（有 POST 再掛 `body()`），刪掉 action 裡的 `Number(req.query.page)`、`parseInt`、手寫 if。

檢查點：缺參或型別錯會 **422** 且不進 action；合法請求裡 `ctx.query.page` 已是 number。

### 4. 接服務層與寫介面

把查庫從 action 挪到 `Service`，用 `combineServices` 註冊；再遷 POST/PATCH 與鑑權。

檢查點：HTTP 與一條 Console 指令能調到同一個 `services.xxx` 方法。

### 5. 中介軟體、鑑權、文件、關停

全站 CORS / 訪問日誌放 `WebApp.mount`；一組私有 API 用 [`@aomex/auth`](/zh-TW/web/auth/) 的 `auth.authenticate(...)`（不要手寫讀 token 的中介軟體）；需要對外文件時接 OpenAPI。生產再核對 `proxyIP`、`shutdown`、叢集——見 [多程序與擴容](/zh-TW/advanced/cluster)。

## 三類掛載，別掛錯層

遷中介軟體時最容易「整站鑑權把健康檢查也擋了」。記住三層：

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
    // [!code focus:4]
    cors(), // 全站
    withRequestId, // 全站
    routers('./src/routers'), // 路由入口，一般靠後
  ],
});
```

| 層級                | 幹什麼          | 例子                                                       |
| ------------------- | --------------- | ---------------------------------------------------------- |
| `WebApp.mount`      | 每條 HTTP 都要  | CORS、訪問日誌、formatError、requestId                     |
| `Router({ mount })` | 這一組 URL 都要 | `/admin` 掛 `auth.authenticate('bearer')`（`@aomex/auth`） |
| 單條路由的 `mount`  | 只有這一條      | 本條獨有的 `body()`，或 `auth.authorize(...)`              |

`routers(...)` 要放在依賴「已進路由」的邏輯之後；`formatError` 要包在 routers **外面**才能接到各路由的 `ctx.throw`。細則見 [中介軟體](/zh-TW/core/middleware) · [錯誤格式](/zh-TW/web/errors)。

## 輸入：先驗再進業務

不論你從哪個框架來，遷完後都儘量遵守：

1. 在 mount 宣告 `query` / `body` / `params`（或 `attach` 上傳）。
2. action 裡只讀 `ctx.query` / `ctx.body` / `ctx.params`，不要再讀未校驗的 `ctx.request.query` 當業務輸入。
3. 多條介面共用的欄位抽到 `src/schemas/*.schema.ts`。

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:10]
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

配錯時：欄位校驗失敗是 **422**；JSON 包過大可能是 **413**（應用級 `body.payload.maxSize`）。見 [查詢字串](/zh-TW/web/query) · [請求實體](/zh-TW/web/body)。

## 響應與錯誤：顯式寫出

aomex 不會把 action 的 `return` 自動當成響應體（這一點和 Nest / Fastify / Hono 的部分寫法不同）。成功用 `ctx.send`，業務拒絕用 `ctx.throw`：

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router();

router.get('/users/:id', {
  // [!code focus:11]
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

| 場景               | 寫法                         |
| ------------------ | ---------------------------- |
| 200 JSON           | `ctx.send(data)`             |
| 201 建立           | `ctx.send(201, data)`        |
| 204 無體           | `ctx.send(204)`              |
| 4xx / 5xx 給客戶端 | `ctx.throw(status, message)` |
| 跳轉               | `ctx.redirect(url)`          |

公開的 4xx 用 `ctx.throw`，避免 `throw new Error` 被當成未處理 5xx 刷髒日誌。分支裡寫完 throw 後若還有 `ctx.send(user)` 這類後續邏輯，用 `return ctx.throw(...)`，型別才能把 `user` 收窄成存在；只 `ctx.throw` 不 `return` 時，後面往往仍被當成可能為空。統一錯誤信封用 [formatError](/zh-TW/web/errors)。

## 什麼通常不用重寫

- Prisma / Drizzle / Mongoose 模型與遷移指令碼（換接入與生成流程即可）
- 與框架無關的純函式、領域計算、呼叫第三方 SDK 的薄封裝
- 前端與移動端客戶端（只改 base URL / 錯誤碼約定時再動）

## 什麼必須改

- 所有 HTTP 入口與路由註冊方式
- 依賴 `req`/`res`/`@Req()`/`c.set` 的中介軟體簽名
- 散落在 handler 裡的輸入 parse
- 把「返回值即響應」改成 `ctx.send`
- Nest 的 Module 圖、Egg 的約定載入——改為顯式檔案與 `mount` 順序

## 按框架選篇

| 你現在用 | 子篇                                        | 會特別展開的差異                                                   |
| -------- | ------------------------------------------- | ------------------------------------------------------------------ |
| Express  | [從 Express 遷移](/zh-TW/migrate/from-express) | `req`/`res`/`next(err)`、無內建校驗、第三方中介軟體怎麼包            |
| Koa      | [從 Koa 遷移](/zh-TW/migrate/from-koa)         | `ctx.body` → `ctx.send`、Props 泛型、與 `@koa/router` 對照         |
| NestJS   | [從 NestJS 遷移](/zh-TW/migrate/from-nestjs)   | Module/DI、DTO→`*.schema.ts`、Guard/Interceptor、Swagger           |
| Fastify  | [從 Fastify 遷移](/zh-TW/migrate/from-fastify) | JSON Schema、`preHandler`、外掛封裝                                |
| Hono     | [從 Hono 遷移](/zh-TW/migrate/from-hono)       | 鏈式 API、`c.json`、邊緣執行時與 Node 的界限                       |
| Egg      | [從 Egg 遷移](/zh-TW/migrate/from-egg)         | 約定目錄、`router.js`+Controller、`ctx.service`、config 中介軟體名單 |

選好子篇後，鑑權策略、envelope、叢集、自定義驗證器等專有概念跟文內連結進現有專頁；專欄負責「舊寫法怎麼對上」，不把專頁整本再抄一遍。
