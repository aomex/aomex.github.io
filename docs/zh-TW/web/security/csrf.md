---
outline: deep
---

# CSRF 防護

瀏覽器訪問你的站點時，會自動帶上這個站點的 Cookie。使用者已經登入時，登入 Cookie 也會被帶上。這時如果攻擊者的頁面誘使瀏覽器對你的 API 發一次 POST，服務端可能以為「這是使用者本人在操作」——這就是跨站請求偽造（CSRF）。

`@aomex/csrf` 用雙提交 Cookie 來擋這件事：服務端簽發一個前端 JavaScript **讀得到**的 Cookie（預設名 `csrfToken`）；前端發寫請求時，把同一個值再放進請求頭（預設名 `x-csrf-token`）。兩邊一致才放行。攻擊者的頁面讀不到你站點的 Cookie，也就拼不出正確的請求頭。

和 [Session](/zh-TW/web/auth/auth-session-strategy) 幾乎總是成對出現。只用 `Authorization: Bearer <token>` 這類請求頭、不依賴 Cookie 登入態時，通常不必掛 CSRF。HTTP 服務還沒跑起來時，先看 [Web 應用入口](/zh-TW/web/)。瀏覽器前端和 API 不在同一個源時，先配好 [CORS](/zh-TW/web/middleware/cors)：帶 Cookie 時必須 `credentials: true` 且寫明 `origin`。

## 裝包

在專案根目錄執行：

```bash
pnpm add @aomex/csrf
```

跨域還要帶 Cookie 時，一併安裝：

```bash
pnpm add @aomex/cors @aomex/csrf
```

## 掛在 routers 之前

無參 `csrf()` 即可工作：

- `GET` / `HEAD` / `OPTIONS` / `QUERY`：只負責簽發或沿用 Cookie，不校驗請求頭
- `POST` / `PUT` / `PATCH` / `DELETE` 等寫方法：要求 Cookie 與請求頭一致，否則 **403**

把 CSRF 放進 `src/web.ts` 的 `mount`，並且放在 `routers('./src/routers')` 前面：

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:5]
    cors({ origin: 'https://app.example.com', credentials: true }),
    csrf(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

同站部署（前後端同一個源）可以不掛 CORS，CSRF 仍建議掛著。本地分埠除錯時，把 CORS 的 `origin` 換成你的前端地址，例如 `http://localhost:5173`。

啟動後，用任意 HTTP 客戶端發一次 GET（瀏覽器位址列開啟也行）：

```bash
curl -i http://localhost:3000/
```

成功時你會看到：

- 響應頭裡有 `Set-Cookie: csrfToken=...`，並且沒有 `HttpOnly`（前端指令碼才能讀）
- 預設帶 `SameSite=Strict`、`Path=/`
- 這一次 GET 本身返回業務狀態碼（例如 200），不會因為沒帶 CSRF 頭而 403

然後再發一次不帶請求頭的 POST：

```bash
curl -i -X POST http://localhost:3000/
```

你會看到 **403**。若這次請求本來沒有合法 Cookie，響應裡仍可能帶上新簽發的 `Set-Cookie`，方便前端讀到後再重試。語言為 `zh-CN` 時，403 正文一般是「CSRF 校驗失敗」。

必須掛在 `routers` 之前。校驗失敗走錯誤處理時，若 CSRF 在後面，剛簽發的 `Set-Cookie` 可能到不了瀏覽器，前端會一直缺 token。

中介軟體會往 `ctx` 掛 `csrfToken`（當前 token 字串）。後面的中介軟體和同一條請求的路由 action 裡可以讀 `ctx.csrfToken`。CSRF 只讀 Header 和 Cookie，不讀 body，和路由上的 `body()` 互不干擾。

跨域還要帶登入 Cookie 時，CORS 必須 `credentials: true`、顯式寫出 `origin`，並在 `allowHeaders` 裡放行 `x-csrf-token`。漏配的現象見 [CORS](/zh-TW/web/middleware/cors)。

## 前端怎麼帶

先發任意 GET（或開啟頁面），讓瀏覽器收下 `csrfToken` Cookie。再用 `document.cookie`（或你的 cookie 工具）讀出值。寫請求加上頭 `x-csrf-token`，值與 Cookie 相同；若還依賴登入 Cookie，加上 `credentials: 'include'`。

下面這段是瀏覽器端程式碼，不要貼進 `src/web.ts`：

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  if (!row) {
    return undefined;
  }
  return row.slice('csrfToken='.length);
}

