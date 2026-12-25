---
outline: deep
---

# ETag

瀏覽器或閘道器再次來取同一份內容時，沒必要每次都把完整 body 傳一遍。[ETag](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Reference/Headers/ETag) 是響應裡的一枚「內容指紋」。客戶端下次帶上 `If-None-Match`；若指紋沒變，服務端只回 **304**、不帶 body，省頻寬。

`@aomex/etag` 的 `etag()` 會在成功的 GET / HEAD / QUERY 響應上自動寫 `ETag`。業務仍照常 `ctx.send`。適合公開配置、版本資訊這類短時間幾乎不變的介面；每個使用者都不同的訂單列表，算指紋往往幫不上忙。已經有能跑的 [Web 應用](/zh-TW/web/) 和一條 GET 路由。全域性中介軟體掛在 `src/web.ts` 的 `mount` 裡，不熟先看 [中介軟體](/zh-TW/core/middleware)。若全站開了 [響應體套殼](/zh-TW/web/envelope)，先看後面「套殼會去掉 ETag」。

在專案根目錄執行：

```bash
pnpm add @aomex/etag
```

## 掛上之後，第二次請求應變 304

把 `etag()` 掛在 `routers` 前面。它會等路由把響應寫好，再決定要不要補 `ETag`、要不要改成 304。

```typescript
// src/web.ts
import { etag } from '@aomex/etag';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    etag(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

準備一條几乎不變的介面。開啟或新建 `src/routers/config.router.ts`：

```typescript
// src/routers/config.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/api/config', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send({ app: 'demo', version: '1.0.0' });
  },
});
```

在專案根目錄執行 `pnpm start`（沒有這個指令碼時，用 [Web 應用入口](/zh-TW/web/) 裡的啟動命令）。先打一次，把響應頭裡的 `ETag` 記下來（下面的值每次內容不同都會變，以你機器上看到的為準）：

```bash
curl -i http://localhost:3000/api/config
```

成功時類似：

```http
HTTP/1.1 200 OK
ETag: "d~xxxxxxxx"
```

再帶上剛才的指紋：

```bash
curl -i -H 'If-None-Match: "把上一次的 ETag 整段貼過來"' http://localhost:3000/api/config
```

內容沒變時，狀態碼是 **304**，body 為空。瀏覽器重新整理時也會自動帶 `If-None-Match`，所以本地除錯時，Network 面板裡有時只看到 304、看不到 JSON。這時硬重新整理，或先不要掛 `etag()`。

`etag()` 不往 `ctx` 上加欄位。下面這些情況**不會**改寫響應：

- 狀態碼不是 2xx
- 方法不是 GET、HEAD、QUERY（POST 改資料後仍返回完整 body）
- 沒有 body
- 路由已經自己寫了 `ETag`（保留你寫的值，304 仍按你的指紋判斷）
- body 是沒有磁碟路徑的普通流（算不出穩定指紋）

從磁碟讀出的檔案流會帶上弱校驗指紋（值前面有 `W/`）。

把 `etag()` 掛到 `routers` **後面**時，路由已經結束，指紋補不上，`curl` 裡看不到 `ETag`。

## 套殼會去掉 ETag

全站開了 [響應體套殼](/zh-TW/web/envelope) 時，套殼會改寫 body，並把外層狀態改成 200。body 已經不是當初那份內容，框架會**去掉原來的 ETag**，避免客戶端拿舊指紋來對上新外殼。

需要條件快取的介面：確認指紋是在套殼**之後**的最終 body 上算的，或者對該出口跳過套殼。業務路由優先用 `response({ skipEnvelope: true })`，詳見套殼頁和 [約束響應](/zh-TW/web/response)。漏了這一步時，你會看到介面明明掛了 `etag()`，響應裡卻沒有 `ETag`，也永遠 304 不了。

## 弱校驗：`weak`

`weak` 決定指紋是「強校驗」還是「弱校驗」。弱校驗的 `ETag` 以 `W/` 開頭。弱校驗表示「意思一樣就可以當成沒變」，不要求每一個位元組都相同。`etag()` 只有這一個選項。

- 預設：`false`（強校驗）。從磁碟讀出的檔案流除外，那種響應預設就是弱校驗。
- 動態拼出來的 JSON，只要語義沒變就可以 304，或你明確希望全站都用弱校驗時，再開啟。
- 內容差一個位元組就不能 304 時，保持預設。

```typescript
// src/web.ts 的 mount
mount: [
  etag({ weak: true }), // [!code highlight]
  routers('./src/routers'),
],
```

再 `curl -i` 一次 `/api/config`，`ETag` 應以 `W/` 開頭，例如 `W/"d~xxxxxxxx"`。把這個值放進 `If-None-Match`，內容未變時仍應 304。

`weak: true` 不會讓 POST 開始寫 ETag，也不會給 404 補指紋。個性化介面全站強開 ETag，只會多耗 CPU，304 命中率仍然很低。

## 和壓縮、靜態檔案排在一起

靜態目錄、壓縮、ETag 經常一起出現。壓縮會改寫 body，靜態檔案可能已經帶了自己的快取頭。掛載順序會影響「指紋是對著哪一份 body 算的」。改完後用真實請求核對：第一次有沒有 `ETag`，第二次帶 `If-None-Match` 是否 304，體積是否符合預期。

一種常見排法是先掛 `etag()`，再掛壓縮和靜態（以你 `curl` 到的 304 和體積為準）。`compress`、`serveStatic` 要單獨安裝，見 [壓縮](/zh-TW/web/middleware/compress) 和 [靜態檔案](/zh-TW/web/middleware/serve-static)：

```typescript
// src/web.ts 的 mount 示例
import { compress } from '@aomex/compress';
import { etag } from '@aomex/etag';
import { serveStatic } from '@aomex/serve-static';
import { routers } from '@aomex/web';

mount: [
  etag(), // [!code highlight]
  compress(),
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
],
```

本地除錯 JSON 總被 304 擋住時，可以只在生產掛 ETag（`process.env` 用下標）：

```typescript
mount: [
  ...(process.env['NODE_ENV'] === 'production' ? [etag()] : []),
  routers('./src/routers'),
],
```

大流量也可以把快取交給 CDN。應用內 ETag 適合你還想自己控制 304 語義的時候。生產對靜態、半靜態介面建議開；高度個性化的 API 不必對全站強上。本地除錯被 304 擋住時先不掛，或硬重新整理後再看 JSON。
