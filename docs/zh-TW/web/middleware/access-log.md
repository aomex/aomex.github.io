---
outline: deep
---

# 訪問日誌

介面上線後，你需要知道：哪個 IP 打了哪個路徑、返回了什麼狀態碼、花了多久。這類「每條 HTTP 請求一行」的記錄叫訪問日誌。Nginx 的 [`access_log`](https://nginx.org/en/docs/http/ngx_http_log_module.html) 就是幹這個的；前面沒有反代、或日誌裡要帶上只有進了 Node 才能拿到的欄位（使用者 id、租戶）時，再用應用裡的中介軟體。

`@aomex/access-log` 的 `httpAccessLog()` 在每條 HTTP 請求結束後打一行。本頁只寫 HTTP。已經有能跑的 [Web 應用](/zh-TW/web/)，`src/web.ts` 裡已有 `logger`，並且至少有一條路由方便對照路徑。生產若前面已有 Nginx / 閘道器，優先用邊緣的訪問日誌。

在專案根目錄執行：

```bash
pnpm add @aomex/access-log
```

寫檔案時還會用到專案裡已有的 `@aomex/logger`（腳手架一般已經裝好）。若 `import { FileTransport } from '@aomex/logger'` 報找不到包，再執行 `pnpm add @aomex/logger`。

## 掛在路由前面，終端應多出一行

把 `httpAccessLog()` 放在 `routers` **之前**。請求走完整條後續邏輯（包括 404、校驗 422）之後，才會打出那一行。掛得太靠後，有的早退請求記不全，耗時也對不齊你想看的「整站」。

```typescript
// src/web.ts
import { httpAccessLog } from '@aomex/access-log';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    httpAccessLog(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

什麼都不配時，日誌打到**當前程序的控制台**，一行裡依次是：IP、方法、路徑、狀態碼、耗時、響應體積。在專案根目錄 `pnpm start` 後，請求一條真實路由：

```bash
curl -s http://localhost:3000/users
```

跑 `src/web.ts` 的那個終端裡，應出現類似：

```text
::ffff:127.0.0.1 GET /users 200 12ms 48b
```

具體數字會變。狀態碼顏色不同：2xx 偏綠，4xx 偏黃，5xx 偏紅。路徑在終端裡可能是灰色。檔案或採集裡應以純文本為準。

再故意請求一個不存在的路徑，仍應多出一行，狀態碼是 404。若終端完全沒動靜，先看中介軟體是不是掛在了 `routers` 後面，或是不是把日誌關了（見下文 `disabled`）。

掛在 `routers` **後面**時，很多請求已經結束，訪問日誌中介軟體輪不到，終端會安靜得像沒裝這個包。

訪問日誌適合看流量和耗時，**不要**當成下單、改許可權的唯一審計。那些操作還要寫業務日誌或審計表，見 [日誌](/zh-TW/core/logger)。

## 改一行裡有哪些欄位：`format`

`format` 是這一行的模板。預設相當於：

```text
[ip] [method] [url] [statusCode] [duration] [contentLength]
```

方括號裡的名字會被換成當前請求的真實值。請用 `HttpAccessLogToken` 來拼，避免手寫時把括號或名字寫錯。

| Token | 寫進日誌的內容 |
| --- | --- |
| `HttpAccessLogToken.ip` | 客戶端 IP |
| `HttpAccessLogToken.method` | HTTP 方法，如 `GET` |
| `HttpAccessLogToken.url` | 路徑（含查詢字串） |
| `HttpAccessLogToken.statusCode` | 狀態碼 |
| `HttpAccessLogToken.duration` | 處理耗時 |
| `HttpAccessLogToken.contentLength` | 響應體積 |
| `HttpAccessLogToken.contentType` | 響應的 Content-Type |

生產要對齊採集平臺的欄位順序，或想多看一眼 Content-Type 時再改 `format`。不配就用預設那一串，本地足夠。

```typescript
// src/web.ts
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
    HttpAccessLogToken.contentType, // [!code highlight]
  ].join(' '),
}),
```

再 `curl` 一次，終端那一行末尾應出現 `application/json` 這類型別，而不再是預設的體積。`format` 裡寫了自定義名字（如下一節的 `[userId]`），卻忘了在 `customTokens` 裡提供同名函式時，方括號會原樣留在日誌裡。

## 打到檔案：`transports`

`transports` 決定這一行送到哪裡。每一項是 `@aomex/logger` 的出口例項，不是 `new Logger` 時那種 `{ transport, level }` 寫法。

- 預設：一個控制台出口。本地開發什麼都不配就會在啟動應用的終端裡看到日誌。
- 要落盤、要跟業務日誌分檔案、或要交給採集時再改。
- 傳空陣列 `[]`：什麼都不打，相當於關掉。前面已經有 Nginx、又不想應用再打一遍時，用這個或下面的 `disabled`。

寫到單獨的訪問日誌檔案：

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';
import { FileTransport } from '@aomex/logger';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
  ].join(' '),
  transports: [new FileTransport({ file: './logs/access.log' })], // [!code focus:2]
}),
```

