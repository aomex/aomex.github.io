---
outline: deep
---

# Redoc UI

[Redoc](https://redocly.com/docs/redoc) 把 OpenAPI 契約渲染成適合長文閱讀的說明頁：左側導航、可摺疊的欄位說明，看起來像一份介面說明書。它**不能在頁內直接試調**。要在瀏覽器裡發請求，請用 [Swagger UI](/zh-TW/openapi/swagger-ui)、[Scalar UI](/zh-TW/openapi/scalar-ui)，或你自己的客戶端。

想先看看介面，開啟 [官方演示](https://redocly.github.io/redoc/)。契約從哪來，見 [生成OpenAPI](/zh-TW/openapi/)。多套 UI 可以同站並存，路徑字首不要重複。

在 `src/web.ts` 掛上 `redocUI` 後，開啟 `/redoc`（或你設的字首），左側應能看到按分組排好的介面說明。還沒有能啟動的專案時，先走 [快速安裝](/zh-TW/starting/installation)。還沒生成過 OpenAPI 的話，先做完 [生成OpenAPI](/zh-TW/openapi/)。動態生成時，Web 入口要 `export` 出 `app`，並用 `import.meta.main` 包住 `app.listen()`。

## 裝上 Redoc

在**專案根目錄**執行：

```bash
pnpm add @aomex/redoc-ui
```

動態生成還需要：

```bash
pnpm add @aomex/openapi-generator
```

## 掛上 Redoc，讀落盤檔案

開啟 `src/web.ts`，在 `mount` 裡掛上 `redocUI`。`openapi` 可以是 JSON 或 YAML 路徑。先確認專案根已經有這份檔案。

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code highlight]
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

瀏覽器開啟 [http://localhost:3000/redoc](http://localhost:3000/redoc)。你應看到 Redoc 頁面：左側是介面分組，右側是說明。頁面上**沒有** Try it out。同字首下可以開啟 [http://localhost:3000/redoc/openapi.json](http://localhost:3000/redoc/openapi.json) 核對規範。

`openapi.yaml` 路徑寫錯、或構建時沒把檔案拷進執行目錄時，線上會打不開。契約走落盤時，改路由後記得再跑 [生成OpenAPI](/zh-TW/openapi/)。

## 執行時生成契約

不想維護靜態檔案時，把 `openapi` 寫成函式。`generateOpenapi` 必須傳入與線上同一份 `app`。

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code --]
    redocUI({ // [!code ++]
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

`pnpm start` 後開啟 [http://localhost:3000/redoc](http://localhost:3000/redoc)。忘了傳 `app` 時，文件裡的鑑權、套殼會和真環境對不上。

`redocUI` 是普通 Web 中介軟體，不改變業務路由上 `ctx` 的型別。全站開了 [響應體套殼](/zh-TW/web/envelope) 時，文件頁會跳過套殼。

## 和 Swagger 分字首並存

產品看 Redoc、研發用 Swagger 試調時，兩套可以掛在同一個應用上，讀同一份檔案：

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { redocUI } from '@aomex/redoc-ui';

mount: [
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718', // [!code highlight]
  }),
  routers('./src/routers'),
],
```

兩個字首寫成一樣時，後掛上的那套會搶路由，先掛上的頁面打不開或內容錯亂。

::: warning
Redoc 不能在頁內試調。把 Redoc 連結發給要聯調的同事時，對方只能讀、不能點著發請求，容易誤以為介面壞了。試調請另給 Swagger / Scalar 地址。
:::

## 改文件地址

預設字首是 `/redoc`。建議改成帶隨機串的路徑，降低被掃到的機率。隨機串不是鑑權。

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
});
```

改完後開啟新地址。仍訪問 `/redoc` 會打不開這份文件。

## 要不要開放文件頁

`enable` 是函式，每次 GET 都會問。返回 `false` 時不渲染 Redoc。不能寫成 `enable: false`。

生產關掉文件頁：

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

按請求做門檻：

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

## 給文件頁加圖示

```typescript
redocUI({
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

`selfClosing` 預設 `true`。結構和 [Scalar UI](/zh-TW/openapi/scalar-ui) 相同。

怎麼選、三套對照，見 [怎麼選文件 UI](/zh-TW/openapi/choose-ui)。
