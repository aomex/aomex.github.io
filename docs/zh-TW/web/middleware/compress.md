---
outline: deep
---

# 響應壓縮

介面一次返回很大的 JSON、報表或文本時，可以把響應體壓小再發給瀏覽器，省頻寬，弱網也更快看到結果。瀏覽器會在請求裡帶上 `Accept-Encoding`，宣告自己能解開哪些演算法；服務端選一種壓完，並在響應頭寫上 `Content-Encoding`。

`@aomex/compress` 的 `compress()` 就做這件事。常見演算法包括 gzip、Brotli（響應頭裡的 `br`）、zstd、deflate。客戶端都支援時，優先順序是 **zstd → br → gzip → deflate**。

**生產環境優先在 Nginx 或 CDN 上壓縮**（Nginx 常見寫法是 `gzip on;`，Brotli 要另開模組）。壓縮很耗 CPU，放在閘道器更合適。只有本機直連 Node、前面沒有反代、或閘道器暫時壓不了某種編碼時，再在應用裡掛 `compress()`。應用和閘道器不要同時壓同一條響應。已經有能跑的 [Web 應用](/zh-TW/web/)，並且有一條會返回 JSON 的路由。`mount` 就是把中介軟體按順序掛到 `WebApp` 上，不熟先看 [中介軟體](/zh-TW/core/middleware)。

在專案根目錄執行：

```bash
pnpm add @aomex/compress
```

## 先掛上，用大 JSON 看響應頭

確認邊緣**沒有**在壓同一條響應後，把 `compress()` 掛進 `src/web.ts` 的 `mount`。中介軟體會等後面的路由把 body 寫好，再按 `Accept-Encoding` 決定壓不壓。業務照常 `ctx.send`，不必在 action 裡判斷 gzip。

```typescript
// src/web.ts
import { compress } from '@aomex/compress';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    compress(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

建議順序：訪問日誌、[響應時間](/zh-TW/web/middleware/response-time) 放前面；`compress()` 靠近路由，這樣才能看到最終 body。掛到 `routers` **後面**時，路由已經把響應送出，壓縮輪不到，響應頭裡不會出現 `Content-Encoding`。

預設小於約 1024 位元組的 body 不會壓。為了驗證，在路由裡返回一段明顯超過 1KB 的 JSON。開啟或新建 `src/routers/demo.router.ts`：

```typescript
// src/routers/demo.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/demo/large', { // [!code focus:8]
  action: async (ctx) => {
    const items = Array.from({ length: 80 }, (_, i) => {
      return { id: i, name: `item-${i}`, note: 'compress-demo-padding' };
    });
    ctx.send({ items });
  },
});
```

啟動應用（腳手架常用 `pnpm start`）後：

```bash
curl -i -H 'Accept-Encoding: gzip' http://localhost:3000/demo/large
```

成功時響應頭裡有：

```http
Content-Encoding: gzip
Vary: Accept-Encoding
```

`curl` 預設不一定宣告 gzip，上面這條加了 `Accept-Encoding`。若客戶端什麼編碼都不接受，即使 body 很大也不會壓，這時仍能看到 `Vary: Accept-Encoding`。瀏覽器 Network 面板裡，同一條請求的 Size 一列，壓縮後通常會小於未壓縮時的體積。

`compress()` 會讓後面的路由能寫 `ctx.needCompress`：`true` 表示這條響應強制嘗試壓縮，`false` 表示這條不要壓。不寫則按閾值、型別、客戶端能力自動判斷。

下面這些情況**不會**壓縮（響應頭裡看不到 `Content-Encoding`，或仍保持你原來寫上的編碼）：

- 沒有 body，或狀態碼本身沒有正文（例如 204）
- HEAD 請求
- 響應已經帶了 `Content-Encoding`（例如靜態檔案已經送出預壓產物）
- `Cache-Control` 含 `no-transform`
- Content-Type 是 `text/event-stream`（[SSE](/zh-TW/web/sse)）。即使你寫了 `ctx.needCompress = true` 也不會壓，避免把事件流攢成一整塊再送出

圖片（如 `image/png`）預設不壓。二進位制下載若 Content-Type 是 `application/octet-stream`，預設可壓型別判斷會認為它可以壓；不想壓時用後面的 `filter`，或在該路由寫 `ctx.needCompress = false`。

Nginx / CDN 已經 gzip 或 Brotli 時，應用裡再掛 `compress()`，體積未必更小，CPU 和延遲卻可能各算一份。兩邊只留一處。

## 小響應不要壓：`threshold`

`threshold` 是「body 至少要有這麼大才壓」。太小的 JSON 壓完往往更大或省不了多少，卻白耗 CPU。

- 預設：`1024`。數字、或不帶單位的字串，單位都是 **byte**。也可以寫 `'4kb'`、`'23kb'`、`'1mb'`。
- 匯出、大列表可以加大。確認小響應也值得壓時再減小（少見）。
- 只對**非流式** body 檢查體積。檔案流、未知長度的流不走這個門檻。
- `ctx.needCompress = true` 時，這條門檻會被跳過。

開啟 `src/web.ts`，給已經掛上的 `compress()` 加上閾值：

```typescript
compress(), // [!code --]
compress({ // [!code ++]
  threshold: '4kb', // [!code ++]
}), // [!code ++]
```

用大約 2KB 的介面再請求：不應出現 `Content-Encoding`。把閾值改回預設或 `'1kb'`，同樣的請求應重新出現壓縮頭。

閾值寫得過大（例如 `'10mb'`）時，日常列表介面永遠不壓。寫成無法解析的單位時，啟動或首次壓縮可能直接失敗，按型別提示改回 `'4kb'` 這種寫法。

## 只壓某類響應：`filter`

`filter` 根據響應的 Content-Type 決定壓不壓。返回 `true` 才繼續。

- 預設：按 [compressible](https://www.npmjs.com/package/compressible) 判斷（文本、JSON、JavaScript 等為可壓；常見圖片、影片為不可壓）。
- 只想壓 JSON、放過其它文本，或預設把 `application/octet-stream` 當成可壓、但你的下載介面不想壓時，再寫自己的函式。
- `ctx.needCompress = true` 時，**不會**再問 `filter`。`ctx.needCompress = false` 則整條跳過，也不問 `filter`。

```typescript
compress({
  threshold: '2kb',
  filter: (contentType) => { // [!code highlight]
    return contentType.includes('json') || contentType.startsWith('text/');
  },
}),
```

返回 JSON 的大介面應仍帶 `Content-Encoding`。若某條路由把型別設成 `application/javascript`，按上面的函式就不會壓。`filter` 寫反（該壓的返回了 `false`）時，Network 裡 Size 不會變小，也沒有 `Content-Encoding`。

## 單條路由強制開或關

全站規則照顧不到的出口，在 **action 裡**改這一條，不要為了一條路由改全站 `filter`。

強制壓縮（即使沒達到 `threshold`）。開啟 `src/routers/demo.router.ts`，追加：

```typescript
router.get('/demo/small-but-compress', {
  action: async (ctx) => {
    ctx.needCompress = true; // [!code highlight]
    ctx.send({ ok: true, note: 'short body' });
  },
});
```

若補全裡看不到 `needCompress`，先確認 `compress()` 真的掛在全域性 `mount` 裡，並按 [應用入口](/zh-TW/web/) 做了 `WebApp.Infer`。仍沒有型別時，可以寫成：

```typescript
import type { CompressProps } from '@aomex/compress';

