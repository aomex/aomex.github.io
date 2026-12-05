---
outline: deep
---

# Web 應用入口

把 HTTP 服務跑起來：`new WebApp` 填齊必填項，用 `routers('./src/routers')` 掛上路由。這一頁只講**應用級配置**——每個欄位、以及物件裡的子屬性做什麼、什麼時候改、配錯會怎樣。路由裡怎麼 `send` / `throw` / `redirect`，見 [約束響應](/zh-TW/web/response)。

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')], // [!code highlight]
});

app.listen(3000, () => {
  console.log('HTTP 服务已启动');
});

declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

`new WebApp({ ... })` 裡漏掉 **logger、language、proxyIP** 任一必填項，編譯器會直接報錯。`mount`、`shutdown`、`body`、`envelope` 是可選的——不寫就用框架預設或空佇列。業務服務見 [服務層](/zh-TW/core/service)。

::: warning
全域性 mount 裡用 `middleware.web` 往 ctx 掛了欄位，卻沒寫上面的 `declare module` 時，執行時有值、型別裡沒有，業務裡容易到處 as。
:::

```bash
node --import tsx/esm --watch src/web.ts
```

瀏覽器開啟 [http://localhost:3000](http://localhost:3000) 即可。建議把啟動命令寫進 package.json 的 scripts，團隊統一用 `pnpm start`。

下面欄位都在 `new WebApp({ ... })` 裡動。路由只管「這條路徑做什麼」；這些是「整站怎麼跑」。

## logger

`logger` 是 [`Logger`](/zh-TW/core/logger) 例項（`new Logger({ transports })`）。業務程式碼直接 `import { logger } from '@/services/logger.service'`；`ctx.logger` 與它是**同一引用**，留給第三方中介軟體和 app 內中介軟體用。

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
});
```

首次寫日誌時懶連線；App 關停時會經內部生命週期自動銷燬。沒接住的異常**預設**也會打到這份 logger（一般不用再聽 [app.on('error')](#apponerror) 去補日誌）。快取見 [`Caching`](/zh-TW/core/cache)。

## language

決定 **body() / query() 校驗失敗、框架內建提示**用哪種語言。管的是框架側文案，不是前端 Ant Design / Day.js 的 locale，也不是業務詞條——業務多語言見 [高階：業務國際化](/zh-TW/advanced/i18n)。

物件裡有這些子屬性：

| 子屬性     | 出現在             | 做什麼                                         |
| ---------- | ------------------ | ---------------------------------------------- |
| `mode`     | 必填               | `'fixed'` 整站一種語；`'dynamic'` 按請求頭協商 |
| `language` | 僅 `fixed`         | 固定使用的語言碼（如 `zh-CN`）                 |
| `header`   | 僅 `dynamic`，可選 | 讀哪個請求頭；預設 `accept-language`           |
| `fallback` | 僅 `dynamic`，必填 | 頭缺失或都不認識時的兜底語言碼                 |

語言碼寫連字元：`zh-CN`、`en-US`（別寫 `zh_CN`）。`zh_CN`、`zh-cn` 等別名會歸一到規範碼。

### mode: 'fixed'

內網後臺、單語種 SaaS——不必讀請求頭。這時必須寫 `language`，不要寫 `header` / `fallback`。

```typescript
language: {
  mode: 'fixed', // [!code highlight]
  language: 'zh-CN',
},
```

### mode: 'dynamic'

公開多端 API，按請求協商。這時必須寫 `fallback`；`header` 可省略（預設 `accept-language`）。

`header` 決定讀哪個頭、以及怎麼解析：

| `header`                    | 怎麼解析               | 什麼時候用           |
| --------------------------- | ---------------------- | -------------------- |
| `'accept-language'`（預設） | 按 RFC `q` 排序        | 瀏覽器、標準客戶端   |
| `'x-language'` 等自定義頭   | 逗號分隔，一般忽略 `q` | App 自己約定的語言頭 |

按 Accept-Language：

```typescript
language: {
  mode: 'dynamic', // [!code highlight]
  header: 'accept-language',
  fallback: 'zh-CN', // [!code highlight]
},
```

自定義頭：

```typescript
language: {
  mode: 'dynamic',
  header: 'x-language', // [!code highlight]
  fallback: 'zh-CN',
},
```

自測：

```bash
curl -H 'Accept-Language: en-US' http://localhost:3000/users
```

::: warning
別在很晚的中介軟體裡才設語言——前面的 body() / query() 可能已經按預設語報過錯了；交給 `WebApp.language` 才能罩住框架文案。Console 側只能寫死字串，見 [Console 應用入口](/zh-TW/console/#language)。
:::

## proxyIP

填充 `ctx.request.ip`。限流、風控、審計都讀這個欄位——配錯等於看錯人。

| 子屬性   | 出現在             | 做什麼                                                        |
| -------- | ------------------ | ------------------------------------------------------------- |
| `mode`   | 必填               | `'detect'` 探測常見代理頭；`'specify'` 按指定頭與層數嚴格取值 |
| `header` | 僅 `specify`，必填 | 讀哪個代理 IP 頭                                              |
| `hops`   | 僅 `specify`，必填 | 前置反向代理層數（決定從代理頭裡取哪一段）                    |

### mode: 'detect'

本機 `tsx`、單測；前面有沒有反代不確定，先能跑通。框架會探測 `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP` 等常見頭——**可被客戶端偽造**，只適合本地 / 測試。

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
公網生產別長期用 detect：客戶端能偽造常見代理頭，限流和審計會認錯人。上線應改 `specify` 並只信自家反代寫的頭。
:::

### mode: 'specify'

公網生產用這個。必須同時寫 `header` 和 `hops`。

`header` 常用取值：

| `header`                                               | 典型來源                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| `x-forwarded-for`                                      | Nginx / Caddy 追加（最常見）                                 |
| `x-real-ip`                                            | 反代覆蓋寫入（如 `proxy_set_header X-Real-IP $remote_addr`） |
| `cf-connecting-ip`                                     | Cloudflare 透傳的真實客戶端 IP                               |
| `forwarded` / `true-client-ip` / `fastly-client-ip` 等 | 其它 CDN / 平臺約定                                          |

也可以寫你們反代自定義的頭名。

`hops` 是前置反向代理層數，要和真實拓撲一致：

| `hops` | 含義                                                                                   |
| ------ | -------------------------------------------------------------------------------------- |
| `0`    | 忽略代理頭，`request.ip` = `socket.remoteAddress`（直連；若經反代則多半是代理本機 IP） |
| `1`    | 單層 Nginx / Caddy 追加 `X-Forwarded-For`                                              |
| `2`    | CDN + 自家 Nginx 兩層都追加                                                            |

從代理頭**右側**擷取 n 段，再取其中最左的合法 IP，用來防客戶端在左側偽造。配錯 hops 會讀到上一跳內網地址或 CDN 節點，登入異地提醒等風控都會歪。

```typescript
proxyIP: {
  mode: 'specify', // [!code highlight]
  header: 'x-forwarded-for', // [!code highlight]
  hops: 1, // [!code highlight]
},
```

按拓撲對照：

| 拓撲                       | 怎麼配                                       |
| -------------------------- | -------------------------------------------- |
| Node 直連公網 / 開發機直連 | `detect`，或 `specify` 且 `hops: 0`          |
| 單層 Nginx → Node          | `specify` + `x-forwarded-for`，`hops: 1`     |
| CDN + 自家 Nginx           | `x-forwarded-for`，`hops: 2`（按實際層數改） |
| 流量只經 Cloudflare        | `specify` + `cf-connecting-ip`，`hops: 1`    |

```typescript
proxyIP: {
  mode: 'specify',
  header: 'cf-connecting-ip', // [!code highlight]
  hops: 1,
},
```

## mount

`mount` 是整站中介軟體佇列：每個請求都會按陣列順序走進來（洋蔥模型，可在 `await next()` 前後做事）。跨域、全站鑑權、訪問日誌、以及 `routers('./src/routers')` 掃出來的介面，都掛在這裡。

數組裡每一項是一箇中間件 token：`middleware.web(...)`、`formatError(...)`、`routers(...)` 等。**順序有意義**——靠前的先進入、後離開；通常把鑑權 / 日誌放在前面，`routers(...)` 放在靠後。

隻影響某一組 URL 的邏輯，請放到 [Router](/zh-TW/web/router) 或單條路由的 mount，別全塞進 WebApp。

```typescript
import { middleware } from '@aomex/common';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:9]
    middleware.web(async (ctx, next) => {
      // [!code highlight]
      const start = Date.now();
      await next();
      const cost = Date.now() - start;
      const { method, url } = ctx.request;
      logger.info(`${method} ${url} ${cost}ms`);
    }),
    routers('./src/routers'),
  ],
});
```

全域性中介軟體往 ctx 掛了欄位（例如 `ctx.tenant`）後，務必在入口檔案寫 `declare module '@aomex/web' { namespace WebApp { interface Props ... } }`，業務型別才能看見。路由若掛了 [response()](/zh-TW/web/response)，`ctx.send` / `ctx.throw` 的 body 形狀會跟著宣告收窄。

不寫 `mount` 等於空佇列：程序能起來，但沒有任何路由，瀏覽器只會打到框架預設的未匹配行為。

## shutdown

程序收到 `SIGTERM` / `SIGINT`（例如 `docker stop`、Ctrl+C、K8s 滾動釋出）時，WebApp 會做**優雅關停**：`onShutdown` 鉤子與 `server.close()` 並行 → 超時則強制斷開 → 銷燬 `combineServices` 已登記袋與 `registerLifecycle` → 觸發 **`exit` 事件**。資源釋放乾淨後進程應能自然退出；**儘量不要**靠 [app.on('exit')](#apponexit) 裡 `process.exit` 硬退——掛起說明還有邏輯沒結束。

| 子屬性    | 必填 | 做什麼                                                 | 預設           |
| --------- | ---- | ------------------------------------------------------ | -------------- |
| `timeout` | 否   | 等待在途請求結束的上限；到期強制 `closeAllConnections` | `5000`（毫秒） |

`timeout` 只接受**毫秒數字**（如 `10_000`），不要寫 `'10s'`。本地開發很少改；生產若有上傳、長輪詢、慢查詢，可按最壞請求耗時調大。

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
});
```

