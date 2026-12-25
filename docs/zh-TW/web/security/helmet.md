---
outline: deep
---

# 安全報文 Helmet

別的站點把你的頁面嵌進 iframe、瀏覽器按內容亂猜檔案型別、跳轉時把完整 URL 帶給第三方——這些都靠響應裡的 **安全頭** 告訴瀏覽器該怎麼處理。少了它們，點選劫持、MIME 嗅探更容易發生。

[helmet](https://helmet.js.org/) 就是專門寫這些頭的中介軟體。`@aomex/helmet` 把它接到 aomex 的 Web 中介軟體上，選項形狀與上游 [`HelmetOptions`](https://helmetjs.github.io/) 一致。Helmet **不管跨域**：跨域仍要單獨配 [CORS](/zh-TW/web/middleware/cors)。

還沒有能跑起來的 HTTP 服務時，先看 [Web 應用入口](/zh-TW/web/)。mount 就是把中介軟體掛到應用上，排隊順序見 [中介軟體](/zh-TW/core/middleware)。本頁改 `src/web.ts`。

## 裝包

在專案根目錄執行：

```bash
pnpm add @aomex/helmet
```

`@aomex/helmet` 依賴專案裡已有的 `@aomex/web` 和 `@aomex/common`。裝完後 `package.json` 的 `dependencies` 裡應能看到它。

## 先掛上預設整包

無參 `helmet()` 會按上游預設寫一組瀏覽器安全頭。有 HTML、管理後臺、文件站時，把它放進 `WebApp` 的 `mount`，並且放在 `routers('./src/routers')` **前面**，這樣 404、校驗失敗這些響應也會帶上安全頭。

開啟 `src/web.ts`，補上 import，並把 `helmet()` 掛到 `mount` 最前（保留你原來的 `logger` / `language` / `proxyIP`）：

```typescript
// src/web.ts
import { helmet } from '@aomex/helmet';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    helmet(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

腳手架用 `pnpm start` 啟動。沒有這個指令碼時，在專案根目錄執行 `node --import tsx/esm --watch src/web.ts`。

開啟瀏覽器開發者工具 → Network，點任意一條本站請求，看 **Response Headers**。預設整包大致會帶上：

| 響應頭 | 預設大致長什麼樣 | 它在防什麼 |
| --- | --- | --- |
| `X-Content-Type-Options` | `nosniff` | 瀏覽器按宣告的型別解析，不亂猜 MIME |
| `X-Frame-Options` | `SAMEORIGIN` | 別的站點不能把你的頁面嵌進 iframe |
| `Referrer-Policy` | `no-referrer` | 跳轉時不把完整來源 URL 帶給對方 |
| `Cross-Origin-Opener-Policy` | `same-origin` | 隔離瀏覽上下文 |
| `Cross-Origin-Resource-Policy` | `same-origin` | 限制別的源讀取你的資源 |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | 瀏覽器以後優先走 HTTPS |
| `Content-Security-Policy` | 一組預設 `*-src` 指令 | 限制頁面能載入哪些指令碼、圖片等 |
| `Origin-Agent-Cluster` | `?1` | 按源隔離 agent cluster |
| `X-DNS-Prefetch-Control` | `off` | 關掉 DNS 預取 |
| `X-Download-Options` | `noopen` | 舊版 IE 下載後不直接開啟 |
| `X-Permitted-Cross-Domain-Policies` | `none` | 限制 Adobe 跨域策略檔案 |
| `X-XSS-Protection` | `0` | 關掉過時的 XSS 過濾器 |
| （去掉）`X-Powered-By` | 響應裡不再出現 | 少暴露框架指紋 |

預設**不會**寫 `Cross-Origin-Embedder-Policy`。需要時再開啟，見下文。

純 JSON API、前面閘道器已經統一加過頭時，可以不掛 Helmet。有 H5 / 管理端時建議掛上。

Helmet 掛在 `routers` 後面時，路由沒匹配到的 404 可能沒有安全頭。有文件站或 HTML 時，把 Helmet 放在最前面更穩。`helmet()` 返回普通 Web 中介軟體，不往 `ctx` 上掛業務欄位。和 CORS 一起用時，兩者都放在 `routers` 前即可。

## 選項怎麼傳

`helmet()` 的引數都可以不傳：不傳等於全部用上游預設。每一項都可以傳 `false` 整段關掉；物件型選項還可以寫成 `true`（按該項預設開啟）或物件細調。

改完儲存、再發一次請求，到 Network 對一下對應響應頭。

### contentSecurityPolicy

寫 `Content-Security-Policy`，限制頁面能載入哪些指令碼、樣式、圖片、介面。有前端頁面時這是最常改的一項。

無參預設已經開了較嚴的 CSP。前端要從 CDN 拉指令碼、或要從別的域名調介面時，按真實資源清單放行。Swagger / Redoc 這類文件頁常用內聯指令碼，本地除錯起不來時可以先關掉 CSP。

最簡單是顯式開啟，或關掉：

```typescript
helmet({
  contentSecurityPolicy: true,
});
```

關掉 CSP：

```typescript
helmet({
  contentSecurityPolicy: false,
});
```

按資源收緊時傳物件。指令名可用駝峰（`defaultSrc`）或短橫線（`default-src`）。引號裡的關鍵字要帶引號，例如 `"'self'"`：

```typescript
helmet({
  contentSecurityPolicy: { // [!code focus:8]
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      scriptSrc: ["'self'", 'https://cdn.example.com'],
      connectSrc: ["'self'", 'https://api.example.com'],
    },
  },
});
```

物件裡還有：

| 欄位 | 做什麼 | 預設 |
| --- | --- | --- |
| `directives` | 要寫進 CSP 的指令表 | 與上游預設合併 |
| `useDefaults` | 是否先套上游預設指令，再用你的 `directives` 覆蓋 | `true` |
| `reportOnly` | 為 `true` 時改發 `Content-Security-Policy-Report-Only`，只報告不攔截 | `false` |

先觀察、不攔截時開啟 `reportOnly`：

```typescript
helmet({
  contentSecurityPolicy: {
    reportOnly: true, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
    },
  },
});
```

不想用上游預設、自己寫全套指令時：

```typescript
helmet({
  contentSecurityPolicy: {
    useDefaults: false, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
    },
  },
});
```

某條指令的值也可以是函式，按請求動態決定：

```typescript
helmet({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: [
        "'self'",
        (req) => {
          return req.headers.host === 'localhost:3000'
            ? "'unsafe-inline'"
            : "'self'";
        },
      ],
    },
  },
});
```

CSP 從嚴抄模板、卻忘了放行真實 CDN / 指令碼域名時，頁面會白屏，控制台一堆 CSP 報錯。生產為省事把 CSP 關掉，會放大內聯指令碼面。`useDefaults: false` 卻漏寫 `directives`（或漏掉必填的 `defaultSrc`）時，會在建立或首次請求時拋錯。

本地少摩擦、上線再收緊，可以按環境切換：

```typescript
const security =
  process.env.NODE_ENV === 'production'
    ? helmet()
    : helmet({ contentSecurityPolicy: false });

