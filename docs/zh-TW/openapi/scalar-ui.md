---
outline: deep
---

# Scalar UI

[Scalar](https://github.com/scalar/scalar) 是一份 API 文件頁：閱讀介面比較新，也可以在頁內試調。它讀的是 OpenAPI 契約，來源可以是落盤的 `openapi.json` / YAML，或執行時 `generateOpenapi`。

想先看看介面，開啟 [官方演示](https://galaxy.scalar.com/)，產品介紹見 [Scalar 文件](https://docs.scalar.com/)。契約從哪來，見 [生成OpenAPI](/zh-TW/openapi/)。可與 [Swagger UI](/zh-TW/openapi/swagger-ui) / [Redoc UI](/zh-TW/openapi/redoc-ui) 同站並存，`uriPrefix` 不要撞車（預設 `/scalar`）。

掛上之後，本機開啟 `/scalar`（或你設的字首）就能看到介面文件，並確認頁面能拉到契約。還沒有能啟動的專案時，先走 [快速安裝](/zh-TW/starting/installation)。還沒生成過 OpenAPI 的話，先做完 [生成OpenAPI](/zh-TW/openapi/)。動態生成時，Web 入口要 `export` 出 `app`，並用 `import.meta.main` 包住 `app.listen()`。腳手架預設掛的就是 Scalar，路徑常帶隨機串。

## 裝上 Scalar

在**專案根目錄**執行：

```bash
pnpm add @aomex/scalar-ui
```

動態生成還需要：

```bash
pnpm add @aomex/openapi-generator
```

## 用已經落盤的契約

開啟 `src/web.ts`，在 `mount` 裡掛上 `scalarUI`：

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

也支援 `.yaml` / `.yml` 路徑。

啟動：

```bash
pnpm start
```

瀏覽器開啟 [http://localhost:3000/scalar](http://localhost:3000/scalar)。你應看到 Scalar 文件頁，並能按頁面提示試調。同字首下的 [http://localhost:3000/scalar/openapi.json](http://localhost:3000/scalar/openapi.json) 是頁面拉取的規範。

檔案不存在或路徑寫錯時，文件頁打不開。只改程式碼、不重新落盤時，頁面仍是舊契約。

## 執行時 generateOpenapi

腳手架更常見的做法是不落盤，直接在 `openapi` 函數里生成。必須傳入與線上同一份 `app`：

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code --]
    scalarUI({ // [!code ++]
      uriPrefix: '/api-docs', // [!code ++]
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

`pnpm start` 後開啟 [http://localhost:3000/api-docs](http://localhost:3000/api-docs)。`generateOpenapi` 必須傳入與線上同一份 `app`，否則頁面上的鑑權、套殼會和真環境對不上。

`scalarUI` 是普通 Web 中介軟體。全站開了 [響應體套殼](/zh-TW/web/envelope) 時，文件頁會跳過套殼。

## 改文件地址

預設 `/scalar` 很好猜。建議改成帶隨機串的路徑。隨機串不是鑑權。

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
});
```

改完後開啟新地址。和 Swagger / Redoc 同時開時，三個字首都要分開。

## 要不要開放文件頁

`enable` 必須是函式，不能寫 `enable: false`。返回 `false` 時不渲染文件頁。

開發環境才打開：

```typescript
scalarUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.ENABLE_API_DOCS === '1';
  },
});
```

按請求做門檻：

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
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
scalarUI({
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

`selfClosing` 預設 `true`。

::: warning
公網裸奔文件 UI，等於把 API 地圖和試調入口一起送人。請同時使用不容易猜到的字首，以及 `enable` 或網路隔離。
:::

怎麼選、三套對照，見 [怎麼選文件 UI](/zh-TW/openapi/choose-ui)。
