---
outline: deep
---

# AsyncAPI UI

[AsyncAPI](https://www.asyncapi.com/docs) 契約生成之後，你還需要一頁給人看的介面：列出事件、入站載荷、服務端會推出哪些訊息。`@aomex/asyncapi-ui` 基於官方 [`@asyncapi/react-component`](https://github.com/asyncapi/asyncapi-react)，把這份契約渲染成瀏覽器文件頁。

想先看看介面長什麼樣，開啟 [官方演示](https://asyncapi.github.io/asyncapi-react/)。契約從哪來，見 [生成 AsyncAPI](/zh-TW/asyncapi/)。HTTP 介面文件怎麼選，見 [怎麼選文件 UI](/zh-TW/openapi/choose-ui)。

文件頁走的是普通 HTTP。中介軟體掛在 **WebApp** 上，不要掛到 `WebsocketApp`。即時連線仍然由 `src/ws.ts` 匯出、HTTP 入口 `attach`。Console 只 import `ws` 推訊息，不要 attach。

專案裡要已經有能啟動的 Web 應用，`src/web.ts` 裡有 `new WebApp`。還沒有的話，先走 [Web 應用入口](/zh-TW/web/)。手裡還要有一份 AsyncAPI：磁碟上的 `asyncapi.json` / YAML，或能在執行時呼叫 `generateAsyncapi`。還沒生成過的話，先做完 [生成 AsyncAPI](/zh-TW/asyncapi/)。

## 安裝

在專案根目錄執行：

```bash
pnpm add @aomex/asyncapi-ui
```

若打算每次開啟頁面時現生成契約，還要裝生成器：

```bash
pnpm add @aomex/asyncapi-generator
```

## 讀已經落盤的檔案

這是 CI 先 `pnpm aomex asyncapi`、再讓文件頁讀檔案的常見做法。先確認專案根目錄已經有 `asyncapi.json`。沒有的話，按 [生成 AsyncAPI](/zh-TW/asyncapi/) 跑一遍落盤。

開啟 `src/web.ts`，在 `mount` 裡掛上 `asyncapiUI`。字首不要和業務介面撞車。原來的 `routers(...)` 保留：

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

`asyncapi` 也可以指向 `.yaml` / `.yml`。路徑是相對**程序工作目錄**的，一般就是專案根目錄。檔案不存在時，開啟文件頁會失敗。

在專案根目錄啟動：

```bash
node --import tsx/esm --watch src/web.ts
```

腳手架已經配好 `pnpm start` 時，用專案自己的啟動命令也可以。

瀏覽器開啟 [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi)，或 [http://localhost:3000/asyncapi/index.html](http://localhost:3000/asyncapi/index.html)。你應看到 AsyncAPI 文件頁，標題來自契約裡的 `info.title`。同字首下的 [http://localhost:3000/asyncapi/asyncapi.json](http://localhost:3000/asyncapi/asyncapi.json) 是頁面自己拉取的規範。

只改了 Channel、沒有重新落盤時，頁面仍顯示舊契約。第一次開啟文件頁時，中介軟體會把契約讀進記憶體。之後再改磁碟上的 `asyncapi.json`，需要**重啟 HTTP 程序**，重新整理才會看到新內容。

`import.meta.main` 避免別的指令碼 import `src/web.ts` 時副作用起服。WebSocket 仍然只在這個 HTTP 入口 `attach` 一次。

## 不想提交契約檔案：每次請求現生成

不想把 `asyncapi.json` 提交進倉庫時，把 `asyncapi` 寫成函式，裡面呼叫 `generateAsyncapi`。生成器要的是 Channel 目錄，引數名是 `channels`，和落盤時一樣。不要傳 `WebsocketApp`。

`uriPrefix` 預設 `/asyncapi`，需要改路徑時再寫。

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { generateAsyncapi } from '@aomex/asyncapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code --]
    asyncapiUI({ // [!code ++]
      uriPrefix: '/asyncapi', // [!code ++]
      asyncapi: async () => { // [!code ++]
        return generateAsyncapi({ // [!code ++]
          channels: './src/channels', // [!code ++]
          docs: { // [!code ++]
            asyncapi: '3.1.0', // [!code ++]
            info: { title: 'Realtime', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

啟動後開啟 [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi)。頁面應能列出 Channel 上宣告過的事件。若幾乎是空的，回頭檢查 Channel 是否 `export const channel`，以及事件上是否掛了 `payload()` / `emit()`。

函式同樣只在第一次開啟文件頁時執行一次。改了 Channel 之後，重啟 HTTP 再重新整理。`channels` 路徑寫錯時，你會得到一份幾乎沒有事件的文件，頁面也能開啟，只是列表是空的。

腳手架會把這段邏輯抽到 `src/middleware/asyncapi.md.ts`，並給路徑加上隨機串。你可以先按上面整段寫在 `src/web.ts` 裡跑通，再按專案習慣拆檔案。

## 改文件地址：uriPrefix

預設字首是 `/asyncapi`。這個地址很好猜。腳手架會寫成類似 `/asyncapi-7c3e9a1f02b48d6e` 的字首，外人掃常見路徑不容易拿到文件頁。隨機串不是鑑權，只是抬高被撞到的成本。公網仍要配合下面的 `enable`、內網或閘道器。

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
});
```

改完後，瀏覽器要開啟新地址，例如 [http://localhost:3000/asyncapi-7c3e9a1f02b48d6e](http://localhost:3000/asyncapi-7c3e9a1f02b48d6e)。仍去訪問 `/asyncapi` 會落到別的路由，常見是 404。

和 Swagger / Redoc / Scalar 同時掛時，各套字首都要分開。

## 要不要開放文件頁：enable

`enable` 是一個函式，每次有人 GET 文件頁都會問一次。返回 `true` 才渲染頁面。返回 `false` 時請求繼續往後走，通常變成業務 404。型別上必須是函式，不能寫 `enable: false`。

整站關掉：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return false;
  },
});
```

只在非生產環境開啟：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return process.env.NODE_ENV !== 'production';
  },
});
```

生產再加本機或請求頭門檻：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

`enable` 返回 false 時，瀏覽器打不開文件頁，這是預期。公網裸奔文件頁，等於把即時通道的事件地圖一起送人。

真實 IP 依賴 Web 應用上的 `proxyIP`。反代後面若全是閘道器地址，先把 [Web 應用入口](/zh-TW/web/) 裡的代理 IP 配好，否則 `enable` 會攔錯人。

## 給文件頁加圖示：headTags

往文件 HTML 的 `<head>` 裡插標籤，例如站點圖示。`selfClosing` 預設 `true`。

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  headTags: [ // [!code highlight]
    {
      tag: 'link',
      props: {
        rel: 'shortcut icon',
        type: 'image/x-icon',
        href: '/favicon.ico',
      },
    },
  ],
});
```

重新整理文件頁，標籤頁圖示應換成你的 `/favicon.ico`。`href` 寫錯時，圖示裂開，文件本身仍能開啟。

## 生產環境怎麼掛

預設路徑 `/asyncapi` 太好猜。常見做法是加一段隨機串，並在公網用 `enable` 做 IP 或登入門檻：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => {
    return ctx?.request.ip === '127.0.0.1';
  },
});
```

腳手架還會在生產環境用 `.skip(...)` 整段跳過文件中介軟體。只改字首擋不住專門來掃的人。

契約怎麼生成、Console 怎麼落盤，仍看 [生成 AsyncAPI](/zh-TW/asyncapi/)。即時通道怎麼掛到 HTTP，見 [WebSocket 應用入口](/zh-TW/websocket/)。
