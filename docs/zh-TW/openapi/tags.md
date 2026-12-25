---
outline: deep
---

# Tags 分組

OpenAPI 用 **tag** 把介面分到文件頁側欄的一組一組裡。你在 Swagger / Redoc / Scalar 左側看到的「User」「Order」，就是 tag。aomex 掃路由時會給每條介面掛上 tags。你沒寫時，預設用**路由檔名裡第一個點之前的那段**。`user.router.ts` 會變成 `user`，側欄能讀，但和業務名對不上時仍建議顯式寫上。

給一組使用者介面寫上 `tags: ['User']` 之後，重新生成契約，文件 UI 左側就會出現這個分組。分組說明、以及把某條內部路由藏起來，也在本頁。

路由寫法見 [介面路由](/zh-TW/web/router)。生成步驟見 [生成OpenAPI](/zh-TW/openapi/)；選哪套頁面見 [怎麼選文件 UI](/zh-TW/openapi/choose-ui)。生成時要傳入與線上同一份 `app`（`WebApp` 例項），不要再手寫一份 `mount`。

## 在 Router 上統一打標籤

同一檔案、同一業務域的介面，在 `new Router` 上寫一次即可。這份 `docs` 會合並進該檔案裡每條路由。

開啟 `src/routers/user.router.ts`（沒有就新建）：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ // [!code focus:4]
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: '使用者列表' },
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  docs: { summary: '使用者詳情' },
  action: async (ctx) => {
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

確認 `src/web.ts` 已 `export const app`，並且 `mount` 裡有 `routers('./src/routers')`。按 [生成OpenAPI](/zh-TW/openapi/) 生成，或掛上文件 UI 後重新整理。

兩條路由在文件裡都應落在 **User** 分組下。若不寫 tags，檔名是 `user.router.ts` 時，預設 tag 是 `user`（生成器去掉檔名裡第一個 `.` 及之後的部分）。業務域檔案建議顯式寫上你想在側欄看到的名字。

`pnpm start` 後，介面本身不依賴 tag：開啟 [http://localhost:3000/users](http://localhost:3000/users) 仍返回 `[]`。tag 隻影響文件分組。

## 單條路由覆蓋或追加

方法級 `docs` 與 Router 級是淺合併：後寫的欄位覆蓋先寫的。只改 `summary` 時，Router 上的 `tags` 會保留。若方法上也寫了 `tags`，則**整份替換** Router 的 tags，不會自動把兩個陣列拼在一起。

跨域介面（既算訂單又算匯出）把多個名字寫進同一個陣列：

```typescript
// src/routers/order.router.ts
import { Router } from '@aomex/web';

export const router = new Router({
  prefix: '/orders',
  docs: { tags: ['Order'] },
});

router.get('/export', {
  docs: { // [!code focus:4]
    tags: ['Order', 'Export'],
    summary: '匯出訂單',
  },
  action: async (ctx) => {
    ctx.send('ok');
  },
});
```

重新生成後，`GET /orders/export` 會同時出現在 **Order** 和 **Export** 下。方法上寫了 `tags: ['Export']` 卻忘了帶上 `'Order'` 時，這條介面會從 Order 分組裡消失。

## 給 tag 本身寫說明

路由上的 `tags: ['User']` 只貢獻**名字**。要在文件頂部給分組加一段介紹（支援 Markdown），在 `generateOpenapi` 的 `docs.tags` 裡宣告同名項。Console 落盤的 `openapi({ docs })` 用同一套欄位。

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: {
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
    tags: [ // [!code highlight]
      {
        name: 'User',
        description:
          '使用者與資料。\n\n- 列表分頁從 **1** 起\n- 詳情 404 表示不存在',
      },
      { name: 'Order', description: '下單與履約' },
    ],
  },
});
```

生成結束後，路由裡用到、但 `docs.tags` 尚未宣告的名字會被補進文件（只有 `name`，沒有 description）。想控制分組文案或排序，在 `docs.tags` 裡先寫全常用分組。`name` 必須和路由上的字串完全一致，大小寫不同會變成兩個分組。

更長的 Markdown 寫法見 [Markdown 文案](/zh-TW/openapi/markdown)。

怎麼確認成功：開啟文件 UI，點左側 **User**，標題下應出現你寫的說明。說明沒出現時，先核對 `name` 是否和路由 tags 一致，再確認文件 UI 讀的是新生成的契約。

## 不進文件的路由

某條路由不進契約時，設 `docs: { showInOpenapi: false }`。例如自己提供 `/openapi.json` 的那條。它的 tags 不會出現在已使用列表裡，也就不會因為這條路由多出一個空分組。

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { // [!code focus:5]
    showInOpenapi: false,
    summary: 'OpenAPI 規範（僅供內部）',
    tags: ['Meta'],
  },
  action: async (ctx) => {
    const document = await generateOpenapi({
      routers: './src/routers',
      app,
      docs: {
        openapi: '3.2.1',
        info: { title: 'My API', version: '1.0.0' },
      },
    });
    ctx.send(document);
  },
});
```

即便寫了 `tags: ['Meta']`，這條路由也不會出現在契約裡，更不會單獨多出一個 **Meta** 分組。`pnpm start` 後仍可開啟 [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json) 拿到 JSON；只是文件 UI 的側欄裡沒有它。

長說明怎麼寫，見 [Markdown 文案](/zh-TW/openapi/markdown)。在瀏覽器裡看分組效果，開啟 [Swagger UI](/zh-TW/openapi/swagger-ui) · [Redoc UI](/zh-TW/openapi/redoc-ui) · [Scalar UI](/zh-TW/openapi/scalar-ui)。
