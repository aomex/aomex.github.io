---
outline: deep
---

# Web 應用入口

HTTP 服務從 `src/web.ts` 啟動：你 `new WebApp({ ... })`，填好整站必填項，再掛上路由。瀏覽器或其它客戶端打到埠時，請求會走進你寫的介面。

這一頁講**整站怎麼配**。單條介面怎麼 `send` / `throw` / `redirect`，見 [約束響應](/zh-TW/web/response)。按檔案拆 URL，見 [介面路由](/zh-TW/web/router)。

本機需要已裝 Node。還沒有專案時，先按 [快速安裝](/zh-TW/starting/installation) 用腳手架生成一份，裡面會帶好 `src/web.ts`、`src/services/logger.service.ts` 和 `src/routers/`。路徑別名 `@/` 指向 `src/`；沒有別名時，把 `@/` 換成相對路徑，例如 `./services/logger.service.js`。查庫、快取怎麼放，見 [服務層](/zh-TW/core/service)。本頁 demo 只用記憶體資料。

自己新建專案時，在**專案根目錄**執行：

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

`@aomex/web` 提供 `WebApp` 和路由；`@aomex/logger` 提供日誌；開發時用 `tsx` 直接跑 TypeScript。

## 讓 /hello 跑起來

先監聽 3000 埠，並掛上一條 `/hello`。

還沒有 logger 時，新建 `src/services/logger.service.ts`：

```typescript
// src/services/logger.service.ts
import { Logger, ConsoleTransport } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport() }],
});
```

再新建 `src/routers/hello.router.ts`。檔名用 `*.router.ts`，並匯出名為 `router` 的例項，後面 `routers('./src/routers')` 才能掃到：

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

然後寫入口 `src/web.ts`。`logger`、`language`、`proxyIP` 必須寫，漏任一項編譯器會報錯。`mount` 可選，但對外提供介面時要把路由掛進去。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({ // [!code focus:6]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000, () => {
  console.log('HTTP 服務已啟動');
});

declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

`declare module` 先原樣貼上：它讓 TypeScript 看見全域性中介軟體往請求上下文（後面簡稱 ctx）裡掛的欄位。現在還沒掛自定義欄位，寫上也不會出錯；漏寫時，後面若往 ctx 掛了欄位，執行時有值、型別裡卻沒有。

腳手架專案用 `pnpm start`。若你按本頁從零搭，在專案根目錄執行：

```bash
node --import tsx/esm --watch src/web.ts
```

終端應出現「HTTP 服務已啟動」。瀏覽器開啟 [http://localhost:3000/hello](http://localhost:3000/hello)，應看到：

```json
{ "ok": true }
```

訪問不存在的路徑（例如 `/no-such`）會得到 **404** 和一段純文本，因為還沒有這條路由。

漏寫 `logger` / `language` / `proxyIP` 時，型別檢查過不去。忘了 `app.listen(3000)`，程序裡只有 App 物件，瀏覽器訪問不到。`mount` 裡沒寫 `routers('./src/routers')`，或路由檔案沒叫 `*.router.ts`、沒 `export const router`，程序能起來，但任何路徑都是 404。

下面欄位都寫在 `new WebApp({ ... })` 裡。路由只管「這條路徑做什麼」；這些是「整站怎麼跑」。

## logger

`logger` 是一份日誌例項。校驗失敗、未接住的異常、你自己的 `logger.info(...)`，預設都往這裡打。業務程式碼直接 `import { logger } from '@/services/logger.service'`；`ctx.logger` 和它是同一份，留給只拿得到 ctx 的中介軟體用。

每次 `new WebApp` 都必須傳入。不傳則無法通過型別檢查。

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});
```

日誌往控制台還是檔案、等級怎麼濾，見 [日誌](/zh-TW/core/logger)。快取見 [快取](/zh-TW/core/cache)。

傳入 `undefined`，或臨時 `new` 另一份 logger，入口和業務會各打各的，排錯時對不上同一條請求。

## language

`language` 決定 **body() / query() 校驗失敗、框架自帶提示**用哪種語言。它管的是框架文案，不是前端元件庫的 locale，也不是你自己的業務詞條。業務多語言見 [高階：業務國際化](/zh-TW/advanced/i18n)。Console 只能寫死一種語言，見 [Console 應用入口](/zh-TW/console/#language)。

語言碼寫連字元：`zh-CN`、`en-US`。不要寫 `zh_CN`。像 `zh_CN`、`zh-cn` 這類寫法會被收成規範碼。

| 你要的效果 | `mode` | 還必須寫什麼 |
| --- | --- | --- |
| 整站固定一種語言 | `'fixed'` | `language`：語言碼 |
| 按請求頭切換 | `'dynamic'` | `fallback`：對不上時的兜底語言；`header` 可選 |

### 整站固定一種語言：`mode: 'fixed'`

內網後臺、只服務一種語言時用這個。必須寫 `language`，不要寫 `header` / `fallback`。

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'fixed', // [!code highlight]
    language: 'zh-CN',
  },
  proxyIP: { mode: 'detect' },
});
```