// mount: [security, routers('./src/routers')]
```

| 環境 | 建議 |
| --- | --- |
| 生產（有管理端 / H5） | 開啟，CSP 對照前端資源清單 |
| 生產（僅 JSON、無 HTML） | 可選；閘道器已統一加頭時可省略 |
| 本地 | 文件站 / Swagger 可暫時 `contentSecurityPolicy: false` |

### crossOriginEmbedderPolicy

寫 `Cross-Origin-Embedder-Policy`，要求頁面嵌入的跨源資源明確允許被載入。**預設不寫這個頭。**

頁面要開跨源隔離、或嵌入第三方 iframe / 跨源圖片而對方沒配合 CORP / CORS 時，再決定開不開、開成哪一檔。純 JSON API 一般不用動。

開啟預設策略 `require-corp`：

```typescript
helmet({
  crossOriginEmbedderPolicy: true,
});
```

細調時傳物件。`policy` 可選 `'require-corp'`、`'credentialless'`、`'unsafe-none'`：

```typescript
helmet({
  crossOriginEmbedderPolicy: {
    policy: 'credentialless', // [!code highlight]
  },
});
```

已經開啟 `require-corp`、管理端又嵌了第三方元件時，控制台會報跨源嵌入失敗。不需要隔離卻改成 `unsafe-none`，等於主動放寬。

### crossOriginOpenerPolicy

寫 `Cross-Origin-Opener-Policy`，隔離 `window.opener` 這類跨視窗引用。預設開啟，策略為 `same-origin`。

登入用了彈出視窗 OAuth、或頁面要和跨源視窗互相 `postMessage` 時，預設 `same-origin` 可能把彈窗切斷：

```typescript
helmet({
  crossOriginOpenerPolicy: {
    policy: 'same-origin-allow-popups', // [!code highlight]
  },
});
```

`policy` 還可以是 `'same-origin'`、`'noopener-allow-popups'`、`'unsafe-none'`。整段關掉用 `false`。OAuth 彈窗登入後主視窗拿不到結果，多半是 COOP 太嚴。改完用 Network 確認頭變成你寫的策略。

### crossOriginResourcePolicy

寫 `Cross-Origin-Resource-Policy`，限制別的源能不能把你的響應當圖片、指令碼等資源讀走。預設開啟，策略為 `same-origin`。

靜態資源或字型要給另一個子域 / 合作方站點用時，預設會攔。可改成 `'same-site'` 或 `'cross-origin'`：

```typescript
helmet({
  crossOriginResourcePolicy: {
    policy: 'cross-origin', // [!code highlight]
  },
});
```

前端站點 `https://app.example.com` 去拉 `https://cdn.example.com` 的圖，若 CDN 響應是 `same-origin`，瀏覽器會拒絕。改完看響應頭是否已是你要的策略。整段關掉用 `false`。