關停期間新請求進不來——負載均衡應先摘掉例項再發訊號。掛了 WebSocket 時，`WebsocketApp.attach` 會登記關停鉤子，與 `server.close` 並行排空連線——你不用自己再綁一套訊號。

## body

上傳介面或開放大 JSON 的 webhook 前，先看預設夠不夠；不夠就在應用級收緊或放寬。這是**整站**請求體解析上限，和路由上的 [body()](/zh-TW/web/body) 校驗是兩層事。

| 子屬性     | 做什麼                                                     |
| ---------- | ---------------------------------------------------------- |
| `payload`  | 非檔案請求體（JSON / urlencoded / text）的限制；整包進記憶體 |
| `formData` | `multipart/form-data` 上傳限制                             |

兩者都可選；不寫就用下表預設。

### payload

適用 Content-Type：`application/json`、`application/*+json`、`application/csp-report`、`application/x-www-form-urlencoded`、`text/*`。

| 子屬性    | 做什麼                                          | 預設    | 超限         |
| --------- | ----------------------------------------------- | ------- | ------------ |
| `maxSize` | 整包大小上限；數字為位元組，或 `'2mb'` 這類字串 | `'2mb'` | HTTP **413** |

```typescript
body: {
  payload: {
    maxSize: '1mb', // [!code highlight]
  },
},
```