改成 `language: 'en-US'` 後，同樣的校驗失敗提示會變成英文。

### 按請求頭切換：`mode: 'dynamic'`

公開給多種客戶端的 API 用這個。必須寫 `fallback`。`header` 不寫時，預設讀 `accept-language`。

| `header` | 怎麼理解這個頭 | 什麼時候用 |
| --- | --- | --- |
| `'accept-language'`（預設） | 瀏覽器按偏好排序的語言列表 | 瀏覽器、標準 HTTP 客戶端 |
| `'x-language'` 等自定義頭 | 逗號分隔的語言碼 | App 自己約定的語言頭 |

按瀏覽器語言：

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic', // [!code highlight]
    header: 'accept-language',
    fallback: 'zh-CN', // [!code highlight]
  },
  proxyIP: { mode: 'detect' },
});
```

自定義頭：

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic',
    header: 'x-language', // [!code highlight]
    fallback: 'zh-CN',
  },
  proxyIP: { mode: 'detect' },
});
```

自測時先故意發一個會校驗失敗的請求（路由上要掛 query，見 [查詢字串](/zh-TW/web/query)）。例如：

```bash
curl -H 'Accept-Language: en-US' 'http://localhost:3000/users?page=0'
```

`page` 若聲明瞭 `min(1)`，你會看到英文校驗文案；去掉該請求頭，則回到 `fallback` 的中文。

::: warning
語言要在 `new WebApp` 上配好。若等到很後面的中介軟體才改語言，前面的 body() / query() 可能已經按當時的語言報過錯了。
:::

`dynamic` 卻不寫 `fallback`，型別檢查過不去。語言碼寫成對不上規範碼的形式時，客戶端看到的仍是兜底語言。

## proxyIP

`proxyIP` 決定 `ctx.request.ip` 裡填哪個地址。限流、風控、審計都讀這個欄位，配錯等於認錯人。

| 你要的效果 | `mode` | 還必須寫什麼 |
| --- | --- | --- |
| 本機、測試，先能跑 | `'detect'` | 無 |
| 生產，只信自家反代 | `'specify'` | `header`、`hops` |

### 本機先能跑：`mode: 'detect'`

本機用 `tsx` 跑、或單測時用這個。框架會看常見代理頭（如 `X-Forwarded-For`、`X-Real-IP`、`CF-Connecting-IP`）；都沒有時，用直連地址。

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
公網生產不要長期用 `detect`：客戶端可以自己帶這些頭，限流和審計會認錯人。上線改成 `specify`，只信自家反代寫的頭。
:::

### 生產嚴格取值：`mode: 'specify'`

必須同時寫 `header` 和 `hops`。

`header` 常用取值：

| `header` | 典型來源 |
| --- | --- |
| `x-forwarded-for` | Nginx / Caddy 追加（最常見） |
| `x-real-ip` | 反代覆蓋寫入（例如 `proxy_set_header X-Real-IP $remote_addr`） |
| `cf-connecting-ip` | Cloudflare 橙雲透傳的客戶端 IP |
| `forwarded` / `true-client-ip` / `fastly-client-ip` 等 | 其它 CDN / 平臺約定 |

也可以寫你們反代自定義的頭名。

`hops` 是「前面有幾層反向代理」，要和真實部署一致：

| `hops` | 含義 |
| --- | --- |
| `0` | 不看代理頭，`ctx.request.ip` 等於直連地址。Node 前面若還有反代，讀到的多半是代理本機 IP |
| `1` | 一層 Nginx / Caddy 追加了 `X-Forwarded-For` |
| `2` | 例如 CDN 和自家 Nginx 兩層都追加 |

單層 Nginx 反代到 Node 時：

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: {
    mode: 'specify',
    header: 'x-forwarded-for', // [!code highlight]
    hops: 1, // [!code highlight]
  },
});
```

流量只經 Cloudflare 橙雲、且 Node 直接看到 `CF-Connecting-IP` 時：

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: {
    mode: 'specify',
    header: 'cf-connecting-ip', // [!code highlight]
    hops: 1,
  },
});
```

