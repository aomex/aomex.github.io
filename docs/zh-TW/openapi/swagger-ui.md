---
outline: deep
---

# Swagger UI

[Swagger UI](https://swagger.io/tools/swagger-ui/) 是一份可以在瀏覽器裡開啟的 API 文件頁。它讀的是 OpenAPI 契約：列出介面、引數、響應，並且可以點 **Try it out** 在頁內發真實請求。適合本機或內網聯調。

想先看看介面長什麼樣，開啟 [官方演示](https://petstore.swagger.io/)。契約從哪來，見 [生成OpenAPI](/zh-TW/openapi/)。長文閱讀可以看 [Redoc UI](/zh-TW/openapi/redoc-ui)；另一套可試調的介面見 [Scalar UI](/zh-TW/openapi/scalar-ui)。多套 UI 可以同時掛，路徑字首不要重複。

掛上之後，瀏覽器開啟 `/swagger`（或你改過的字首）就能看到介面列表，並確認頁面拉到了契約。還沒有能啟動的 aomex Web 專案時，先走 [快速安裝](/zh-TW/starting/installation)。還沒生成過契約的話，先做完 [生成OpenAPI](/zh-TW/openapi/)：要麼磁碟上有 `openapi.json`，要麼能在執行時呼叫 `generateOpenapi`。動態生成時，Web 入口要 `export` 出 `app`，並且用 `import.meta.main` 包住 `app.listen()`，避免別的指令碼 import 時副作用起服。

## 裝上 Swagger UI

在**專案根目錄**執行：

```bash
pnpm add @aomex/swagger-ui
```

動態生成還需要：

```bash
pnpm add @aomex/openapi-generator
```

## 用已經落盤的 openapi.json

這是 CI 先 `pnpm aomex openapi`、再讓文件頁讀檔案的常見做法。先確認專案根目錄已經有 `openapi.json`。沒有的話，按 [生成OpenAPI](/zh-TW/openapi/) 跑一遍落盤。

開啟 `src/web.ts`，在 `mount` 裡、`routers(...)` 之前或之後掛上 `swaggerUI`。字首不要和業務介面撞車。

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

啟動：

```bash
pnpm start
```

瀏覽器開啟 [http://localhost:3000/swagger](http://localhost:3000/swagger)。你應看到 Swagger UI 頁面，標題來自契約裡的 `info.title`，下面是介面列表。同字首下的 [http://localhost:3000/swagger/openapi.json](http://localhost:3000/swagger/openapi.json) 是頁面自己拉取的規範。

路徑寫錯、或檔案還沒生成時，開啟文件頁會失敗。只改了路由、沒有重新落盤時，頁面仍顯示舊契約。

`openapi` 也可以指向 `.yaml` / `.yml`。

## 不落盤：執行時 generateOpenapi

不想維護靜態檔案時，把 `openapi` 寫成函式，裡面呼叫 `generateOpenapi`。必須把**與線上同一份** `app` 傳進去，這樣鑑權、套殼才和真環境一致。

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code --]
    swaggerUI({ // [!code ++]
      uriPrefix: '/docs', // [!code ++]
      openapi: () => { // [!code ++]
        return generateOpenapi({ // [!code ++]
          routers: './src/routers', // [!code ++]
          app, // [!code ++]
          docs: { // [!code ++]
            openapi: '3.2.1', // [!code ++]
            info: { title: 'My API', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

`pnpm start` 後開啟 [http://localhost:3000/docs](http://localhost:3000/docs)。改一條路由的 `summary` 再重新整理，頁面上的標題應跟著變。忘了傳 `app`、或另建了一份精簡 `WebApp` 時，頁面上可能顯示「無需鑑權」，聯調卻 401。

全站開了 [響應體套殼](/zh-TW/web/envelope) 時，文件頁會跳過套殼，不會被包成業務 JSON。

`swaggerUI` 是普通 Web 中介軟體，不改變業務路由上 `ctx` 的型別。

## 改文件地址

預設字首是 `/swagger`。這個地址很好猜。腳手架會寫成類似 `/swagger-7c3e9a1f02b48d6e` 的字首，外人掃常見路徑不容易拿到文件頁。隨機串**不是鑑權**，只是抬高被撞到的成本。公網仍要配合下面的 `enable`、內網或閘道器。

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
});
```

改完後，瀏覽器要開啟新地址，例如 [http://localhost:3000/swagger-7c3e9a1f02b48d6e](http://localhost:3000/swagger-7c3e9a1f02b48d6e)。仍去訪問 `/swagger` 會 404 或落到別的路由。

和 Redoc / Scalar 同時開時，三套字首都要分開。

## 要不要開放文件頁

`enable` 是一個函式，每次有人 GET 文件頁都會問一次。返回 `true` 才渲染頁面；返回 `false` 時請求繼續往後走，通常變成業務 404。型別上必須是函式，不能寫 `enable: false`。

整站關掉：

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return false;
  },
});
```

只在非生產環境開啟：

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

生產再加本機或請求頭門檻：

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

`enable` 返回 false 時，瀏覽器打不開文件頁。這是預期行為。公網裸奔 Swagger，等於把 API 地圖和 Try it out 一起送人。

## 給文件頁加圖示

往文件 HTML 的 `<head>` 裡插標籤，例如站點圖示。`selfClosing` 預設 `true`。

```typescript
swaggerUI({
  openapi: './openapi.json',
  headTags: [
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

## 和另外兩套 UI 一起用

怎麼選、怎麼並存，見 [怎麼選文件 UI](/zh-TW/openapi/choose-ui)。

::: warning
公網環境請同時使用不容易猜到的 `uriPrefix` 和 `enable`（或網路隔離）。只改字首擋不住專門來掃的人。
:::
