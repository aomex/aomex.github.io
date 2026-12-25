---
outline: deep
---

# 快速安裝

aomex 用來寫 Node.js 服務：一邊給瀏覽器或 App 提供 HTTP 介面，一邊提供終端指令和定時任務。這一頁用官方腳手架從零建一個專案。腳手架會把日誌、語言、關停這些必填項先配好。啟動後，瀏覽器開啟首頁能看到 `Hello World`。

## 前提

本機需要 [Node.js](https://nodejs.org/) `>=26.13.0`。開啟終端執行 `node -v`，應看到 `v26.13.0` 或更高。版本更低時，先到官網裝當前要求的版本。

包管理器用 `pnpm`、`yarn` 或 `npm` 都可以。下面示例預設 `pnpm`。還沒裝 pnpm 時，可以先用 Node 自帶的 npm：

```bash
npm install -g pnpm
```

腳手架生成的專案會用 Docker 拉起本地 Redis；選了資料庫時還會拉起對應資料庫。請先開啟 [Docker](https://docs.docker.com/)（或 [OrbStack](https://orbstack.dev/)），確認它正在執行。沒開 Docker 時，後面的 `pnpm start` 會卡在拉容器這一步。[pnpm](https://pnpm.io/) 用來裝依賴、跑指令碼。

## 建立專案

在你想放專案的目錄開啟終端，執行下面任意一條。用哪條啟動，腳手架就會選用對應的包管理器，也可以稍後用 `--pm` 覆蓋。

```bash
pnpm create aomex
yarn create aomex
npm create aomex
```

終端會一項項問你。第一次可以按提示選；不確定時先用預設值，專案建好後再改。

| 提示大概在問什麼 | 你可以怎麼選 |
| --- | --- |
| 專案目錄名 | 用小寫字母、數字、連字元或下劃線，例如 `my-api`。不要用空格 |
| 啟用哪些平臺 | 預設勾選 Web（HTTP）和 Console（指令 / Cron）。需要長連線推送時再勾 Websocket |
| 用哪種 ORM | ORM 就是幫你讀寫資料庫的庫。還沒定庫可以選「無」 |
| 資料庫 | 選了 Prisma 或 Drizzle 才會問。Drizzle 目前支援 MySQL / PostgreSQL / SQLite |
| 身份認證 | 登入、令牌相關。還沒做登入可以選「無」 |
| 時區 | 程序用的時區，例如 `Asia/Shanghai` |

有幾項互動時不會問，直接用預設值：文件 UI 預設 Scalar、日誌預設打到終端和檔案、Web 中介軟體預設帶訪問日誌和鏈路追蹤、叢集預設單程序。需要改時，用後面的命令列引數。

建立過程中腳手架會自動安裝依賴。終端最後出現「專案建立成功」，並提示類似：

```bash
cd my-api && pnpm start
```

專案名如果寫成了 `HelloAomex`，目錄會被收成小寫連字元形式（例如 `hello-aomex`）。後面請按終端實際列印的目錄名進入。當前目錄裡已經有同名且非空的資料夾時，腳手架會停下來，讓你換一個專案名。Node 版本不夠時，命令會直接失敗。

## 啟動並開啟首頁

進入專案目錄（把 `my-api` 換成你的實際目錄名）：

```bash
cd my-api
pnpm start
```

建立時選的是 yarn 或 npm 的話，把命令換成 `yarn start` 或 `npm start`。

`pnpm start` 會複製 `.env`（如果還沒有）、用 Docker 拉起本地依賴、啟動 HTTP 服務；選了 Console 時還會啟動定時任務程序。成功時終端裡會出現類似：

```text
HTTP server is listening, visit http://localhost:3000
```

用瀏覽器開啟 [http://localhost:3000](http://localhost:3000)。腳手架自帶的首頁路由會返回：

```text
Hello World
```

埠預設是 `3000`。若你在 `.env` 裡寫了 `PORT=3001`，地址改成對應埠。Docker 沒開時，啟動指令碼會在拉容器時失敗，HTTP 起不來。埠被佔用時，換一個 `PORT`，或關掉佔用 3000 的程式後再啟動。瀏覽器打不開時，先看終端有沒有 `listening` 那一行。停掉服務：在跑 `pnpm start` 的那個終端按 `Ctrl+C`。

## 確認終端指令也能跑

HTTP 起來之後，另開一個終端，進入同一個專案目錄，執行：

```bash
pnpm aomex -h
```

你應該看到可用指令列表。腳手架自帶一條 `hello`：

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

終端會打出類似 `Hello World` / `Hello Ada` 的日誌。`package.json` 裡的 `aomex` 指令碼指向 `@aomex/console/bin`，說明見 [Console 應用入口](/zh-TW/console/)。當前目錄不是專案根目錄時，會找不到 `package.json` 或 `node.config.json`，先 `cd` 進專案再執行。

## 用引數跳過詢問

寫指令碼或 CI 時，可以用引數跳過詢問。沒傳的項：會詢問的仍會問；本來就不詢問的仍用預設值。引數必須全部傳齊，才會完全不再提問。

| 引數 | 幹什麼 | 什麼時候用 / 預設 | 示例 |
| --- | --- | --- | --- |
| `--project` | 專案目錄名 | 不傳則詢問。只能小寫字母、數字、`-`、`_` | `--project=my-api` |
| `--node` | 寫入專案的 Node 版本 | 不傳則用當前最新 LTS，且不低於 `26.13.0`。不會再彈出選擇 | `--node=26.13.0` |
| `--pm` | 包管理器 | 不傳則跟你執行的 create 命令走 | `--pm=pnpm` |
| `--platforms` | 啟用哪些平臺 | 不傳則詢問。預設 Web + Console。勾選 `websocket` 會自動帶上 `web` | `--platforms=web,console,websocket` |
| `--orm` | 用哪種 ORM | 不傳則詢問。可選 `prisma` / `drizzle` / `mongoose` / `none` | `--orm=prisma` |
| `--db` | 資料庫 | 選了 Prisma 或 Drizzle 時才需要。Drizzle 僅 `mysql` / `postgresql` / `sqlite` | `--db=mysql` |
| `--auth` | 認證，逗號多選 | 不傳則詢問。`none` 表示不啟用。還可寫 `oauth2-client`、`wechat` 等入口 | `--auth=bearer,jwt` |
| `--oauth2-presets` | OAuth2 廠商 | 和 `oauth2-client` 一起用，只生成你點名的廠商 | `--oauth2-presets=github,google` |
| `--web-plugins` | 額外 Web 中介軟體 | 不詢問。預設 `access-log,async-trace`。`cors` / `etag` / `helmet` / `response-time` 始終安裝 | `--web-plugins=access-log,async-trace` |
| `--docs` | 介面文件頁面 | 不詢問。預設 `scalar`。可選 `swagger` / `redoc` / `none` | `--docs=scalar` |
| `--logger` | 日誌出口，逗號多選 | 不詢問。預設 `console,file` | `--logger=console,file` |
| `--console-middlewares` | Console 側外掛 | 不詢問。`cron` 始終安裝，可再追加如 `openapi` | `--console-middlewares=openapi` |
| `--lang` | 框架提示文案的預設語言 | 不詢問。預設本機語言，匹配不到則 `en-US` | `--lang=zh-CN` |
| `--tz` / `--timezone` | 程序時區 | 不傳則詢問 | `--tz=Asia/Shanghai` |
| `--cluster` | 多程序方案 | 不詢問。預設 `none`。三種方案不要疊用 | `--cluster=none` |

一鍵生成示例（在專案外的目錄執行）：

```bash
pnpm create aomex -- \
  --project=hello-aomex \
  --node=26.13.0 \
  --pm=pnpm \
  --platforms=web,console \
  --orm=prisma \
  --db=mysql \
  --auth=bearer \
  --web-plugins=access-log,async-trace \
  --docs=scalar \
  --logger=console,file \
  --console-middlewares=openapi \
  --lang=zh-CN \
  --tz=Asia/Shanghai \
  --cluster=none
```

`--orm=drizzle --db=sqlserver` 這種組合不受支援，需要改成 Drizzle 支援的庫，或改用 Prisma。`--platforms=websocket` 時仍會帶上 Web，因為 WebSocket 掛在 HTTP 服務上。

## 生成出來的檔案，平時改哪裡

版本不同，檔案可能略有增減。先記住這幾條：

- `src/web.ts`：啟動 HTTP
- `src/cli.ts`：啟動終端指令、Cron、把 OpenAPI 落到磁碟
- `src/routers/`：寫介面
- `src/commanders/`：寫終端指令
- `src/services/`：查庫、快取、調第三方
- `src/middleware/`：鑑權、錯誤格式、訪問日誌等，寫好後再掛到 `web.ts` 或某條路由上

| 檔案 / 目錄 | 你改它做什麼 |
| --- | --- |
| `src/web.ts` | 起 HTTP。必填的 logger、language、proxyIP 腳手架已經寫好，先不要刪 |
| `src/cli.ts` | 起終端指令 / Cron / 落盤 OpenAPI |
| `src/ws.ts` | 起 WebSocket（建立時勾了 websocket 才有） |
| `src/routers/` | 寫介面。檔名必須是 `xxx.router.ts`，並匯出 Router |
| `src/channels/` | 寫 WebSocket 事件，檔名 `xxx.channel.ts`（有 ws 時） |
| `src/commanders/` | 寫 CLI 指令，檔名 `xxx.cmd.ts` |
| `src/middleware/` | 可複用中介軟體，檔名 `xxx.md.ts` |
| `src/services/` | 業務邏輯。查庫不要堆進路由的 action |
| `src/schemas/` | 多條介面共用的校驗欄位，檔名 `xxx.schema.ts` |
| `src/configs/` | 讀環境變數、按環境切換配置 |
| `src/models/` | Drizzle / Mongoose 模型（選了對應 ORM 時） |
| `src/generated/` | Prisma 生成物（選了 Prisma 時），不要手改 |
| `prisma/schema.prisma` | Prisma 的模型和關係（選了 Prisma 時） |
| `drizzle.config.ts` | Drizzle 遷移配置（選了 Drizzle 時） |
| `.env` | 本地金鑰和埠。不要提交到 git |
| `aomex.md` | 給 AI 看的專案約定；根目錄 `AGENTS.md` 會指向它 |

用不到的目錄可以以後再刪。跨域、鑑權、介面文件這些能力在獨立的 `@aomex/*` 包裡，用到再裝。

## 加一條 `/hello` 介面

目標是新增 `GET /hello`，瀏覽器訪問後看到 JSON。`routers('./src/routers')` 會讀取 `src/routers/` 目錄，把裡面匯出的 Router 掛到應用上，所以新建路由檔案即可，一般不用改 `src/web.ts`。

在專案裡新建 `src/routers/hello.router.ts`，貼進下面整段。`query()` 用來宣告網址 `?` 後面的引數；`rule.string().default('world')` 表示沒傳 `name` 時當作 `world`，傳了就必須是字串。

```typescript
// src/routers/hello.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', { // [!code focus:8]
  mount: [
    query({ name: rule.string().default('world') }),
  ],
  action: async (ctx) => {
    ctx.send({ message: `hello, ${ctx.query.name}` });
  },
});
```

如果 `pnpm start` 還在跑，儲存檔案後多半會自動過載。沒有過載就先 `Ctrl+C`，再執行一次 `pnpm start`。

瀏覽器開啟：

- [http://localhost:3000/hello](http://localhost:3000/hello) → 應看到 `{"message":"hello, world"}`
- [http://localhost:3000/hello?name=ada](http://localhost:3000/hello?name=ada) → 應看到 `{"message":"hello, ada"}`

檔名不是 `*.router.ts`，或沒有 `export const router = new Router()` 時，這條路由不會被掛上，訪問 `/hello` 會 404。漏寫 `ctx.send` 的話，瀏覽器可能一直等到超時。`name` 傳成無法通過校驗的值時，請求不會進入 action，而是返回校驗失敗（常見是 422）。

## 自己加一條指令

Console 和 Web 共用 `src/services/` 和 `src/schemas/`。指令檔案放在 `src/commanders/`。腳手架已經帶了 `hello`，你可以直接跑：

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

想自己加指令時，按 `xxx.cmd.ts` 新建檔案，寫法見 [Console 應用入口](/zh-TW/console/)。定時任務見 [Cron](/zh-TW/console/cron)，把介面說明落到檔案見 [生成OpenAPI](/zh-TW/openapi/)。

介面怎麼登記、欄位怎麼驗，接著看 [Web 應用入口](/zh-TW/web/) 和 [介面路由](/zh-TW/web/router)。從 Express、Koa、NestJS、Fastify、Hono、Egg 遷過來時，對照寫法見 [遷移指南](/zh-TW/migrate/)。