按拓撲對照：

| 你的部署 | 怎麼配 |
| --- | --- |
| 本機直連 / 開發機 | `detect`，或 `specify` 且 `hops: 0` |
| 一層 Nginx → Node | `specify` + `x-forwarded-for`，`hops: 1` |
| CDN + 自家 Nginx | `x-forwarded-for`，`hops` 改成實際層數（常見 `2`） |
| 只經 Cloudflare 橙雲 | `specify` + `cf-connecting-ip`，`hops: 1` |

自測：在路由 action 裡 `ctx.send({ ip: ctx.request.ip })`，本機應看到 `127.0.0.1` 或 `::1` 這類地址。

`hops` 少寫一層，可能讀到上一跳的內網地址；多寫一層，可能讀到客戶端自己偽造的那段。登入異地提醒、按 IP 限流都會歪。

## mount

`mount` 是整站中介軟體列表。每個請求都會按陣列**從前往後**走進去：靠前的先接到請求；若中介軟體在 `await next()` 之後還有程式碼，那段會在後面的邏輯跑完後再執行。

列表裡每一項是一箇中間件，例如你自己寫的 `middleware.web(...)`、[formatError](/zh-TW/web/errors)、以及 `routers('./src/routers')` 掃出來的介面。**順序有意義**：鑑權、訪問日誌通常放前面，`routers(...)` 放靠後。

隻影響某一組 URL 的邏輯，放到 [Router](/zh-TW/web/router) 或單條路由的 mount，不要全塞進 WebApp。

不寫 `mount` 等於空列表：程序能起來，但沒有任何路由，瀏覽器只會得到 404。

下面在現有入口上加一層「打一行耗時日誌」。把 `src/web.ts` 改成：

```typescript
// src/web.ts
import { middleware } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    middleware.web(async (ctx, next) => { // [!code ++]
      const start = Date.now(); // [!code ++]
      await next(); // [!code ++]
      const cost = Date.now() - start; // [!code ++]
      const { method, url } = ctx.request; // [!code ++]
      logger.info(`${method} ${url} ${cost}ms`); // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000, () => {
  console.log('HTTP 服務已啟動');
});
```

再訪問 `/hello`，終端應多出類似 `GET /hello 2ms` 的一行。

若某個全域性中介軟體往 ctx 掛了欄位（例如 `ctx.tenant`），入口檔案裡的 `declare module '@aomex/web'` 必須保留，並且 `WebApp.Infer<typeof app>` 要指向**這一份** `app`。路由若掛了 [response()](/zh-TW/web/response)，`ctx.send` / `ctx.throw` 的形狀會跟著宣告收窄。

把 `routers(...)` 寫在鑑權前面，後面的鑑權可能管不到已經匹配上的路由。中介軟體忘了 `await next()`，請求會停在這一層，瀏覽器一直轉圈或拿不到業務結果。細節見 [中介軟體](/zh-TW/core/middleware)。

## shutdown

程序收到 `SIGTERM` / `SIGINT`（`docker stop`、Ctrl+C、編排滾動釋出）時，WebApp 會先儘量等正在處理的請求做完，再關掉埠。這一段叫優雅關停。

| 子屬性 | 必填 | 做什麼 | 預設 |
| --- | --- | --- | --- |
| `timeout` | 否 | 等待在途請求結束的上限，單位**毫秒**；到期會強制斷開還沒結束的連線 | `5000`（5 秒） |