請求幾次後，開啟專案根下的 `logs/access.log`，應能看到同樣格式的行。目錄不存在時，檔案出口會嘗試建立。路徑寫錯或程序沒有寫許可權時，請求本身仍可能成功，但檔案是空的，要去看錯誤日誌。

可以同時給多個出口，例如控制台一份、檔案一份：

```typescript
import { ConsoleTransport, FileTransport } from '@aomex/logger';

httpAccessLog({
  transports: [ // [!code focus:4]
    new ConsoleTransport(),
    new FileTransport({ file: './logs/access.log' }),
  ],
}),
```

空陣列關閉：

```typescript
httpAccessLog({
  transports: [],
}),
```

生產有 Nginx 時，**優先**閘道器的 `access_log`。只有要自定義欄位、或前面沒有反代時，再開應用層落盤，並與業務日誌分成不同檔案，避免檢索時攪在一起。檔案出口更多寫法見 [日誌](/zh-TW/core/logger)。

## 整層關掉：`disabled`

`disabled` 為 `true` 時，中介軟體直接放行，不打任何訪問日誌。

- 預設：`false`。
- 測試環境、或某次排障要臨時靜音，又不想從 `mount` 裡刪掉這一行時用。
- 和 `transports: []` 的效果一樣：都不打日誌。選一種即可。

```typescript
httpAccessLog({
  disabled: true,
}),
```

再 `curl`，終端不應新增訪問日誌行。業務介面仍應正常返回。若你只是想按環境關閉，用 `process.env` 下標，例如 `disabled: process.env['NODE_ENV'] === 'test'`。

## 拼上業務欄位：`customTokens`

預設一行裡沒有使用者 id。日誌是在後續中介軟體和路由跑完之後寫的，所以掛在更裡面的鑑權若已經把身份寫進 `ctx`，這時讀得到。

`customTokens` 是「名字 → 函式」。函式拿到完整 `ctx`，必須返回字串（可以 `async`）。`format` 裡用同樣的名字加方括號，例如函式名叫 `userId`，模板裡寫 `[userId]`。

先配好 [身份認證](/zh-TW/web/auth/)，並保證鑑權中介軟體在訪問日誌的**內側**（全域性訪問日誌在前，路由上的 `authenticate` 在後）。公開介面沒有登入態時，寫成 `-` 這類佔位，避免出現 `undefined`。

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: `${HttpAccessLogToken.method} ${HttpAccessLogToken.url} [userId] ${HttpAccessLogToken.statusCode}`,
  customTokens: { // [!code focus:6]
    userId: (ctx) => {
      const data = ctx.auth?.bearer?.data as { id?: number } | undefined;
      return String(data?.id ?? '-');
    },
  },
}),
```

帶上合法 Bearer 再請求私有介面，日誌裡應出現數字 id；不帶 token 的公開介面應是 `-`。`ctx.auth.bearer.data` 的形狀以你在策略 `onLoaded` 裡返回的物件為準，把上面的 `id` 改成你的欄位名。

自定義函數里不要返回物件。需要多個業務欄位時，就多寫幾個 token，各返回一段字串。

常與 [響應時間](/zh-TW/web/middleware/response-time) 一起用：響應頭裡的 `X-Response-Time` 給瀏覽器和閘道器看，日誌裡的 `duration` 給採集平臺做聚合。即時通道的連線 / 訊息日誌見 [訪問日誌（WebSocket）](/zh-TW/websocket/access-log)，不要把兩套寫法寫進同一個入口。
