---
outline: deep
---

# 靜態資源

前端打包後的 `dist`、網站上的 `public` 圖片、給使用者下載的安裝包，都是磁碟上的檔案。靜態資源中介軟體把某個目錄對映成 HTTP：瀏覽器請求 `/hello.txt`，就從該目錄裡找出對應檔案並送出。路徑對不上任何檔案時，它不報錯，而是把請求交給後面的 API 路由。

`@aomex/serve-static` 的 `serveStatic()` 只服務你指定的根目錄。不要把根目錄指到專案根或 `node_modules`，否則原始碼和依賴可能被下載。已經有能跑的 [Web 應用](/zh-TW/web/)。靜態中介軟體通常掛在業務路由**前面**：先試檔案，找不到再進 API。

若還沒有隻放公開檔案的目錄，在專案根目錄新建 `public` 資料夾。下面先用它。

在專案根目錄執行：

```bash
pnpm add @aomex/serve-static
```

## 先送出一個檔案

在 `public` 裡放一個文本，例如 `public/hello.txt` 裡寫 `world`。

開啟 `src/web.ts`，把靜態中介軟體掛在 `routers` 前面。`root` 必填，指向剛才那個目錄：

```typescript
// src/web.ts
import { serveStatic } from '@aomex/serve-static';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    serveStatic({ root: './public' }), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

在專案根目錄執行 `pnpm start`，然後：

```bash
curl -i http://localhost:3000/hello.txt
```

成功時狀態碼 200，body 是 `world`。響應頭裡通常還有 `Content-Type`、`Content-Length`、`Last-Modified`，以及預設的 `Cache-Control: public, max-age=0`。瀏覽器開啟同一地址，也應看到 `world`。

再請求一個不存在的名字，例如 `/no-such.txt`：靜態中介軟體不命中，請求會進路由。若路由也沒有這條路徑，你會看到應用的 404，而不是靜態中介軟體自己編的頁面。

只有 **GET** 和 **HEAD** 會去找檔案。對 `/hello.txt` 發 POST，會跳過靜態層，交給後面的路由。

中介軟體會拒絕明顯不安全的路徑：帶 `..` 想走出 `root`、編碼過的 `..`、路徑裡的空位元組、以及路徑中的點檔案（如 `/.env`、`/.git/config`）。這些請求會當作未命中，繼續往後走，而不是把檔案內容送出。

`root: '.'` 或指到含 `node_modules`、`.env` 的目錄，等於把不該公開的檔案放到 HTTP 上。`root` 只指向 `public`、`dist` 或專門的下載目錄。

把 `serveStatic` 掛到 `routers` **後面**時，若某條 API 已經把 404 送出，靜態檔案可能永遠輪不到。靜態目錄在前、API 在後。

## 根目錄：`root`

`root` 是磁碟上的起始目錄。請求路徑會拼到這個目錄下面再找檔案。

- 沒有預設值，必須寫。
- 相對路徑相對於**程序當前工作目錄**（一般是你執行啟動命令的專案根）。寫成 `'./public'` 時，請在專案根啟動。
- 指錯目錄時，`/hello.txt` 會 404 或進到 API；指到專案根時，可能把不該下載的檔案送出去。

```typescript
serveStatic({
  root: './dist',
}),
```

前端構建產物在 `dist` 時，把 `root` 改成 `'./dist'`，再請求 `/index.html` 或 `/`。

## 訪問目錄時的首頁：`indexFile`

瀏覽器開啟 `/` 或 `/docs/` 時，路徑對應的是資料夾而不是某個檔案。這時中介軟體會再拼接一個首頁檔名。

- 預設：`'index.html'`。
- 入口叫 `app.html` 時改這個。
- 設成 `false`：不要自動找首頁。訪問目錄會當作未命中，交給後面的路由。下載目錄常用這個，避免誤送 `index.html`。

入口不是 `index.html` 時：

```typescript
serveStatic({
  root: './public',
  indexFile: 'app.html',
}),
```

然後請求 `http://localhost:3000/`，應看到 `app.html` 的內容。檔案不存在時，這次請求未命中。

下載目錄不要首頁：

