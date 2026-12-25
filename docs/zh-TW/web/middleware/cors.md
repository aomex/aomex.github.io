---
outline: deep
---

# 跨域 CORS

前端頁面跑在 `http://localhost:5173`，介面在 `http://localhost:3000`。你用 `curl` 能拿到 JSON，瀏覽器裡頁面指令碼卻讀不到——控制台常見 `blocked by CORS policy`。原因是瀏覽器的同源策略：指令碼預設只能讀**自己這個源**（協議、主機、埠都一樣）返回的內容。

[CORS](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Guides/CORS)（Cross-Origin Resource Sharing，跨源資源共享）是服務端用一組 `Access-Control-*` 響應頭告訴瀏覽器：這個源可以讀這份響應。對 POST、帶自定義頭這類「非簡單」請求，瀏覽器還會先發一次 **預檢**（OPTIONS），問能不能用這個方法和這些請求頭。

`@aomex/cors` 的 `cors()` 負責寫這些頭，並處理預檢。先保證 [Web 應用](/zh-TW/web/) 能起來；沒有 [介面路由](/zh-TW/web/router) 時跨域頭仍能寫上，你只能看到 404。

在專案根目錄執行：

```bash
pnpm add @aomex/cors
```

## 掛在路由前面，再用 curl 看響應頭

`mount` 就是把中介軟體或路由按順序掛到應用上。`cors()` 要放在 `routers(...)` **前面**：成功響應、404、校驗失敗 422 都會帶上 CORS 頭。掛到路由後面時，業務已經報錯結束，預檢和錯誤體可能缺頭，前端只會看到「跨域失敗」，把真正的 422 蓋住。

開啟 `src/web.ts`，保留原來的 `logger` / `language` / `proxyIP`，只改 import 和 `mount`：

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

本地前後端不同埠、**請求不帶 Cookie** 時，無參 `cors()` 會把請求頭裡的 `Origin` 回寫到 `Access-Control-Allow-Origin`，一般夠用。業務照常 `ctx.send`。

腳手架用 `pnpm start`。沒有這個指令碼時，在專案根目錄執行：

```bash
node --import tsx/esm --watch src/web.ts
```

另開一個終端，假裝瀏覽器帶上 Origin：

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

成功時響應頭裡能看到類似：

```http
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
```

瀏覽器開啟前端頁去調這個介面，Network 裡該請求也應有 `Access-Control-Allow-Origin`。

再模擬一次預檢：

```bash
curl -i -X OPTIONS \
  -H 'Origin: http://localhost:5173' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

成功時狀態碼是 **204**，並帶上 `Access-Control-Allow-Origin` 和 `Access-Control-Allow-Methods`。沒有 `Access-Control-Request-Method` 的 OPTIONS **不算**預檢，會繼續往下走，多半得到 404。

瀏覽器報跨域時，先核對 `cors()` 是否寫在 `routers('./src/routers')` 前面。掛載順序的通用規則見 [中介軟體](/zh-TW/core/middleware)。

請求沒有 `Origin`（終端直接開啟地址、服務端互相呼叫）時，中介軟體**不會**寫 `Access-Control-Allow-Origin`。`Origin: null`（沙箱 iframe 等）一律不授予 CORS。無參 `cors()` 等於任意網頁都能讀你的響應，本機聯調可以，**生產請改成白名單**。

## Cookie 登入必須寫明允許哪幾個源

`credentials` 表示這次跨域要不要允許瀏覽器帶上憑證（Cookie、`Authorization` 頭、客戶端證書）。預設 `false`。前端 `fetch` 要寫成 `credentials: 'include'`（或 XHR 的 `withCredentials`），兩邊都開才帶得上 Cookie。

前端和 API **不同源**，又要用 [Session](/zh-TW/web/auth/auth-session-strategy) 這類 Cookie 登入時，改成 `true`。只把 token 放在 `Authorization` 頭、不依賴 Cookie 時，通常保持預設即可。

開了 `credentials: true` 之後，必須配 `origin` 或開啟 `allowLocalhost`，否則應用起不來；也不能再靠無參回寫，也不能寫 `origin: '*'`。規範和瀏覽器都不接受「任意源 + 憑證」。

把 `src/web.ts` 裡的 `cors()` 換成：

```typescript
// src/web.ts 的 mount 裡
cors(), // [!code --]
cors({ // [!code ++]
  origin: 'https://app.example.com', // [!code ++]
  credentials: true, // [!code ++]
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code ++]
  exposeHeaders: ['X-Request-Id'], // [!code ++]
}), // [!code ++]
```

```bash
curl -i -H 'Origin: https://app.example.com' http://localhost:3000/users
```

成功時除了 `Access-Control-Allow-Origin: https://app.example.com`，還會有 `Access-Control-Allow-Credentials: true`。名單外的 Origin（例如 `https://evil.example`）這兩項都不會出現，頁面指令碼讀不到 body。

