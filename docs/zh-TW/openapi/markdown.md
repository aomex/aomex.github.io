---
outline: deep
---

# Markdown 文案

OpenAPI 裡不少 **description** 欄位會按 [CommonMark](https://spec.commonmark.org/) 渲染。Swagger UI、Redoc、Scalar 都會解析這些說明。aomex 不另外發明語法：你在字串裡寫 Markdown，生成進契約後，由文件頁展示。

適合寫：介面背景、鑑權說明、分頁約定、錯誤說明。`summary` 仍保持**一行短標題**——側欄和列表主要看它。

整站說明寫在 `docs.info.description`，分組說明寫在 `docs.tags[].description`，單條介面寫在方法級 `docs.description`。改完後重新生成，開啟文件 UI 應能看到標題、列表被渲染出來。生成步驟見 [生成OpenAPI](/zh-TW/openapi/)。生成時傳入與線上同一份 `app`，不要再手寫 `mount`。分組名字從哪來，見 [Tags 分組](/zh-TW/openapi/tags)。最好已經能開啟一套文件 UI，方便看渲染效果，選型見 [怎麼選文件 UI](/zh-TW/openapi/choose-ui)。

正文裡如果出現 `` `Bearer <token>` `` 這種尖括號，在**文件站自己的 Markdown**裡要包進反引號；寫進 OpenAPI 的 description 字串時，按普通文本寫即可。

## 在 generateOpenapi 裡寫整站說明

整站說明放 `docs.info.description`。分組說明放 `docs.tags[].description`，名字要和路由上的 tag 一致。

新建或改你的生成指令碼（也可以把同一份 `docs` 傳給 Console 的 `openapi()`）：

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: {
    openapi: '3.2.1',
    info: { // [!code focus:18]
      title: 'My API',
      version: '1.0.0',
      description: `
面向內部服務的 HTTP API。

## 鑑權

除標註為公開的介面外，請帶 \`Authorization: Bearer <token>\`。

## 約定

| 項 | 說明 |
| --- | --- |
| 分頁 | \`page\` 從 **1** 起 |
| 時間 | ISO-8601，UTC |
`,
    },
    tags: [
      {
        name: 'User',
        description:
          '使用者域。\n\n詳見 [使用者模型](https://wiki.example.com/user)。',
      },
    ],
  },
});
```

模板字串裡的換行會進契約。表格、標題、加粗、行內程式碼在 Redoc 裡通常比 Swagger 更易讀。連結用普通 Markdown 連結即可。

Console 落盤同樣接收 `docs`，欄位與這裡一致，只是結果寫成檔案。見 [生成OpenAPI](/zh-TW/openapi/) 的 Console 落盤一節。

生成後開啟文件 UI：頁面頂部應出現「鑑權」「約定」這些說明。只改了指令碼、沒有重新生成、文件 UI 又在讀舊的 `openapi.json` 時，頁面不會變。

## 在路由裡寫單條介面的長說明

單條介面的長說明寫在方法級 `docs.description`。`summary` 給列表用的短句。Router 級可以寫 `deprecated` 等，與方法級淺合併。

整個檔案準備下線時，在 `new Router` 上標一次，該檔案裡的介面會在文件 UI 裡顯示刪除線：

```typescript
// src/routers/legacy.router.ts
import { Router } from '@aomex/web';

export const router = new Router({
  prefix: '/legacy',
  docs: {
    tags: ['Legacy'],
    deprecated: true, // [!code highlight]
  },
});

router.get('/ping', {
  docs: { summary: '舊版心跳（請改用 /v2/ping）' },
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

給使用者詳情寫一段說明，並宣告成功 / 失敗出口：

```typescript
// src/routers/user.router.ts
import { params, response, Router } from '@aomex/web';
import { rule } from '@aomex/common';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/:id', { // [!code focus:27]
  docs: {
    summary: '使用者詳情',
    description: `
按主鍵取使用者。

- 存在 → **200** + 使用者物件
- 不存在 → **404**（見全域性錯誤格式）

\`\`\`
GET /users/42
\`\`\`
`,
  },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: '找到使用者；body 為資料欄位',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: '使用者不存在' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

重新生成並重新整理文件 UI，點開「使用者詳情」，應看到上面的列表和示例請求。`summary` 裡塞換行時，側欄標題會擠成一團。

## 給引數和響應寫短說明

`response({ description })`、以及驗證器上的 `.docs({ description })`，同樣可以寫短 Markdown。引數說明裡少用複雜表格，側欄空間有限。

```typescript
import { query } from '@aomex/web';
import { rule } from '@aomex/common';

query({
  page: rule.int().min(1).default(1).docs({
    description: '頁碼，從 **1** 起', // [!code highlight]
  }),
});
```

把這段掛到列表路由上，生成後在文件 UI 的引數欄應看到「從 **1** 起」。

## 寫在哪裡

| 場景 | 寫哪裡 |
| --- | --- |
| 側欄標題 | `docs.summary`，不要塞換行 |
| 單條介面的操作說明、示例請求 | 方法級 `docs.description` |
| 全站約定 | `generateOpenapi` / `openapi()` 的 `docs.info.description` |
| 分組導讀 | `docs.tags[].description` |
| 程式碼圍欄 | 模板字串裡寫 \`\`\`；若和外層 TypeScript 程式碼塊打架，可改用縮排程式碼塊 |

改完文案後，重新 `generateOpenapi` 或 `pnpm aomex openapi`，再重新整理文件 UI。靜態 `openapi.json` 模式必須重新落盤，頁面才會更新。

預覽 Markdown 效果時，開啟 [Swagger UI](/zh-TW/openapi/swagger-ui) · [Redoc UI](/zh-TW/openapi/redoc-ui) · [Scalar UI](/zh-TW/openapi/scalar-ui)。