(ctx as typeof ctx & CompressProps).needCompress = true;
```

某條下載或自定義流不要壓：

```typescript
router.get('/demo/raw', {
  action: async (ctx) => {
    ctx.needCompress = false; // [!code highlight]
    ctx.send({ items: ['still-json-but-do-not-compress'] });
  },
});
```

`needCompress = false` 後，即使 body 很大、客戶端支援 gzip，也不應出現 `Content-Encoding`。寫成 `true` 卻仍不壓時，先看是不是 SSE、HEAD、已經帶了編碼、或客戶端沒宣告支援的演算法。

SSE 預設已經跳過，一般不用再寫 `needCompress`。其它長連線分幀、你不希望被攢包的流，仍建議在該路由設 `false`。

## 關掉某一種演算法，或改壓縮引數

`zstd`、`br`、`gzip`、`deflate` 四個選項各自管一種演算法：

- 不寫：啟用，並用該演算法的預設引數（Brotli 預設質量偏快，避免把 CPU 打滿）。
- 寫成 `false`：停用這種演算法。客戶端只接受被你關掉的演算法時，會改用它還支援的下一種；一種都不剩就不壓。
- 寫成物件：把引數交給 Node 的壓縮實現。欄位與 [Node.js zlib](https://nodejs.org/api/zlib.html) 一致。不確定就保持預設，先用「關掉某演算法」解決大多數問題。

邊緣已經做了 Brotli、Node 裡只想留 gzip，或某客戶端對某演算法有 bug 時，再關。確認 CPU 或體積有明確目標時再小步改引數。質量拉太高時，響應會變慢。

只要 gzip、關掉 Brotli 和 zstd：

```typescript
compress({
  threshold: '4kb',
  br: false, // [!code highlight]
  zstd: false, // [!code highlight]
}),
```

這時即使請求頭是 `Accept-Encoding: br, gzip`，也應看到 `Content-Encoding: gzip`，而不是 `br`。

需要略調 gzip 級別時（數字越大通常越小越慢，具體範圍以 Node 文件為準）：

```typescript
import zlib from 'node:zlib';
import { compress } from '@aomex/compress';

compress({
  gzip: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

Brotli 質量寫在 `params` 裡，同樣先查 Node 文件再改：

```typescript
import zlib from 'node:zlib';

compress({
  br: { // [!code focus:5]
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
    },
  },
}),
```

zstd、deflate 的開關寫法相同：`zstd: false`、`deflate: false`。寫成物件時沿用該演算法的預設引數，再按 Node 文件改欄位：

```typescript
compress({
  zstd: false,
  deflate: false,
}),
```

```typescript
import zlib from 'node:zlib';

compress({
  zstd: {},
  deflate: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

把四種演算法全設成 `false` 時，中介軟體仍會寫 `Vary: Accept-Encoding`，但永遠不會出現 `Content-Encoding`。這和「沒掛 compress」不一樣，卻同樣達不到省流量的目的。

## 和 ETag、靜態檔案一起用

[靜態檔案](/zh-TW/web/middleware/serve-static) 若已經送出目錄裡的 `.gz` / `.br`，響應會帶上 `Content-Encoding`，應用層 `compress()` 會跳過，避免壓第二次。

與 [ETag](/zh-TW/web/middleware/etag) 疊用時，壓縮會改寫 body。改完掛載順序後，用真實請求看兩件事：帶 `If-None-Match` 時是否仍 304，以及體積是否變小。

本地直連 Node 可以掛 `compress()`。生產有 Nginx / CDN 時優先邊緣壓縮，應用層不要再掛。邊緣暫時壓不了時，再考慮應用內壓縮，並關掉閘道器上的同類模組。