```typescript
serveStatic({
  root: './downloads',
  indexFile: false,
}),
```

這時訪問 `/` 不應返回某個 HTML，而應繼續走後面的中介軟體或 404。

## 旁邊已有 `.br` / `.gz`：`useCompressedFile`

構建工具有時會在 `app.js` 旁邊再生成 `app.js.br`、`app.js.gz`。客戶端宣告能解對應編碼時，直接送這些現成檔案，比在 Node 裡現場壓縮更省 CPU。

- 預設：`true`。
- 查詢順序：客戶端接受 `br` 且存在 `.br` 時用 Brotli；否則客戶端接受 gzip 且存在 `.gz` 時用 gzip 預壓檔案。
- 邊緣（Nginx / CDN）已經負責壓縮，或目錄里根本沒有這些旁路檔案時，可以關掉。關掉後只送原始檔案，也不再去磁碟上探測 `.br` / `.gz`。

```typescript
serveStatic({
  root: './dist',
  useCompressedFile: false,
}),
```

驗證：在 `dist` 放好 `app.js` 和 `app.js.br` 後，保持預設 `true`，執行：

```bash
curl -i -H 'Accept-Encoding: br' http://localhost:3000/app.js
```

命中 `.br` 時，響應頭有 `Content-Encoding: br`。若只有 `.gz`、且客戶端宣告 gzip，你會看到 `Content-Encoding: gz`。關掉 `useCompressedFile` 後，同一請求應返回未帶該編碼頭的原始 `app.js`。

靜態層已經帶上 `Content-Encoding` 時，後面的 [Compress](/zh-TW/web/middleware/compress) 會跳過，避免壓第二次。

## 快取頭：`cacheControl`

靜態檔案適合讓瀏覽器快取，但 HTML 入口和帶 hash 的 JS 策略不同。`cacheControl` 用來寫響應頭 `Cache-Control`。說明見 [MDN：Cache-Control](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Reference/Headers/Cache-Control)。

不寫 `cacheControl` 時，只要響應上還沒有這個頭，就會帶上預設值：`public, max-age=0`。若前面的中介軟體已經寫過 `Cache-Control`，靜態層不會覆蓋。

### 公開還是僅當前使用者：`publicOrPrivate`

決定快取是共享的還是隻屬於當前使用者。

- `'public'`：瀏覽器和 CDN 等都可以存這份響應。
- `'private'`：只允許使用者自己的瀏覽器快取，代理不要存。帶登入態、因人而異的檔案用這個。
- 預設：`'public'`。

```typescript
serveStatic({
  root: './public',
  cacheControl: {
    publicOrPrivate: 'private', // [!code highlight]
  },
}),
```

`curl -i` 看 `Cache-Control`，應以 `private` 開頭。公開的 JS / CSS 保持預設 `public` 即可。把使用者下載的私有匯出標成 `public`，CDN 可能把甲的檔案快取給乙。

### 快取多久：`maxAge`

快取多久後算過期。單位是**毫秒**。寫出到響應頭時會換成秒（`max-age`）。

- 預設：`0`。瀏覽器每次都可以再向伺服器確認。
- 檔名裡帶內容 hash 的 JS / CSS（例如 `app.a1b2c3.js`）可以快取很久。常見一天：`86_400_000` 毫秒。
- `index.html` 保持 0 或很小。入口若快取一年，發版後用戶仍開啟舊殼。

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    maxAge: 86_400_000, // [!code highlight]
    immutable: true,
  },
}),
```

`curl -i` 應看到 `max-age=86400`（毫秒已換成秒）。把 `index.html` 也套上同樣的長快取，發版後就會出現「怎麼重新整理都是舊頁面」。

### 未過期就別再問：`immutable`

告訴瀏覽器：在沒過期之前，即使使用者強制重新整理，也不必再來問伺服器這份檔案變了沒有。

- 預設：`false`。
- 帶 hash 的靜態資源，並且已經設了較長的 `maxAge` 時再開。
- 不要給 `index.html` 開。入口檔名不變、內容會變，標成 `immutable` 後，使用者很難拿到新版本。

上面那份 demo 已經同時寫了 `immutable: true`。成功時 `Cache-Control` 末尾有 `immutable`。

### 可以存，但每次先驗證：`noCache`

名字容易誤會：它**不是**「完全不快取」，而是「可以存，但每次用之前都要向源站確認有沒有更新」。

- 預設：`false`。
- HTML 入口希望瀏覽器每次都來驗證時開啟。
- 和 `noStore` 的差別：`noCache` 仍允許存副本；`noStore` 是根本不要存。

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    noCache: true, // [!code highlight]
  },
}),
```