### originAgentCluster

寫 `Origin-Agent-Cluster: ?1`，請求瀏覽器按源隔離 agent cluster。預設開啟。這一項沒有物件細調，只能 `true` / `false`（不傳等於開）。

```typescript
helmet({
  originAgentCluster: false,
});
```

一般保持預設即可。關掉後，響應裡不再出現這個頭。

### referrerPolicy

寫 `Referrer-Policy`，控制跳轉或載入子資源時，瀏覽器帶多少來源資訊。預設開啟，策略為 `no-referrer`（不帶來源）。

合作方要看來源域名做統計時，預設太嚴。可改成 `'strict-origin-when-cross-origin'` 等：

```typescript
helmet({
  referrerPolicy: {
    policy: 'strict-origin-when-cross-origin', // [!code highlight]
  },
});
```

`policy` 也可以是陣列，按瀏覽器能識別的順序回退，例如 `['no-referrer', 'strict-origin']`。整段關掉用 `false`。

可選 token：`'no-referrer'`、`'no-referrer-when-downgrade'`、`'same-origin'`、`'origin'`、`'strict-origin'`、`'origin-when-cross-origin'`、`'strict-origin-when-cross-origin'`、`'unsafe-url'`。

寫成 `'unsafe-url'` 會把完整 URL（可能含查詢引數裡的 token）帶給第三方。統計需要來源時，優先用較嚴的 origin 類策略。

### strictTransportSecurity

寫 `Strict-Transport-Security`（HSTS），告訴瀏覽器：以後訪問這個站點請直接走 HTTPS。預設開啟。`maxAge` 為 `31536000` 秒（一年），並帶 `includeSubDomains`。

站點還沒全站 HTTPS、或子域仍有 HTTP 服務時，預設會把使用者鎖在 HTTPS 上，子域 HTTP 會打不開。這時先關 HSTS，或關掉 `includeSubDomains`。

```typescript
helmet({
  strictTransportSecurity: false,
});
```

細調時傳物件。**`maxAge` 的單位是秒**，不是毫秒，也不是 `'1 hour'` 這種時長字串：

```typescript
helmet({
  strictTransportSecurity: {
    maxAge: 15552000, // [!code highlight]
    includeSubDomains: true,
    preload: false,
  },
});
```

| 欄位 | 做什麼 | 預設 |
| --- | --- | --- |
| `maxAge` | 瀏覽器記住「必須 HTTPS」的秒數，範圍 0～約 100 年 | `31536000` |
| `includeSubDomains` | 子域是否一併強制 HTTPS | `true` |
| `preload` | 是否宣告加入瀏覽器 HSTS 預載入列表 | 不寫則不加 |

舊名字 `hsts` 和 `strictTransportSecurity` 是同一項，只能寫其中一個，兩個都寫會在建立時拋錯。

本地 `http://localhost` 除錯時，HSTS 頭通常被瀏覽器忽略，所以本機不一定看得到效果；一旦用 HTTPS 域名訪問，瀏覽器會記住。還沒全站 HTTPS 就開很長的 `maxAge`，回滾 HTTP 會很痛。欄位名寫成 `maxage` 或 `includeSubdomains` 會直接拋錯。

### xContentTypeOptions

寫 `X-Content-Type-Options: nosniff`，禁止瀏覽器按內容猜測 MIME 型別。預設開啟。沒有物件細調。舊名字是 `noSniff`，和 `xContentTypeOptions` 只能寫一個。

