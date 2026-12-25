---
outline: deep
---

# 生成OpenAPI

[OpenAPI](https://spec.openapis.org/oas/latest.html) 是一份描述 HTTP 介面的 JSON（或 YAML）契約：有哪些路徑、要傳什麼引數、成功和失敗長什麼樣。前端、測試、SDK、文件站都讀這份檔案。aomex 不會讓你手寫整份規範——你在路由上宣告 `query` / `body` / `params` / `response` / `docs`，再用 `@aomex/openapi-generator` 掃成 OpenAPI。

生成結果可以留在記憶體裡，交給指令碼或文件 UI；也可以經 Console 的 `openapi()` **落盤**成 `openapi.json`，給 CI、SDK 用。文件 UI 只是讀這份契約。怎麼選、怎麼掛，見 [怎麼選文件 UI](/zh-TW/openapi/choose-ui)。

先給路由補上契約，再匯出與線上同一份 `app`，生成 `openapi.json`。開啟這份檔案，裡面應能看到你剛宣告的路徑。沒掛 `query` / `body` / `response` 的路由，文件裡對應段也會空——執行時照樣能跑，只是契約不完整。`send` / `throw` 的型別收窄見 [約束響應](/zh-TW/web/response)。

還沒有能啟動的 Web 專案時，先走 [快速安裝](/zh-TW/starting/installation)。至少要有一條路由，寫法見 [介面路由](/zh-TW/web/router)。專案裡要有 `src/web.ts`（或你自己的 Web 入口），並且後面會 `export` 出 `WebApp` 例項。Console 落盤還需要 [Console 應用入口](/zh-TW/console/)。`package.json` 裡通常已有 `"aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"`。

## 裝上生成器

在**專案根目錄**執行：

```bash
pnpm add @aomex/openapi-generator
```

Console 落盤需要專案裡已有 `@aomex/console`。只在腳本里調 `generateOpenapi` 時，可以暫時不跑 CLI。

## 先在路由上把契約寫全

契約來自路由上的宣告，不是生成器猜出來的：

- `query` / `body` / `params`：入參
- `response()`：各個狀態碼出口
- `docs`：`summary`、`tags`、長說明

分組怎麼打，見 [Tags 分組](/zh-TW/openapi/tags)。`info.description` 和路由長說明裡的 Markdown，見 [Markdown 文案](/zh-TW/openapi/markdown)。

開啟或新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, query, response, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: '使用者列表' },
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({
      statusCode: 200,
      content: rule.array(rule.object({ id: rule.int(), name: rule.string() })),
    }),
  ],
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', { // [!code focus:15]
  docs: { summary: '使用者詳情' },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: '找到使用者',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: '不存在' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