響應頭裡應出現 `no-cache`。若你本意是「禁止快取」，卻只開了 `noCache`，瀏覽器仍可能留下副本，只是每次會再驗證。

### 根本不要存：`noStore`

要求瀏覽器和代理都不要儲存請求或響應的任何內容。

- 預設：`false`。
- 含敏感資訊的下載、一次性檔案時開啟。
- 和長 `maxAge` 一起開會互相打架：一邊說快取一天，一邊說不要存。敏感檔案用 `noStore`，不要再配很長的 `maxAge`。

```typescript
serveStatic({
  root: './downloads',
  cacheControl: {
    noStore: true, // [!code highlight]
    publicOrPrivate: 'private',
  },
}),
```

`Cache-Control` 裡應有 `no-store`。

同一目錄裡既有 `index.html` 又有帶 hash 的 chunk 時，**不要**用同一份又長又 `immutable` 的 `cacheControl` 伺候所有檔案。可以掛兩次靜態中介軟體、用不同 `root`，或把入口交給後面的路由單獨送出並寫短快取。全站一套長快取是發版後「使用者還在舊頁面」的常見原因。

## URL 和磁碟路徑不一致：`formatPath`

閘道器或前端有時請求 `/assets/app.js`，檔案卻直接放在 `./dist/app.js`。`formatPath` 讓你在查詢前改寫路徑。

- 預設：不改，直接用請求路徑。
- 函式引數是路徑字串和完整 `ctx`。返回新路徑。
- 改寫之後仍然不能逃出 `root`。寫出 `..` 也會被拒絕。

```typescript
serveStatic({
  root: './dist',
  formatPath: (pathname) => { // [!code highlight]
    const trimmed = pathname.replace(/^\/assets/, '');
    return trimmed || '/';
  },
}),
```

請求 `/assets/app.js` 時應命中 `dist/app.js`。`formatPath` 寫錯字首時，靜態層全部未命中，請求落到 API，看起來像「靜態檔案中介軟體沒掛上」。

## 單頁應用重新整理深鏈

前端路由是 `/users/1` 這種路徑時，磁碟上並沒有 `users/1` 這個檔案。只掛 `serveStatic` 時，重新整理深鏈會落到 API，得到 404。做法是：靜態中介軟體仍放在路由前，處理真實存在的 JS / CSS；路由都未命中之後，再送一次 `index.html`。

同包還匯出了 `send(ctx, options)`：找到檔案並送出則返回 `true`，否則返回 `false`。選項和 `serveStatic` 相同。

```typescript
// src/web.ts（節選 mount）
import { middleware } from '@aomex/common';
import { send, serveStatic } from '@aomex/serve-static';
import { routers } from '@aomex/web';

mount: [
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
  middleware.web(async (ctx) => { // [!code focus:11]
    const ok = await send(ctx, {
      root: './dist',
      formatPath: () => {
        return '/index.html';
      },
    });
    if (!ok) {
      ctx.throw(404);
    }
  }),
],
```

先確認 `dist/index.html` 和打包出的 JS 都在。瀏覽器開啟 `/` 應看到前端頁；再開啟一個前端路由如 `/users/1` 並重新整理，仍應回到同一份 `index.html`，而不是 API 的 404 JSON。`send` 失敗又忘了 `ctx.throw(404)` 時，請求會空響應結束。

這段兜底要放在 `routers` **後面**，否則真正的 API 路徑也可能被 `index.html` 搶走。

大流量生產常把靜態交給 CDN / Nginx；Node 仍適合做兜底或內網。本地把 `serveStatic` 指向構建產物或 `public` 即可。條件快取見 [ETag](/zh-TW/web/middleware/etag)。