::: tip
開放 webhook 或大 JSON 前先看預設配額：整包先進記憶體，超限是 **413**，和校驗失敗的 **400** 不是一回事；只改路由、不改應用級 `body.payload` 往往不夠。
:::

### formData

管 multipart 上傳。路由上的 body() 若聲明瞭檔案欄位，會與這裡的上限**取更嚴**的一方。上傳細節見 [檔案上傳](/zh-TW/web/attach)。

| 子屬性        | 做什麼                                | 預設                      |
| ------------- | ------------------------------------- | ------------------------- |
| `maxFileSize` | 單個檔案大小上限（位元組數或 `'20mb'`） | `50mb`（`52428800` 位元組） |
| `maxFiles`    | 單次請求允許的檔案個數上限            | `10`                      |
| `maxFields`   | 文本欄位 + 檔案欄位合計個數上限       | `100`                     |

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: {
    // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb', // [!code highlight]
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

## envelope

需要**成功和失敗共用同一種 JSON 外殼**、外層 HTTP 固定 **200**（真實狀態碼寫在 body 裡）時，在 `new WebApp` 上配 `envelope`。路由裡仍照常 `send` / `throw`，框架在寫出前套殼。

| 子屬性        | 必填 | 做什麼                                                          |
| ------------- | ---- | --------------------------------------------------------------- |
| `content`     | 是   | 套殼結構宣告樹：用內建槽位 / `envelope.slot` 拼出最終 JSON 形狀 |
| `description` | 否   | 寫進 OpenAPI 的說明文案                                         |

`content` 的葉子只能是內建槽或 `envelope.slot`，也可以巢狀普通物件；別直接塞 `rule.string()`——沒有執行時取值來源。

| 內建槽                | 執行時含義                                 |
| --------------------- | ------------------------------------------ |
| `envelope.success`    | 原狀態碼是否 `< 400`                       |
| `envelope.payload`    | 套殼前的響應 body                          |
| `envelope.statusCode` | 套殼前的 HTTP 狀態碼（寫出後外層仍是 200） |

欄位名叫 `data`、`result` 還是 `payload` 由你定：把內建槽掛到哪個鍵上即可。常與 [formatError](/zh-TW/web/errors) 一起用。個別狀態要裸響應時用 `response({ skipEnvelope: true })`。完整規則（自定義 slot、自動跳過重定向 / 204 / SSE 等）見 [響應體套殼](/zh-TW/web/envelope)。

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  envelope: {
    // [!code focus:9]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
    description:
      '统一业务外壳：success 表示成败，statusCode 为应用层状态码，data 为载荷',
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

配了 `envelope` 後，框架會自動在全域性中介軟體最外層插入套殼邏輯（OpenAPI 生成也會跟著收成 200 外殼）。不需要自己再手寫一層 mount。

## listen、http、https

`listen` 真正把 HTTP 服務綁到埠上；不呼叫它，程序裡只有 App 物件，外面訪問不到。`app.listen(port)` 等價於 `app.http({}).listen(port)`，走明文 HTTP。

`http(options)` / `https(options)` 建立 Node 的 `http.Server` / `https.Server`（尚未 listen）。`options` 跟 Node 原生一致，框架會注入自己的 `IncomingMessage` / `ServerResponse`，你不用也不該覆蓋這兩項。

常見會動的項：

| 方法    | 常改選項                     | 做什麼                                         |
| ------- | ---------------------------- | ---------------------------------------------- |
| `http`  | `keepAliveTimeout` 等        | 連線保活、超時等（單位毫秒，含義同 Node 文件） |
| `https` | `key`、`cert`（或 `pfx` 等） | TLS 私鑰與證書；缺了起不來 HTTPS               |

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

需要同進程掛 WebSocket、或自己控制 `Server` 選項時，先 `app.http({})` 拿到 server，再 `listen`（見 [WebSocket 應用入口](/zh-TW/websocket/)）。

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({
    key: fs.readFileSync(path.resolve('ca', 'cert.key')), // [!code highlight]
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

生產更常見的是 Nginx / Caddy 終結 TLS，反代到 Node HTTP——同時要配準 proxyIP。

多次呼叫 `http()` / `https()` 會建立多個 Server，共用同一套訊號關停；關掉最後一個 Server 時才會銷燬已登記的 services / lifecycle。多程序擴容是 `pm2-runtime` / `clusterListen` / replicas **三選一**，見 [多程序與擴容](/zh-TW/advanced/cluster)。

## app.on('error')

action / 中介軟體裡沒接住的異常，框架會 `emit('error', err, ctx)`，並**預設**按 `expose` 決定要不要打 `logger.error`（`expose: true` 的公開 4xx 不刷髒日誌）。日常觀測走你傳入的 [logger](/zh-TW/core/logger) 及其出口（控制台、檔案、SentryTransport 等）即可——**不必**為了上報再聽一遍 `error`。

回撥兩個引數：

| 引數  | 含義                                                         |
| ----- | ------------------------------------------------------------ |
| `err` | 未接住的 `HttpError`（含 `statusCode`、`expose`、`code` 等） |
| `ctx` | 當前請求上下文（可取 path、headers 等）                      |

什麼時候才監聽：要做**與日誌無關**的旁路（例如按路徑打點、熔斷計數）。多數入口可以不寫；真要聽時也別在回撥裡再手寫一套「錯誤日誌」，更別改響應體。

::: warning
**別在這裡改響應體**——時機往往已經晚了，容易和已寫出的響應打架。全站統一的 JSON 錯誤形狀用 [formatError](/zh-TW/web/errors)；成功失敗都要同一層外殼、外層固定 200 時用 [響應體套殼](/zh-TW/web/envelope)。
:::

## app.on('exit')

關停跑完後，框架會 `emit('exit', code)`，但**不會**替你 `process.exit`。事件迴圈空了（連線、定時器、`onDestroy` / `registerLifecycle` 都收乾淨）程序會**自己退出**——這才是正常路徑。

若你仍然寫了監聽，也只適合「明確要按退出碼強制結束程序」的少數場景；不要在回撥裡堆業務清理——清理應放在 Service `onDestroy` / `registerLifecycle`。

```typescript
app.on('exit', (code) => {
  // code：干净结束为 0；onShutdown 或服务销毁失败为 1
  process.exit(code);
});
```

用了 [clusterListen](/zh-TW/advanced/cluster#clusterlisten) 時，各 worker 的退出約定見該頁。

::: warning
**儘量不要**聽 `exit` 再 `process.exit` 強行收尾。Ctrl+C / `SIGTERM` 之後程序掛住，說明還有邏輯或控制代碼沒正常結束（漏關的 DB / Redis、沒清的 `setInterval`、服務 `onDestroy` 沒跑完等）。應先查生命週期，而不是用 `process.exit` 蓋過去。
:::

## 下一步

- [介面路由](/zh-TW/web/router)：按檔案拆 URL 與 HTTP 動詞；action 裡 `send` / `throw` / `redirect`
- [約束響應](/zh-TW/web/response)：宣告狀態碼與 body 形狀，收窄型別並寫進 OpenAPI
- [query](/zh-TW/web/query) / [params](/zh-TW/web/params) / [body](/zh-TW/web/body)：入參校驗三件套
- [服務端推送 SSE](/zh-TW/web/sse)：`ctx.sse` / stream / 斷線續傳
- [錯誤格式](/zh-TW/web/errors)：`ctx.throw` 後的 JSON 錯誤體
- [響應體套殼](/zh-TW/web/envelope)：統一 JSON 外殼、外層 HTTP 200
- [多程序與擴容](/zh-TW/advanced/cluster)：`pm2-runtime` / `clusterListen` / replicas 三選一
