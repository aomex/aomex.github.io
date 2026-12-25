---
outline: deep
---

# 美化 JSON

介面預設返回的 JSON 往往擠成一行。開發時在瀏覽器或 `curl` 裡看這樣的 body，很難找到某個欄位。美化 JSON 就是把同一份資料改成帶縮排、換行的文本，Content-Type 仍是 JSON，欄位一個不少。

`@aomex/pretty-json` 的 `prettyJson()` 在路由寫完響應之後，把 JSON body 格式化成可讀文本。生產環境預設不要全站開啟：縮排會讓體積明顯變大。公開介面也不該靠一個 query 引數把響應放大。已經有能跑的 [Web 應用](/zh-TW/web/)，以及一條會 `ctx.send({ ... })` 的路由。中介軟體掛在 `src/web.ts` 的 `mount` 裡，不熟先看 [中介軟體](/zh-TW/core/middleware)。

在專案根目錄執行：

```bash
pnpm add @aomex/pretty-json
```

## 開發時掛上，curl 應看到縮排

`prettyJson()` 不傳引數時，**預設就會美化**（`enable` 預設為 `true`，每級縮排 2 個空格）。本地圖省事可以直接掛無參呼叫。更穩妥的做法是按環境開啟，避免這份配置原樣進生產。

開啟 `src/web.ts`：

```typescript
// src/web.ts
import { prettyJson } from '@aomex/pretty-json';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    prettyJson({ // [!code focus:4]
      enable: process.env['NODE_ENV'] !== 'production',
      query: 'pretty',
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

準備一條返回物件的路由，例如開啟或新建 `src/routers/demo.router.ts`：

```typescript
// src/routers/demo.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/demo/user', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

在專案根目錄執行 `pnpm start`。`NODE_ENV` 不是 `production` 時：

```bash
curl -s http://localhost:3000/demo/user
```

成功時應看到類似：

```json
{
  "id": 1,
  "name": "Ada"
}
```

而不是 `{"id":1,"name":"Ada"}`。瀏覽器直接開啟這個地址，頁面上也是帶縮排的文本。

`prettyJson()` 不往 `ctx` 上加欄位。只有框架認為是 JSON 的 body 才會被改寫。物件模式的可讀流也會被美化；普通位元組流（例如你把已經 stringify 過的文本當流送出）不會被美化。值為 `undefined` 的欄位在 JSON 裡本來就會被丟掉，美化後同樣不會出現。

把中介軟體掛到 `routers` **後面**時，路由已經把緊湊 JSON 送出，body 不會再被改，你仍看到一行。

`prettyJson()` 預設是開啟的。生產忘了關 `enable`，大列表的響應可能變成緊湊 JSON 的好幾倍。上線前用 `curl` 看一眼生產配置下的 body 是不是又擠回一行。

## 全站開關：`enable`

`enable` 決定「不看 query 時，要不要美化」。

- 預設：`true`。
- 只在你自己電腦上跑、並且能接受更大的 body 時，可以保持 `true`。
- 生產，或任何會被別人訪問的環境，改成 `false`。關掉之後，還可以靠下面的 `query` 按需開啟。

生產關掉全站美化：

```typescript
prettyJson({
  enable: false,
  query: 'pretty',
}),
```

重啟後再 `curl` `/demo/user`，body 應回到一行。若仍帶縮排，檢查程序的 `NODE_ENV` 是不是根本沒設成 `production`，或 `query` 被誤觸發了。

## 地址後面加引數才美化：`query`

`query` 是查詢字串裡的**引數名**。請求的 query 裡**出現這個鍵**時，即使 `enable` 是 `false`，也會美化。不要求寫成 `?pretty=true`，`?pretty` 即可。

- 預設：不配。不配時，光在地址後面加 `?pretty` **沒有效果**。
- 生產全站關閉、只給內部排查留一個開關時再配，例如訪問 `/internal/debug/state?pretty`。
- 公開路由不要靠這個開關當正式能力：任何人都能加上這個引數，把響應撐大。

```typescript
prettyJson({
  enable: false,
  query: 'pretty',
}),
```

```bash
curl -s "http://localhost:3000/demo/user"
curl -s "http://localhost:3000/demo/user?pretty"
```

第一條應是一行；第二條應帶縮排。引數名必須和 `query` 的值完全一致：配了 `'pretty'`，寫成 `?Pretty` 或 `?format=pretty` 都不會生效。

## 縮排用幾個空格：`spaces`

`spaces` 是每一級縮排用幾個空格，對應把物件格式化成 JSON 文本時的縮排寬度。

- 預設：`2`。
- 團隊約定 4 空格，或你希望更緊 / 更寬時再改。
- 改大隻會讓 body 更長，不會改變欄位。

```typescript
prettyJson({
  enable: true,
  spaces: 4,
}),
```

再請求 `/demo/user`，`"id"` 前面應是 4 個空格，而不是 2 個。`spaces: 0` 時幾乎看不出美化效果，一般保持 2 或 4。

美化後的 body 更長。[Compress](/zh-TW/web/middleware/compress) 能再壓回去一部分，但根源仍是 pretty 把文本撐開了。生產不要指望「先美化再壓縮」當作對外介面的預設形態。本地可以 `enable: true`，或全站關閉、只用 `?pretty`；生產用 `enable: false`。JSON 業務形態見 [約束響應](/zh-TW/web/response)。