`credentials` 也可以寫成函式。返回 `true` 時同樣必須已經配好允許來源；漏配會在**請求階段**拋錯：

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: (ctx) => { // [!code highlight]
    return ctx.request.pathname.startsWith('/api/');
  },
}),
```

Session 還要掛 [CSRF](/zh-TW/web/security/csrf)，並讓前端 `fetch` 使用 `credentials: 'include'`。只開 CORS 憑證、不掛 CSRF 時，別的網站仍可能借用瀏覽器裡的登入 Cookie 發寫請求。`allowHeaders`、`exposeHeaders` 的用法見後面「預檢允許哪些方法、哪些請求頭」。

## 允許哪些前端：`origin`

`origin` 決定響應頭 `Access-Control-Allow-Origin` 寫成什麼，也就是**哪些頁面源可以讀你的 API**。

| 寫法 | 不配或這樣寫會怎樣 | 什麼時候用 |
| --- | --- | --- |
| 不寫 `origin`，也不開 `allowLocalhost` | 未開憑證時，回寫請求裡的 `Origin` | 本機聯調、不帶 Cookie 的公開介面 |
| 字串，一個具體源 | 只有這個源能過 | 生產只有一個前端域名 |
| 字串陣列 | 只有名單裡的源能過 | App、管理端各一個域名 |
| 帶 `*` 的模式 | 按後面的通配規則匹配 | 多環境子域共用一個父域 |
| 函式 | 按請求算出允許的源 | 名單在資料庫裡，或要按路徑區分 |
| `'*'` | 寫死 `Access-Control-Allow-Origin: *` | 完全公開、**不開**憑證的只讀介面 |
| `''` | 顯式關閉 CORS | 某套環境要關掉跨域 |

沒有 `*` 時，條目必須和瀏覽器發來的 Origin **整串一致**：協議、主機、埠都要對上，不要帶路徑，不要帶末尾 `/`。寫成 `HTTPS://App.Example.com` 或 `https://app.example.com:443`，對不上 `https://app.example.com`，就不會放行。

```typescript
cors({
  origin: 'https://app.example.com',
}),
```

命中後回寫的是**請求裡的 Origin**。沒命中時不寫 CORS 頭，請求仍會進路由；瀏覽器那邊表現為跨域失敗。

App 和管理端分域名時：

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

`https://app.example.com.evil.com` 這種「後面多一截」的源不應命中。空陣列 `origin: []` 表示任何業務源都過不了；若同時還開了 `allowLocalhost`，只有本機源能過。

名單要按請求現算時，用函式。返回具體源表示允許；`undefined` 表示這次不啟用 CORS；`''` 表示顯式關閉。函式可以是 `async`。

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
}),
```

開了憑證時，不要「不管是誰，把請求 Origin 原樣返回」。返回值必須是規範 Origin；`HTTPS://app.example.com` 這種寫法不會授予 CORS。

## 子域通配、寫死 `*`、顯式關掉

多套前端共用父域時，字串或數組裡可以寫 `*`。`*` 必須**單獨佔一段**（左右是 `.`、`/`、`:` 或字串兩端），並且只匹配**不含點**的一段字元。

- `*.example.com` 能放行 `https://app.example.com`，也能放行 `http://bar.example.com:8080`。
- **不能**放行主域 `https://example.com`，也**不能**放行 `https://a.b.example.com`。要放行兩級就寫 `*.*.example.com`。
- 模式**不含** `://`：只比主機名。模式**含** `://`：協議、埠都要對上。
- `*example.com`、`ex*mple.com` 這種粘連寫法永遠不命中。
- `origin: ['*']` **不是**「允許全部」，也永遠不命中。要寫死 `*`，必須用字串 `origin: '*'`，並且不能開憑證。

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  credentials: true,
}),
```

只寫通配字串也可以：

```typescript
cors({
  origin: '*.example.com',
  credentials: true,
}),
```

前端是 `https://example.com`、你只寫了 `*.example.com` 時，預檢會失敗。用 `curl` 帶上真實 Origin 看有沒有允許頭。

完全公開、不帶 Cookie 的只讀介面可以 `origin: '*'`，這時不要求請求帶 Origin。開了 `credentials` 再寫 `*`，建立時就會拋錯。某套環境要徹底關掉跨域，寫 `origin: ''`；即使同時開了 `allowLocalhost`，本機 Origin 也不會被放行。

```typescript
cors({
  origin: '*',
}),
```

```typescript
cors({
  origin: '',
}),
```

## 本機開發：`allowLocalhost`

