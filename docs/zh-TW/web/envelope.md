---
outline: deep
---

# 響應體套殼

有的團隊希望：**成功和失敗都走同一種 JSON 外殼**（例如 `{ success, data, statusCode }`），並且外層 HTTP 狀態碼固定為 **200**。真正的業務狀態碼寫在 body 裡。前端只解析這一種結構，不必按每個介面各自的 HTTP 碼分支。

`WebApp` 的 `envelope` 選項做的就是這件事：在響應交給客戶端之前，把原來的 body 和狀態碼按你宣告的結構包一層。路由裡仍照常 `ctx.send(201, …)` / `ctx.throw(400, …)`，不必在每個 action 裡手寫外殼。

不配 `envelope` 時，HTTP 狀態碼就是你 `send` / `throw` 寫下的那個，body 也不套外殼。服務還沒起來、路由裡還不會 `send` / `throw` 時，先看 [Web 應用入口](/zh-TW/web/) 和 [約束響應](/zh-TW/web/response)。建議先按 [錯誤格式](/zh-TW/web/errors) 掛上 `formatError`，失敗時 `data` 裡才是 JSON，而不是一段純文本。`envelope` 從 `@aomex/web` 匯入，和 `WebApp` 寫在同一個 `src/web.ts` 裡。生成 OpenAPI 時，要把**配了 envelope 的同一份** `app` 傳進去，見 [生成OpenAPI](/zh-TW/openapi/)。

## 在入口開啟套殼

開啟 `src/web.ts`。`envelope.content` 描述外殼有哪些鍵。下面這種最常見：`success` 表示成敗，`statusCode` 是原來的 HTTP 碼，`data` 是原來的 body。

同時把 `formatError` 掛在 `routers` 前面。

```typescript
// src/web.ts
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:7]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
  },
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

app.listen(3000);
```

再準備兩條會成功、會失敗的路由（可寫在 `src/routers/hello.router.ts`）：

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(400, 'invalid id');
  },
});
```

啟動後：

```bash
curl -i -X POST http://localhost:3000/users
curl -i http://localhost:3000/users/0
```

兩次響應的 **HTTP 狀態都是 200**。第一次 body 類似：

```json
{ "success": true, "statusCode": 201, "data": { "id": 1 } }
```

第二次類似：

```json
{
  "success": false,
  "statusCode": 400,
  "data": { "code": "ERROR", "message": "invalid id" }
}
```

客戶端必須看 body 裡的 `success` / `statusCode`，**不能只看 HTTP 狀態碼**。跳轉、沒有 body 的響應除外，見下文「哪些響應保持原樣」。

只開 envelope、不掛 formatError 時，失敗的 `data` 往往是純文本字串。客戶端若仍按「HTTP 非 200 即失敗」來寫，會把業務失敗當成成功。

## content 和 description

| 選項 | 必填 | 做什麼 |
| --- | --- | --- |
| `content` | 是 | 外殼 JSON 的結構 |
| `description` | 否 | 寫進 OpenAPI 裡、套殼後那個 200 響應的說明 |

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
  },
  description: '統一業務外殼',
},
```

`content` 可以巢狀普通物件。每一片葉子只能是下面的內建槽，或 `envelope.slot(...)`。不要直接寫 `rule.string()`——那種規則沒有「執行時從哪取值」。

## 三個內建槽位

| 槽位 | 執行時填什麼 |
| --- | --- |
| `envelope.success` | 原來的狀態碼是否小於 400。小於 400 為 `true` |
| `envelope.payload` | 套殼前的響應 body（JSON 物件、字串或空） |
| `envelope.statusCode` | 套殼前的 HTTP 狀態碼。寫出之後，外層仍改成 200 |

外殼上的鍵名由你定。想叫 `result` 而不是 `data`，就把 `envelope.payload` 掛到 `result` 上：

```typescript
envelope: {
  content: {
    ok: envelope.success,
    result: envelope.payload, // [!code highlight]
  },
},
```

## 外殼裡再帶上版本號或當前路徑

外殼裡還要帶版本號、當前路徑這類值時，用 `envelope.slot(規則, 取值函式)`。第一個引數給 OpenAPI 用；第二個引數在真正寫響應時呼叫。

取值函式的第一個引數是 `{ success, payload, statusCode }`（和上面三個內建槽相同）。第二個引數是當前請求的 ctx，可以讀路徑、請求頭等。

只要一個常量時，可以不用這兩個引數：