await fetch('/api/orders', {
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ sku: 'A1' }),
});
```

成功時 POST 返回業務結果（例如 200）。若你改過 Cookie 名或請求頭名，前端讀取的名字也要一起改。

第一次就對「瀏覽器裡還沒有 Cookie」的介面直接 POST：會 403，但響應裡往往已經帶上新 Cookie。前端讀到後再發一次即可。不要在 403 時把 token 列印到頁面上給使用者看。

## cookie

配置 CSRF Cookie 的名字和屬性。雙提交要求前端指令碼能讀到這個 Cookie，所以 `httpOnly` 會被強制設為 `false`，你在型別裡也看不到這個欄位。

不傳時，名字是 `csrfToken`；其餘屬性跟框架 `setCookie` 的預設走：`path: '/'`，`sameSite` 為 Strict；HTTPS 請求下會帶 `Secure`。不傳 `maxAge` 時，這是會話 Cookie，關掉瀏覽器標籤後由瀏覽器決定是否丟掉。

先改名字，對齊已經在用 `XSRF-TOKEN` 的前端：

```typescript
csrf({
  cookie: { name: 'XSRF-TOKEN' },
  headerName: 'x-xsrf-token',
});
```

改完後，GET 的 `Set-Cookie` 名字應變成 `XSRF-TOKEN`。前端讀取和請求頭也要換成新名字，否則寫請求會 403。

Cookie 物件裡還能配這些欄位（都可以不傳）：

| 欄位 | 做什麼 | 什麼時候改 |
| --- | --- | --- |
| `name` | Cookie 名 | 前端約定不是 `csrfToken` 時 |
| `sameSite` | 跨站時帶不帶這個 Cookie | 跨站前端常改成 `'lax'`；`'none'` 必須同時 `secure: true` |
| `path` | Cookie 對哪些路徑生效 | API 只掛在 `/api` 下時可寫成 `'/api'` |
| `domain` | Cookie 對哪個域生效 | 子域共享時才寫，例如 `'.example.com'` |
| `maxAge` | 存活秒數 | 希望關掉瀏覽器後仍保留時 |
| `expires` | 到期的 `Date` | 和 `maxAge` 表達同一件事，一般只寫一個 |
| `secure` | 是否只在 HTTPS 下發送 | 生產 HTTPS 建議保持預設或顯式 `true` |
| `partitioned` | 分割槽 Cookie（CHIPS） | 跨站嵌入且瀏覽器支援時才考慮 |
| `priority` | `'low'` / `'medium'` / `'high'` | 極少需要改 |

把 SameSite、路徑、有效期對齊業務 Cookie：

```typescript
csrf({
  cookie: {
    name: 'csrfToken',
    sameSite: 'lax', // [!code highlight]
    path: '/',
    maxAge: 86400,
    secure: true,
  },
});
```

`maxAge: 86400` 表示 86400 秒（一天）。改完用 `curl -i` 看 `Set-Cookie` 是否出現 `SameSite=Lax`、`Max-Age=86400`，並且仍然沒有 `HttpOnly`。

前端在 `https://app.example.com`、API 在 `https://api.example.com` 時，若仍用預設 `SameSite=Strict`，瀏覽器跨站請求可能根本不帶 CSRF Cookie，寫操作會 403。`path` 寫成 `/api` 但前端頁面在 `/`，指令碼可能讀不到 Cookie。`sameSite: 'none'` 卻沒開 `secure`，瀏覽器會丟掉這個 Cookie。