確認 `src/web.ts` 的 `mount` 裡有 `routers('./src/routers')`。`pnpm start` 後訪問 [http://localhost:3000/users](http://localhost:3000/users)，你會看到 `[]`。這時執行時已經能用；OpenAPI 還要下一步生成。

路由上掛了 `body` / `query` / `params` 後，`ctx.body`、`ctx.query` 在 action 裡已是收窄後的型別，和文件 schema 同源。掛了 `response({ statusCode, content })` 後，`ctx.send` 的正文要對上 `content`。聲明瞭 200 卻 `send(201)`，通常會型別報錯。

## 匯出 WebApp，並用 import.meta.main 包住 listen

`generateOpenapi` 要的是 **`WebApp` 例項**（引數名 `app`）。生成器從這份例項讀取全域性 `mount` 和 [響應體套殼](/zh-TW/web/envelope)。**不要**再手寫一份 `mount` 陣列傳給生成器——兩份配置很容易漂開：文件裡顯示不用登入，聯調卻 401。

CLI、測試、指令碼會 `import { app }`。把 `app.listen()` 包進 `if (import.meta.main) { … }`：只有直接跑這個檔案才起服；被 Console 落盤 import 時不會搶埠。

開啟 `src/web.ts`，改成匯出 `app`，並包住啟動：

```typescript
// src/web.ts
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({ // [!code --]
export const app = new WebApp({ // [!code ++]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});

app.on('exit', (code) => { // [!code --]
  process.exit(code); // [!code --]
}); // [!code --]
app.listen(3000); // [!code --]
if (import.meta.main) { // [!code ++]
  app.on('exit', (code) => { // [!code ++]
    process.exit(code); // [!code ++]
  }); // [!code ++]
  app.listen(3000); // [!code ++]
} // [!code ++]
```

漏寫 `export const app` 時，生成指令碼 `import { app }` 會失敗。漏寫 `import.meta.main` 時，你一跑 `pnpm aomex openapi`，HTTP 可能跟著起來，埠被佔用。

腳手架專案若用 `src/web.ts` 直接 `listen`，落盤前同樣要把 `app` 匯出來，並把 listen 限制在「直接執行本檔案」時。

## 用 generateOpenapi 在記憶體裡生成

新建一個指令碼，例如 `scripts/generate-openapi.ts`（沒有 `scripts` 目錄就先建）：

```typescript
// scripts/generate-openapi.ts
import { writeFile } from 'node:fs/promises';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '../src/web';

const document = await generateOpenapi({
  routers: './src/routers',
  app, // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: '對外 HTTP API。鑑權與分頁約定見各 tag 說明。',
      termsOfService: 'https://example.com/terms',
      contact: { name: 'API 支援', email: 'api@example.com' },
      license: { name: 'MIT', url: 'https://opensource.org/licenses/MIT' },
    },
  },
  fix: (doc) => {
    doc.servers = [{ url: 'https://api.example.com' }];
    return;
  },
});

await writeFile('openapi.json', JSON.stringify(document, null, 2));
```

在專案根目錄跑（路徑別名 `@/` 需要專案自己的啟動方式；腳手架可用現有的 Node 配置）：

```bash
node --import tsx/esm --config-file=node.config.json scripts/generate-openapi.ts
```

若專案沒有 `tsx`，先 `pnpm add -D tsx`。成功後根目錄出現 `openapi.json`。用編輯器開啟，應能看到 `"openapi": "3.2.1"`，以及 `/users`、`/users/{id}`。

`generateOpenapi` **不啟動 HTTP**，也不會替路由做校驗。它只讀你宣告過的契約。

### generateOpenapi 的選項

按「先最小能跑，再補常改項」來用：

**`routers`**：必填。和 Web 掃路由用同一個路徑，一般是 `'./src/routers'`。寫錯目錄時，生成結果裡 `paths` 是空的。

**`app`**：必填。傳入與線上同一份 `WebApp` 例項。型別上漏傳過不了編譯。傳了另一套 mount / envelope 時，文件裡的鑑權、錯誤體、套殼會和真環境對不上。

**`docs`**：必填。其中 **`docs.openapi` 必填**，用來選匯出版本。推薦 `'3.2.1'`；目標工具不相容時再選 `'3.2.0'`、`'3.1.2'`、`'3.1.1'`、`'3.1.0'`。省略 `docs.openapi` 過不了型別檢查。`docs.info` 可省略，省略時用 `package.json` 的 `name` / `version` 填標題和版本。

**`fix`**：生成末尾再改一整份文件，例如補 `servers`、聯絡人、廠商擴充套件。單條介面的響應優先寫在路由的 `response()` 上，不要在 `fix` 裡逐條手改。

`docs` 裡還可以寫 `tags`、`servers` 等 OpenAPI 頂層欄位。`tags` 的說明見 [Tags 分組](/zh-TW/openapi/tags)。

::: warning
`generateOpenapi` 的 `app` 必須與線上是**同一份配置**（同一例項最省事）。不要為了生成文件再 `new WebApp({ mount: [...] })` 一份精簡應用。
:::

## response() 上和文件有關的欄位

每個出口掛一次 `response()`。常用欄位：

**`statusCode`**：這個出口的狀態碼，如 200 / 201 / 204 / 404。

```typescript
response({ statusCode: 404, description: '不存在' });
```

**`content`**：JSON 成功體。會收窄 `ctx.send`，並寫進 OpenAPI。

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
});
```

**`contentType`**：CSV、HTML、二進位制等非預設 JSON。

```typescript
response({
  statusCode: 200,
  contentType: 'text/csv', // [!code highlight]
  content: rule.string(),
  description: '匯出 CSV',
});
```

**`headers` / `example`**：只進文件，不影響執行時。要給對接方固定示例、或標出 `X-Request-Id` 時寫在同一個 `response()` 裡：

```typescript
import { rule } from '@aomex/common';
import { response } from '@aomex/web';

response({
  statusCode: 200,
  description: '建立成功，Location 指向詳情',
  content: { id: rule.int(), name: rule.string() },
  headers: { // [!code highlight]
    Location: rule.string(),
    'X-Request-Id': rule.string(),
  },
  example: { id: 42, name: 'Ada' }, // [!code highlight]
});
```

錯誤狀態碼要進文件，必須顯式 `response({ statusCode: 4xx/5xx })`。只掛全域性 [錯誤格式](/zh-TW/web/errors)、路由上不宣告 404，生成結果裡不會憑空出現這一條。

## 驗證器套不上的響應

二進位制流這類響應，可以在該路由掛帶 `openapi.onMethod` 的中介軟體，**只改生成結果**。它一般不會收窄 `ctx.send`，執行時型別要你自己盯。

```typescript
import { middleware } from '@aomex/common';