```typescript
import { rule } from '@aomex/common';
import { envelope } from '@aomex/web';

envelope: {
  content: {
    meta: {
      ok: envelope.success,
      code: envelope.statusCode,
      version: envelope.slot(rule.string(), () => { // [!code highlight]
        return '1.0';
      }),
    },
    result: envelope.payload,
  },
},
```

要從當前請求取值時，用第二個引數 `ctx`：

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
    path: envelope.slot(rule.string(), (_vars, ctx) => { // [!code highlight]
      return ctx.request.pathname;
    }),
  },
},
```

取值函式的返回值必須符合第一個引數那份規則。多返回欄位，型別會報錯。

訪問任意介面，body 裡應多出 `"path": "/users"` 這類欄位。

## 和 formatError、response() 怎麼配合

[formatError](/zh-TW/web/errors) 先把 `ctx.throw` 收成統一的錯誤 JSON，再作為 `envelope.payload` 裝進外殼。建議一起配。

[response()](/zh-TW/web/response) 仍按**原來的**狀態碼宣告成功 / 失敗的 body 形狀。套殼不改變 action 裡怎麼 send / throw，只改變最終寫出的外殼。業務程式碼繼續寫 `send(201)`、`throw(404)`，不要改成「永遠 send 200」。

某幾個狀態碼不要套殼時，在對應的 `response({ skipEnvelope: true })` 上登記，見下文「匯出介面不要套殼」。

若某段中介軟體已經把 JSON 編成了字串，並且 Content-Type 是 `application/json`，套殼時會先解析回物件再放進 `data`，避免 `data` 變成一整段帶轉義符的文本。

## 哪些響應保持原樣

下面這些響應**原樣寫出**，不包外殼，也不改成 HTTP 200：

| 情況 | 為什麼 |
| --- | --- |
| **3xx** 跳轉 | 要靠 `Location` 頭跳轉，不能改成 JSON 外殼 |
| **204 / 205 / 304** 等沒有 body 的狀態 | 本身就沒有 body |
| **SSE**（`text/event-stream`） | 事件是一條條推的，不能收成一個 JSON |
| 檔案流、Buffer | 下載或二進位制，不適合套 JSON |

普通的 JSON、字串、空 body（包括沒匹配到路由時的預設 404）都會套殼。

若同時掛了 [ETag](/zh-TW/web/middleware/etag)，套殼改寫 body 之後，原來的 ETag 會被去掉，避免校驗值和套殼後的內容對不上。需要條件快取的介面，確認這一點，或對該出口跳過套殼。

## 匯出介面不要套殼

全站開了 envelope，個別出口仍要原來的響應（下載、相容舊客戶端、HTML 文件頁）時，有兩種寫法。

**業務路由優先用 `response({ skipEnvelope: true })`。** 只跳過這一條聲明裡的那個狀態碼；其它狀態碼仍套殼。文件也會按這個登記。

```typescript
// src/routers/export.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/export.csv', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'text/csv',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send('id,name\n1,Ada\n');
  },
});
```

上面這條：成功時直接返回 CSV 文本；若校驗失敗走到 422，仍套全站外殼。

```bash
curl -i http://localhost:3000/export.csv
```

成功時應看到 CSV 正文，而不是 `{ success, data }` 外殼。

同一路由可以多次掛 `response()`，各自決定要不要 `skipEnvelope`。

文件頁、直接返回 OpenAPI JSON 時，可以在 action 裡寫 `ctx.response.skipEnvelope = true`：這一次響應不論最終狀態碼都不套殼。業務介面請優先用 `response({ skipEnvelope: true })`，這樣文件能對應到具體狀態。

```typescript
action: async (ctx) => {
  ctx.response.skipEnvelope = true;
  ctx.send({ openapi: '3.2.0' });
},
```

## 生成 OpenAPI 時傳入同一份 app

呼叫 `generateOpenapi` 或 Console 的 `openapi()` 時，傳入**已經配了 envelope 的同一份** `WebApp`（`app`）。生成結果裡，原來的 2xx 與 4xx / 5xx 會收成 HTTP **200** 下的外殼結構（成功、失敗常常分成兩支，`success` 分別為 `true` / `false`）。3xx、204 這類不套殼的狀態，以及 `skipEnvelope: true` 登記過的狀態，會按原樣保留。

若同一條介面既有「跳過套殼的 200」，又有需要套殼的成功 / 失敗，文件裡這個 200 的 JSON 會同時列出兩種形狀。`envelope.description` 會寫到收攏後的 200 說明上。

漏傳這份 `app` 時，文件仍可能寫成「201 + 原來的 body」，線上卻是「200 + 外殼」，對接會踩坑。詳見 [生成OpenAPI](/zh-TW/openapi/)。