`timeout` 只寫數字，例如 `10_000` 表示 10 秒，不要寫 `'10s'`。本地開發很少改。生產若有上傳、長輪詢、慢查詢，按最壞一條請求的耗時調大。

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
  mount: [routers('./src/routers')],
});
```

關停期間新請求進不來。負載均衡應先把這臺例項摘掉，再發停止訊號。掛了 WebSocket 時，[WebSocket 應用入口](/zh-TW/websocket/) 裡的 `attach` 會一起排空連線，你不用再綁一套訊號。多程序擴容是 `pm2-runtime` / `clusterListen` / 編排副本 **三選一**，見 [多程序與擴容](/zh-TW/advanced/cluster)。

`timeout` 太短，慢請求會被掐斷。把 `'10s'` 當字串傳入，型別不對。關停後進程若一直不退出，說明還有連線、定時器或服務沒關完，先查 [服務層](/zh-TW/core/service) 的釋放，不要一上來就 `process.exit`。

## 關停前先排空額外連線：`onShutdown`

`app.onShutdown(鉤子)` 登記一段「開始關停時要先做完」的收尾，例如先停止接受新的 WebSocket 握手。它和關閉 HTTP 服務一起進行。返回值是取消登記的函式。

你自己在同一程序裡掛了額外長連線、需要在埠關掉前先通知對方時才寫。只用普通 HTTP 時可以不寫。不要在這裡關掉資料庫、Redis——那些應在請求都結束後，由服務的釋放邏輯處理，見 [服務層](/zh-TW/core/service)。把下面的 `drainMyLongConnections` 換成你自己的排空函式：

```typescript
const stopExtra = app.onShutdown(async () => {
  await drainMyLongConnections();
});
```

在鉤子裡提前斷開資料庫，還在處理的 HTTP 請求會突然失敗。

## body

上傳介面、或開放較大 JSON 的 webhook 之前，先看預設上限夠不夠。這裡限制的是**整站**請求體有多大，和路由上的 [body()](/zh-TW/web/body)「欄位長什麼樣」是兩層事：包太大在進欄位校驗前就會被拒絕。

| 子屬性 | 做什麼 |
| --- | --- |
| `payload` | JSON、表單鍵值對、純文本這類非檔案正文。整包讀進記憶體 |
| `formData` | `multipart/form-data` 上傳 |

兩者都可選；不寫就用下面的預設值。

### payload

適用的 Content-Type：`application/json`、`application/*+json`、`application/csp-report`、`application/x-www-form-urlencoded`、`text/*`。

| 子屬性 | 做什麼 | 預設 | 超限 |
| --- | --- | --- | --- |
| `maxSize` | 整包大小上限。數字表示位元組，也可以寫 `'2mb'` | `'2mb'` | HTTP **413** |

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: {
      maxSize: '1mb', // [!code highlight]
    },
  },
  mount: [routers('./src/routers')],
});
```

欄位校驗失敗是 **422**，包太大是 **413**。只改路由、不改應用級 `body.payload`，超大 JSON 仍可能在解析階段就被拒，或反過來把預設 2mb 放得太大。

### formData

管 multipart 上傳。路由上的 body() 若聲明瞭檔案欄位，會與這裡的上限**取更嚴**的一方。上傳怎麼寫，見 [檔案上傳](/zh-TW/web/attach)。

| 子屬性 | 做什麼 | 預設 |
| --- | --- | --- |
| `maxFileSize` | 單個檔案大小上限（位元組數或 `'20mb'`） | `50mb`（`52428800` 位元組） |
| `maxFiles` | 單次請求允許的檔案個數上限 | `10` |
| `maxFields` | 文本欄位 + 檔案欄位合計個數上限 | `100` |

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb',
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

頭像介面在欄位上寫了 `maxSize('2mb')`，但應用級 `maxFileSize` 仍是 50mb 時，以更嚴的 2mb 為準。反過來，欄位允許 20mb、應用級只給 10mb，超過 10mb 會 **413**。

## envelope

若團隊要求**成功和失敗共用同一種 JSON 外殼**，並且外層 HTTP 固定 **200**（真實狀態碼寫在 body 裡），在 `new WebApp` 上配 `envelope`。路由裡仍照常 `send` / `throw`，框架在把響應交給客戶端之前套上外殼。你不用自己再往 `mount` 裡塞一層。

| 子屬性 | 必填 | 做什麼 |
| --- | --- | --- |
| `content` | 是 | 外殼長什麼樣：用內建槽位或 `envelope.slot` 拼出最終 JSON |
| `description` | 否 | 寫進 OpenAPI 的說明文案 |

`content` 的葉子只能是內建槽或 `envelope.slot`，也可以巢狀普通物件。不要直接塞 `rule.string()`——那種寫法沒有執行時取值來源。

| 內建槽 | 執行時是什麼 |
| --- | --- |
| `envelope.success` | 原來的狀態碼是否小於 400 |
| `envelope.payload` | 套殼前的響應 body |
| `envelope.statusCode` | 套殼前的 HTTP 狀態碼（寫出後外層仍是 200） |

欄位名叫 `data`、`result` 還是 `payload` 由你定：把內建槽掛到哪個鍵上即可。常與 [formatError](/zh-TW/web/errors) 一起用。個別狀態要原樣寫出時，用 `response({ skipEnvelope: true })`。自定義槽、哪些響應不會套殼，見 [響應體套殼](/zh-TW/web/envelope)。

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:9]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
    description:
      '統一業務外殼：success 表示成敗，statusCode 為應用層狀態碼，data 為載荷',
  },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});
```

配好後訪問 `/hello`，HTTP 仍是 200，body 類似：

```json
{ "success": true, "statusCode": 200, "data": { "ok": true } }
```

只配 `envelope`、不配 `formatError` 時，失敗響應仍會進外殼，但 `data` 裡往往是一段純文本，而不是你期望的 `{ code, message }`。客戶端若仍只看 HTTP 狀態碼，會把業務失敗也當成成功。

## listen、http、https

`listen` 才真正把服務綁到埠上。不呼叫它，外面訪問不到。`app.listen(3000)` 走明文 HTTP，等價於先 `app.http({})` 再 `listen`。

`http(options)` / `https(options)` 建立尚未開始監聽的 Node 服務物件。`options` 與 Node 文件一致，例如保活超時。框架會填好自己的請求/響應型別，你不用、也不該改這兩項。

| 方法 | 常改什麼 | 做什麼 |
| --- | --- | --- |
| `http` | `keepAliveTimeout`、`headersTimeout` 等 | 連線保活、等待請求頭的超時，單位毫秒，含義同 [Node HTTP](https://nodejs.org/api/http.html) |
| `https` | `key`、`cert`（或 `pfx` 等） | TLS 私鑰和證書；缺了起不來 HTTPS |

本機開發用 `app.listen(3000)` 即可。若前面有 Nginx 保活，常把 Node 的保活略大於反代：

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

需要同進程掛 WebSocket、或自己拿著 Server 再 `listen` 時，先 `app.http({})`，見 [WebSocket 應用入口](/zh-TW/websocket/)。

生產更常見的是 Nginx / Caddy 終結 TLS，再反代到 Node 的 HTTP——這時務必把 [proxyIP](#proxyip) 配成 `specify`。只有 Node 直接對外提供 HTTPS 時，才在入口讀證書：

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({ // [!code focus:4]
    key: fs.readFileSync(path.resolve('ca', 'cert.key')),
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

證書路徑或許可權不對時，程序啟動就會報錯，而不是等到第一個請求。

可以多次呼叫 `http()` / `https()` 得到多個埠；它們共用同一次訊號關停。多程序擴容不要和這裡疊著用，見 [多程序與擴容](/zh-TW/advanced/cluster)。

## app.on('error') {#apponerror}

介面或中介軟體裡沒接住的錯誤，框架會發出 `error` 事件。預設情況下，不該把細節給客戶端看的錯誤（常見是未標明可公開的 5xx）會打到你傳入的 [logger](/zh-TW/core/logger)。日常看控制台或檔案即可，**不必**為了上報再聽一遍 `error`。

回撥兩個引數：

| 引數 | 含義 |
| --- | --- |
| `err` | 這次沒接住的錯誤，帶 `statusCode`、`message`、`code` 等 |
| `ctx` | 當前請求，可取路徑、請求頭等 |

要做**和打日誌無關**的旁路時才聽，例如按路徑計數。多數入口可以不寫。真要聽時，不要在回撥裡再手寫一套錯誤日誌，更不要改響應體。

```typescript
app.on('error', (err, ctx) => {
  metrics.increment('http_error', {
    path: ctx.request.pathname,
    status: String(err.statusCode),
  });
});
```

把 `metrics.increment` 換成你自己的計數函式。

::: warning
不要在 `app.on('error')` 裡改響應體——這時響應往往已經在寫了。全站統一的 JSON 錯誤形狀用 [formatError](/zh-TW/web/errors)；成功失敗都要同一層外殼、外層固定 200 時用 [響應體套殼](/zh-TW/web/envelope)。
:::

## app.on('exit')

關停做完後，框架會發出 `exit` 事件，引數 `code`：乾淨結束為 `0`；關停鉤子或服務釋放失敗為 `1`。框架**不會**替你呼叫 `process.exit`。連線、定時器、服務釋放都收乾淨後，事件迴圈空了，程序會自己退出。

若你仍然監聽，只適合「明確要按退出碼結束程序」的少數場景。不要在回撥裡堆業務清理——清理放在 Service 的釋放邏輯裡。

```typescript
app.on('exit', (code) => {
  process.exit(code);
});
```

用了 [clusterListen](/zh-TW/advanced/cluster#clusterlisten) 時，各工作程序怎麼退出見該頁。

::: warning
儘量不要靠聽 `exit` 再 `process.exit` 強行收尾。Ctrl+C 或 `SIGTERM` 之後程序掛住，說明還有邏輯或控制代碼沒結束（漏關的資料庫 / Redis、沒清的 `setInterval` 等）。應先查這些釋放步驟。
:::

介面怎麼拆檔案、怎麼登記 GET / POST，接著看 [介面路由](/zh-TW/web/router)。