export const openapiBinaryFile = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:13]
    onMethod(methodItem) {
      methodItem.responses ||= {};
      methodItem.responses['200'] = {
        description: '檔案流',
        content: {
          'application/octet-stream': {
            schema: { type: 'string', format: 'binary' },
          },
        },
      };
    },
  },
});
```

能掛 `response()` 的出口，優先用 `response()`，不要事事走這個鉤子。

## 執行時動態吐出規範

有的環境希望提供 `GET /openapi.json`。可以在路由裡呼叫同一套 `generateOpenapi`。提供 JSON 的那條路由通常設 `docs.showInOpenapi: false`，避免文件描述自己。

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { showInOpenapi: false },
  action: async (ctx) => {
    const document = await generateOpenapi({ // [!code focus:8]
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

`pnpm start` 後開啟 [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json)，應看到 JSON。每次請求都會掃路由；訪問頻繁時加快取，或改用下面的 Console 落盤 + 靜態檔案。生產文件站多數用落盤。

## Console 落盤成檔案

不想改 HTTP 程序、只要把契約寫成檔案時，在 `ConsoleApp` 的 `mount` 裡掛 `openapi({ routers, app, … })`，再執行 `pnpm aomex openapi`。生成結果和 HTTP 上現生成的是同一份契約，只是改成批處理寫盤。CLI 入口見 [Console 應用入口](/zh-TW/console/)。

開啟 `src/cli.ts`，在 `mount` 里加上 `openapi(...)`。注意從 Web 入口 `import { app }`，並且 Web 入口已經用 `import.meta.main` 包住了 `listen`。

```typescript
// src/cli.ts
import { openapi } from '@aomex/openapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { app } from '@/web';
import { logger } from '@/services/logger.service';

const cli = new ConsoleApp({
  logger,
  language: 'zh-CN',
  mount: [
    openapi({ // [!code focus:16]
      routers: './src/routers',
      app,
      saveToFile: 'openapi.json',
      docs: {
        openapi: '3.2.1',
        info: {
          title: 'My API',
          version: '1.0.0',
        },
      },
      fix: (doc) => {
        doc.servers = [{ url: 'https://api.example.com' }];
        return;
      },
    }),
    commanders('./src/commanders'),
  ],
});

const code = await cli.run();
await cli.exit(code);
```

在專案根目錄：

```bash
pnpm aomex openapi
```

或：

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs openapi
```

成功後，當前工作目錄（或你配置的路徑）會出現契約檔案。終端裡會打出生成和校驗過程。開啟 `openapi.json`，確認有你的路徑。

`routers` / `app` / `docs` / `fix` 與 `generateOpenapi` 相同。多出來的選項：

**`saveToFile`**：寫到哪個檔案。預設 `openapi.json`。路徑以 `.yaml` / `.yml` 結尾時存成 YAML。CI 產物目錄要對齊，否則流水線找不到檔案，下游 SDK 仍用舊契約。

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'artifacts/openapi.json', // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
  },
});
```

**`commandName`**：指令名，預設 `openapi`。和現有指令撞名時再改。

```typescript
openapi({
  commandName: 'docs:openapi', // [!code highlight]
  routers: './src/routers',
  app,
  docs: { openapi: '3.2.1' },
});
```

改完後執行 `pnpm aomex docs:openapi`。

**`fileMode`**：落盤檔案的系統許可權。一般不用改；部署環境對檔案許可權有要求時再設。

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'openapi.json',
  fileMode: 0o644, // [!code highlight]
  docs: { openapi: '3.2.1' },
});
```

Console 落盤、指令碼生成都會 `import` 你的 Web 模組。用 `import.meta.main` 包住 `app.listen()`，避免 CLI 一跑就起 HTTP。改路由或改 `app` 的 mount / envelope 後，記得再跑 `pnpm aomex openapi`。倉庫裡的契約檔案不會自己更新。

## 生成完之後怎麼看

| 你現在要做的事 | 做法 |
| --- | --- |
| CI 每次構建歸檔契約 | `openapi()` + `pnpm aomex openapi` |
| 改完路由後本地更新檔案 | 同上，手動跑一遍 |
| 執行時按請求吐最新 JSON | Web 路由裡調 `generateOpenapi({ routers, app, docs })` |
| 開發期點開試調 | 先看 [怎麼選文件 UI](/zh-TW/openapi/choose-ui)，再掛 [Swagger](/zh-TW/openapi/swagger-ui) / [Redoc](/zh-TW/openapi/redoc-ui) / [Scalar](/zh-TW/openapi/scalar-ui) |

落盤和執行時動態吐 `/openapi.json` 不是一回事。高頻線上掃描費 CPU。

能掛在路由上的 `response()` 儘量用它維護。忘記 `docs.summary` / tags 時生成仍能用，對接方翻文件會比較吃力。

全站開了 [響應體套殼](/zh-TW/web/envelope) 時，把同一份 `app` 傳進去，生成結果會帶上套殼後的形狀；`skipEnvelope` 的狀態碼按原樣保留。

分組和長說明分別見 [Tags 分組](/zh-TW/openapi/tags) · [Markdown 文案](/zh-TW/openapi/markdown)。