```typescript
helmet({
  xContentTypeOptions: false,
});
```

關掉後，響應裡不再出現這個頭。除非有非常特殊的相容需求，否則保持預設。

### xDnsPrefetchControl

寫 `X-DNS-Prefetch-Control`，控制瀏覽器要不要預先解析頁面裡的域名。預設開啟，值為 `off`（不允許預取）。

你希望瀏覽器提前解析第三方域名、加快後續跳轉時，把 `allow` 設為 `true`，頭會變成 `on`：

```typescript
helmet({
  xDnsPrefetchControl: {
    allow: true, // [!code highlight]
  },
});
```

舊名字是 `dnsPrefetchControl`，只能寫一個。整段關掉用 `false`，這時不寫這個頭。

### xDownloadOptions

寫 `X-Download-Options: noopen`，針對舊版 IE：下載檔案後不要直接在站點上下文裡開啟。預設開啟。沒有物件細調。舊名字是 `ieNoOpen`。

```typescript
helmet({
  xDownloadOptions: false,
});
```

現代瀏覽器基本忽略這個頭；保持預設成本很低。

### xFrameOptions

寫 `X-Frame-Options`，限制頁面能不能被 iframe 嵌入。預設開啟，`action` 為 `'sameorigin'`（只有同源頁面能嵌）。

完全不允許被嵌時改成 `'deny'`。業務必須被指定站點嵌入時，單靠這個頭不夠，還要配合 CSP 的 `frame-ancestors`。

```typescript
helmet({
  xFrameOptions: {
    action: 'deny', // [!code highlight]
  },
});
```

舊名字是 `frameguard`，只能寫一個。整段關掉用 `false`。管理端自己用 iframe 套了同源頁面，卻寫成 `deny`，內頁會空白。改完看響應頭是 `DENY` 還是 `SAMEORIGIN`。

### xPermittedCrossDomainPolicies

寫 `X-Permitted-Cross-Domain-Policies`，限制 Adobe Flash / PDF 等去讀站點上的跨域策略檔案。預設開啟，`permittedPolicies` 為 `'none'`。

```typescript
helmet({
  xPermittedCrossDomainPolicies: {
    permittedPolicies: 'none', // [!code highlight]
  },
});
```

`permittedPolicies` 還可以是 `'master-only'`、`'by-content-type'`、`'all'`。舊名字是 `permittedCrossDomainPolicies`。現代站點幾乎用不到 `'all'`；保持 `'none'` 即可。整段關掉用 `false`。

### xPoweredBy

從響應裡拿掉 `X-Powered-By`，少暴露「這是什麼框架」。預設開啟（會刪除該頭）。沒有物件細調。舊名字是 `hidePoweredBy`。

```typescript
helmet({
  xPoweredBy: false,
});
```

關掉後，Helmet 不再主動刪除 `X-Powered-By`。若你的棧本來就不寫這個頭，Network 裡本來也看不到。

### xXssProtection

寫 `X-XSS-Protection: 0`，明確關掉瀏覽器裡過時、有時反而添亂的 XSS 過濾器。真正的 XSS 防護靠 CSP 和輸出轉義。預設開啟。沒有物件細調。舊名字是 `xssFilter`。

```typescript
helmet({
  xXssProtection: false,
});
```

保持預設即可。不要指望這一項單獨擋住 XSS。

## 和 CORS、文件站一起掛

有跨域前端、又有文件 UI 時，常見順序是 CORS → Helmet → 文件 UI → 路由：

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { helmet } from '@aomex/helmet';
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors(),
    helmet({
      // 本地文件頁若被 CSP 攔住，可先關掉；上線再按資源清單開啟
      contentSecurityPolicy: process.env.NODE_ENV === 'production',
    }),
    swaggerUI({ openapi: './openapi.json' }),
    routers('./src/routers'),
  ],
});
```

文件 UI 的安裝與掛載見 [Swagger UI](/zh-TW/openapi/swagger-ui)、[Redoc UI](/zh-TW/openapi/redoc-ui)。Cookie 登入還要再掛 [CSRF](/zh-TW/web/security/csrf)。

改完後用瀏覽器開啟一個頁面路由和一個 JSON 介面，兩邊的 Network 都應能看到安全頭。文件頁尾本起不來時，先看控制台是不是 CSP 報錯。

跨域見 [CORS](/zh-TW/web/middleware/cors)，中介軟體掛載位置見 [中介軟體](/zh-TW/core/middleware)。