## headerName

服務端從哪個請求頭讀取前端提交的 token。預設 `x-csrf-token`。大小寫不敏感，寫成 `X-CSRF-Token` 也可以。

前端或閘道器已經約定 `x-xsrf-token` 時，改成同一個名字。CORS 的 `allowHeaders` 也要放行這個頭。

```typescript
csrf({
  headerName: 'x-xsrf-token',
});
```

服務端改了頭名、前端還在發 `x-csrf-token`，所有寫請求都會 403。只改了 CSRF、忘了改 CORS 的 `allowHeaders` 時，瀏覽器預檢失敗，看起來像跨域壞了。

## ignoreMethods

列出「只簽發 / 沿用 Cookie、不校驗請求頭」的 HTTP 方法。預設 `GET`、`HEAD`、`OPTIONS`、`QUERY`。大小寫不敏感。

絕大多數站點保持預設。只有當你明確希望「PUT 也當安全方法」或「連 GET 也要帶頭」時，才用它整份覆蓋預設列表——傳了就不再疊加預設值。

把 PUT 也排除在校驗之外（仍會簽發 Cookie）：

```typescript
csrf({
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT'],
});
```

連 GET 也要求 Cookie 與頭一致（測試或特殊閘道器）。空陣列表示所有方法都校驗：

```typescript
csrf({
  ignoreMethods: [],
});
```

這時第一次 GET 若沒有頭，也會 403，但響應裡仍會帶上新簽發的 Cookie。

為了放行 webhook，把 `POST` 寫進 `ignoreMethods`，等於全站寫操作都不再防 CSRF。放行個別路徑請用下面的 `ignore`。傳了 `ignoreMethods: ['GET']` 卻漏了 `HEAD` / `OPTIONS` 時，預檢或 HEAD 可能突然 403。

## ignore

按這一次請求決定要不要跳過校驗。返回 `true` 時跳過；仍會簽發或沿用 Cookie。可以是同步函式，也可以返回 Promise。不傳時誰也不跳過（安全方法仍由 `ignoreMethods` 處理）。

第三方支付回撥、負載均衡探活沒有瀏覽器 Cookie，也不該走雙提交。按路徑跳過這些入口，不要全域性關掉 CSRF。

```typescript
csrf({
  ignore: (ctx) => { // [!code focus:6]
    if (ctx.request.pathname.startsWith('/webhooks/')) {
      return true;
    }
    return ctx.request.pathname === '/health';
  },
});
```

跳過之後，對 `/webhooks/pay` 發不帶 CSRF 頭的 POST，應得到業務結果而不是 403；對 `/api/orders` 發同樣的 POST，仍應 403。

`ignore` 寫得太寬（例如凡是 POST 都返回 `true`），防護形同虛設。路徑判斷用 `pathname`，不要用可能帶查詢串的完整 URL，否則 `/health?from=lb` 可能匹配失敗，探活被 403。

## 在路由裡讀當前 token

CSRF 掛上之後，路由 action 裡可以讀 `ctx.csrfToken`。一般前端自己從 Cookie 讀即可；若你有服務端渲染頁面，也可以把 token 填進表單隱藏域：

```typescript
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/csrf-token', {
  action: async (ctx) => {
    ctx.send({ csrfToken: ctx.csrfToken }); // [!code highlight]
  },
});
```

先 GET `/csrf-token`，響應 JSON 裡的值和 Cookie 裡的值應相同。寫請求仍然要 Cookie 和頭同時對上，這個只讀介面替代不了雙提交。

Cookie 登入整條鏈路見 [Session 策略](/zh-TW/web/auth/auth-session-strategy)。安全頭見 [Helmet](/zh-TW/web/security/helmet)。
