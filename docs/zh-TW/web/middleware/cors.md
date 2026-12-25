---
outline: deep
---

# 跨域 CORS

讓瀏覽器裡的前端頁面能合法請求你的 API：開發時前後端分埠要過預檢；生產時要收緊「允許哪幾個 origin」，需要 Cookie 時還要配上 credentials。

```bash
pnpm add @aomex/cors
```

## 掛在 routers 之前

`cors()` 在中介軟體階段寫 Access-Control-* 響應頭，讓瀏覽器允許跨源讀響應體。必須掛在 `routers` **之前**，全站響應（含 4xx/5xx）才會帶頭，否則預檢過了、業務報錯時前端卻讀不到錯誤體。

```typescript
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    cors(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
CORS 掛在 routers **後面** 時，404 和校驗 422 可能缺頭，瀏覽器報「跨域」會把真因蓋住。
:::

本地前後端不同埠、**又不帶 Cookie** 時，無參 `cors()` 會反射請求頭裡的 Origin，一般夠用。一旦要跨域帶 Cookie（[Session](/zh-TW/web/auth/auth-session-strategy)），就必須把線上域名寫進 `origin`（本機可用 `allowLocalhost` 加成），見下一節。

cors() 返回普通 WebMiddleware，不往 ctx 上掛新欄位；業務 action 裡照常寫，跨域由響應頭解決。瀏覽器裡成功時能看到 Access-Control-Allow-Origin；帶 Cookie 的場景還要 Access-Control-Allow-Credentials: true，且 **不能** 用 origin: '*'。`Origin: null` 一律不授予 CORS（沙箱可偽造該值）。

## Cookie 登入：必須顯式允許來源

`credentials: true`（或函式返回 `true`）時：

- **必須**顯式配置允許來源：線上域名寫在 `origin`（具體域名、白名單 / 通配、或返回具體來源的函式）；本機開發再加 `allowLocalhost: true`，不必把 localhost 塞進業務白名單。兩者都沒有會拋錯
- **禁止**依賴無參 cors() 的預設反射——漏配會在建立或請求階段直接拋錯
- **禁止** `origin: '*'`（瀏覽器也不認這種組合）

前端還要帶 `Authorization`、`x-csrf-token` 時，用 `allowHeaders` 放行；要讓前端指令碼讀到 `X-Request-Id` 等自定義頭，用 `exposeHeaders`。

```typescript
cors({
  origin: 'https://app.example.com', // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'],
  exposeHeaders: ['X-Request-Id'],
});
```

::: warning
開了 credentials 卻既不寫 `origin` 也不開 `allowLocalhost`，或把 origin 寫成 `*`，應用起不來或一請求就拋錯——這是有意攔住「反射任意 Origin + Cookie」的危險預設。
:::

Session 還要掛 [CSRF](/zh-TW/web/security/csrf)，並讓前端 `fetch` 使用 `credentials: 'include'`。完整鏈路見 [Session 策略](/zh-TW/web/auth/auth-session-strategy)。

## 多套前端白名單

App 與管理端分域名時，`origin` 可以直接給陣列；命中才回寫請求裡的 Origin，未命中等於不啟用 CORS。字串與陣列共用同一套匹配：無 `*` 時按完整 Origin **精確**匹配（會做 URL 規範化，再比 `url.origin`）。

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

也可用函式按請求返回具體 origin（命中白名單才回寫；未命中返回 `undefined` 表示不啟用 CORS）：

```typescript
cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
});
```

## 子域萬用字元

多環境前端共用父域時，不必把每個子域寫進白名單。`origin` 字串或陣列裡可用 `*`，且 `*` 必須**獨佔一個標籤**（兩側是邊界），匹配除 `.` 以外的連續字元——例如 `*.example.com` 能放行 `https://app.example.com`，但**不會**命中 apex `https://example.com`，也**不會**命中多級 `https://a.b.example.com`（要多級就寫 `*.*.example.com`）。

- 模式**不含** `://`：只比 hostname（任意協議 / 埠，只要主機對上）
- 模式**含** `://`：比完整 Origin（協議、埠都要對上）
- `*example.com` 這類粘連寫法永不命中；字面量 `*` 仍是寫死 `Access-Control-Allow-Origin: *`，開憑證時停用

```typescript
// [!code focus:4]
cors({
  origin: ['https://app.example.com', '*.example.com'], // [!code highlight]
  credentials: true,
});
```

只寫通配字串也可以（命中後同樣回寫請求 Origin）：

```typescript
cors({
  origin: '*.example.com', // [!code highlight]
  credentials: true,
});
```

## 本機開發 allowLocalhost

線上域名仍寫在 `origin`；不想把 `http://localhost:5173` 塞進業務白名單時，再開 **`allowLocalhost`**（預設 `false`）。開啟後，hostname 為 `localhost`、`*.localhost`、`127.0.0.1`、`::1`（僅 `http:` / `https:`，任意埠）的 Origin 會回寫。它是本機加成，**不是**線上 `origin` 的替代——生產域名漏配、只靠本機開關，跨域 Cookie 在真環境會掛。

生產務必關掉本機開關——用環境變數區分（`process.env` 請用下標存取）：

```typescript
// [!code focus:5]
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
});
```

`origin: ''`（或函式返回空串）是顯式停用，不會再疊加 allowLocalhost。

## 預檢快取與允許的方法

**`maxAge`** 對應 `Access-Control-Max-Age`：瀏覽器可把預檢結果快取多久，單位**秒**，預設 `3600`。本地改 CORS 配置後若 OPTIONS 仍像「舊的」，可設 `-1` 關掉預檢快取，讓每次跨域寫請求都重新 OPTIONS：

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
});
```

生產把預檢快取拉長一點，少打 OPTIONS：

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
});
```

只開放讀 + 提交時，用 **`allowMethods`** 收緊（預設含 GET/HEAD/QUERY/PUT/POST/DELETE/PATCH）。傳陣列或逗號串均可：

```typescript
cors({
  origin: allowlist,
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

## 隔離上下文與 Private Network Access

需要 SharedArrayBuffer 一類「跨源隔離」頁面時，開啟 **`secureContext`**（會加 `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy`）。公網頁面要訪問使用者內網裝置上的 API（Chrome Private Network Access）時，再開 **`privateNetworkAccess`**。普通業務 API **不必**開這兩項。

```typescript
cors({
  // [!code focus:5]
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true,
  privateNetworkAccess: true,
});
```

| 環境                | 建議                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| 本地（不帶 Cookie） | 無參 `cors()`                                                                                          |
| 本地（Session）     | `origin` 寫線上域名 + `allowLocalhost: true`（或臨時寫死 localhost origin）；調 CORS 時可 `maxAge: -1` |
| 生產                | `origin` 明示域名 / 通配 / 白名單；`allowLocalhost` 關掉；開憑證時絕不用預設反射                       |

只改 Web API、忘了文件站 / Swagger / 管理端的 origin 時，預檢會在這些域名上失敗。

## 下一步

- Cookie 登入整條鏈：[Session 策略](/zh-TW/web/auth/auth-session-strategy)
- 寫請求防偽造：[CSRF](/zh-TW/web/security/csrf)
- 掛載順序與洋蔥模型：[中介軟體](/zh-TW/core/middleware)
- 安全響應頭（常與 CORS 同排）：[Helmet](/zh-TW/web/security/helmet)
- 全站觀測：[HTTP 訪問日誌](/zh-TW/web/middleware/access-log)