線上域名寫在 `origin` 裡，本機前端卻是 `http://localhost:5173`。開啟 `allowLocalhost` 後，主機是 `localhost`、`*.localhost`、`127.0.0.1` 或 `::1`，且協議是 `http:` 或 `https:` 時放行，任意埠都可以。預設 `false`。

只開這一項、不寫 `origin` 時，只放行本機，不會回寫任意外網站點。它代替不了生產 `origin`。生產務必關掉：

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
}),
```

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

應看到 `Access-Control-Allow-Origin: http://localhost:5173`。帶 `https://evil.com` 則沒有這行。`origin: ''` 或函式返回空串時，本機開關也不會再生效。

## 預檢允許哪些方法、哪些請求頭

### `allowMethods`

預檢會問接下來要用的方法允不允許。`allowMethods` 寫進 `Access-Control-Allow-Methods`。預設 `GET,HEAD,QUERY,PUT,POST,DELETE,PATCH`。陣列或逗號字串都可以。寫成 `allowMethods: undefined` 時，預檢響應裡**不會**帶這個頭。

```typescript
cors({
  origin: ['https://app.example.com', 'https://admin.example.com'],
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

這裡隻影響瀏覽器預檢。預檢允許了 DELETE，不代表沒掛鑑權的刪除介面就安全了。一般保持預設即可；只有明確不想宣告方法列表時才寫 `undefined`：

```typescript
cors({
  origin: 'https://app.example.com',
  allowMethods: undefined,
}),
```

### `allowHeaders`

預檢還會問要帶哪些請求頭。`allowHeaders` 寫進 `Access-Control-Allow-Headers`。不配時，把瀏覽器預檢裡的 `Access-Control-Request-Headers` 原樣抄回去。Session + CSRF 時通常要放行 `Content-Type` 和 `x-csrf-token`；Bearer 再加 `Authorization`。

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: x-csrf-token' \
  http://localhost:3000/users
```

漏寫 `x-csrf-token` 時，瀏覽器預檢失敗，真正的 POST 發不出去，看起來像 CSRF 或登入壞了。

### `exposeHeaders`

瀏覽器預設只讓頁面指令碼讀少數安全響應頭。介面若返回 `X-Request-Id`，前端 `response.headers.get('X-Request-Id')` 預設是 `null`，除非服務端寫了 `Access-Control-Expose-Headers`。預設不設定。說明見 [MDN：Access-Control-Expose-Headers](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Reference/Headers/Access-Control-Expose-Headers)。

```typescript
cors({
  origin: 'https://app.example.com',
  exposeHeaders: ['X-Request-Id', 'Content-Encoding'],
}),
```

帶 Origin 的 GET 響應裡能看到這個頭。只在 Network 裡能看到自定義頭、前端程式碼卻讀不到，就是漏了這一項。

### `maxAge`

預檢成功後，瀏覽器可以把允許的方法和頭快取一段時間。`maxAge` 對應 `Access-Control-Max-Age`，單位是**秒**，也可以寫成 `'3600'`。預設 `3600`。只出現在預檢響應裡。本地剛改完配置卻還按舊結果走，可臨時設 `-1`；生產可以拉長到一天 `86400`。改完允許的頭或方法後，已快取的瀏覽器要等到過期才會看到新規則。

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
}),
```

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
}),
```

對 OPTIONS 看 `Access-Control-Max-Age`。本地改了 `allowHeaders` 卻不生效，先把 `maxAge` 設成 `-1`，或清掉瀏覽器快取再試。

## 跨源隔離和內網訪問

普通 JSON API、普通管理後臺不要開下面兩項。

`secureContext` 給需要 `SharedArrayBuffer` 的頁面加上跨源隔離頭：`Cross-Origin-Opener-Policy: same-origin` 和 `Cross-Origin-Embedder-Policy: require-corp`。預設 `false`。誤開後，跨域圖片、指令碼若沒配合適的 CORP 頭會載入失敗。見 [SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer)。

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true, // [!code highlight]
}),
```

`privateNetworkAccess` 處理 Chrome 的 [Private Network Access](https://wicg.github.io/private-network-access/)：公網頁訪問使用者內網介面時，預檢會帶 `Access-Control-Request-Private-Network`。開啟後回 `Access-Control-Allow-Private-Network: true`。預設 `false`。

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  privateNetworkAccess: true, // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Private-Network: true' \
  http://localhost:3000/users
```

開啟後預檢應有該允許頭；普通 GET 不會帶。把**所有**會在瀏覽器裡調這個 API 的源都寫進 `origin`，包括文件站和管理端。本地 Session 把線上域名寫進 `origin` 並開啟 `allowLocalhost`；生產關掉本機開關。安全響應頭見 [Helmet](/zh-TW/web/security/helmet)。
