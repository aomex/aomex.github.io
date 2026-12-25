---
outline: deep
---

# 錯誤格式

接口裡用 `ctx.throw` 拒絕請求時，如果什麼都不配，客戶端拿到的是一段**純文本**（例如 `Not Found`）。很多前端希望失敗時也是 JSON，例如 `{ "code": "NOT_FOUND", "message": "..." }`。

`formatError` 就是做這件事的中介軟體：掛在 mount 上，用 `handler` 決定最終 JSON，用 `content` 鎖定欄位形狀，並供 OpenAPI 借用。改錯誤形狀走這裡。不要在 `app.on('error')` 裡改響應體——那時往往已經晚了。

服務還沒起來、或路由裡還不會 `ctx.throw` 時，先看 [Web 應用入口](/zh-TW/web/)、[介面路由](/zh-TW/web/router)、[約束響應](/zh-TW/web/response)。`formatError` 從 `@aomex/web` 匯入；`rule` 從 `@aomex/common` 匯入。校驗失敗的提示語言跟 [WebApp.language](/zh-TW/web/#language) 走。若成功和失敗還要再包進同一層 `{ success, data }`、外層 HTTP 固定 200，見 [響應體套殼](/zh-TW/web/envelope)。套殼之前，通常先用本頁把錯誤收成 JSON。

腳手架專案裡往往已有 `src/middleware/format-error.md.ts`。你可以對照本頁改那一份，或按下面從零掛到 `src/web.ts`。

## 先看不配時的樣子

任意一條會失敗的路由，例如：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(404, 'user not found');
  },
});
```

啟動後：

```bash
curl -i http://localhost:3000/users/0
```

在**還沒掛** formatError 時，狀態是 404，body 是純文本。掛上之後，同樣的請求會變成 JSON。

## 全站改成 `{ code, message }`

開啟 `src/web.ts`，把 `formatError` 放在 `routers(...)` **前面**。這樣任意路由裡 throw，都會先經過這一層。

```typescript
// src/web.ts
import { rule } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web'; // [!code --]
import { formatError, routers, WebApp } from '@aomex/web'; // [!code ++]
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({ // [!code ++]
      content: { // [!code ++]
        code: rule.string(), // [!code ++]
        message: rule.string(), // [!code ++]
      }, // [!code ++]
      handler(err) { // [!code ++]
        return { // [!code ++]
          code: err.code ?? 'ERROR', // [!code ++]
          message: err.message, // [!code ++]
        }; // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

再請求一次 `/users/0`：

```bash
curl -i http://localhost:3000/users/0
```

狀態仍是 404，body 類似 `{ "code": "ERROR", "message": "user not found" }`。`ctx.throw(404, 'user not found')` 沒有傳業務碼時，`err.code` 是空的，所以落到你寫的 `'ERROR'`。

`handler` 收到的 `err` 裡，常用這些欄位：

| 欄位 | 含義 |
| --- | --- |
| `err.statusCode` | HTTP 狀態碼，如 404、422 |
| `err.code` | 業務碼。`ctx.throw(403, { code: 'FORBIDDEN' })` 時能讀到 |
| `err.message` | 已經按規則處理過的文案：允許公開時用你傳入的說明，否則用該狀態碼的標準短句 |
| `err.expose` | 是否允許把細節給客戶端。4xx 預設允許，5xx 預設不允許 |

`handler` 的返回值必須和 `content` 一致。多寫欄位、少寫欄位，TypeScript 會報錯。

::: warning
不要把堆疊、SQL、內部路徑寫進 `handler` 的返回值。需要記日誌時用 [logger](/zh-TW/core/logger)，不要把內部細節回給客戶端。
:::

## handler 以外還能配什麼

都寫在 `formatError({ ... })` 裡。

| 選項 | 必填 | 做什麼 |
| --- | --- | --- |
| `handler` | 是 | 根據錯誤生成響應 body |
| `content` | 否 | body 的欄位形狀。寫了之後，handler 返回值必須對得上；OpenAPI 也可借用這份形狀 |
| `statusCodes` | 否 | 只處理列出的 4xx / 5xx。不寫則處理全部錯誤狀態 |
| `contentType` | 否 | 文件裡的媒體型別。不寫時，有物件型 `content` 則按 JSON |
| `description` | 否 | 寫進文件的說明 |
| `example` | 否 | 文件裡的示例 |
| `headers` | 否 | 文件裡宣告的響應頭形狀 |

`handler` 必填，所以上面的最小例子已經包含它。`content` 強烈建議寫上，否則型別和文件都鎖不住形狀。

只處理校驗失敗（422）、其它錯誤交給外層時，用 `statusCodes`：

```typescript
formatError({
  statusCodes: [422], // [!code highlight]
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  handler(err) {
    return {
      code: err.code ?? 'VALIDATION',
      message: err.message,
    };
  },
}),
```

不在列表裡的狀態（例如業務裡 `ctx.throw(403)`）會繼續交給更外層的 formatError。若外層也沒有，客戶端仍可能看到預設純文本。可以這樣對照：先讓某條路由在校驗失敗時 422、在業務裡 `ctx.throw(403)`，再分別請求。422 應走這份 JSON；403 若沒有外層 formatError，仍是純文本。

給文件補說明和示例：

```typescript
formatError({
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  description: '統一錯誤體',
  example: { code: 'ERROR', message: 'user not found' },
  contentType: 'json',
  handler(err) {
    return {
      code: err.code ?? 'ERROR',
      message: err.message,
    };
  },
}),
```

錯誤狀態要出現在 OpenAPI 裡，還須在路由上寫 [response()](/zh-TW/web/response)，例如 `response({ statusCode: 422 })`。只掛 formatError、路由不宣告 422，生成的文件不會憑空出現這條錯誤響應。成功狀態（2xx）和 204 不會去借用錯誤形狀。鑑權中介軟體宣告的 401 / 403，在沒手寫 content 時也可以借用這裡的形狀，見 [身份認證](/zh-TW/web/auth/)。

## 只改 /admin 的欄位名

全域性 formatError 管整站預設形狀。若 `/admin` 要改成 `error` / `detail`，在對應 Router 的 mount 裡再掛一層。更靠近路由的那一層會先接到 throw，因此 `/admin` 下走內層形狀，其它路徑仍用外層。

```typescript
// src/routers/admin.router.ts
import { rule } from '@aomex/common';
import { formatError, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [
    formatError({ // [!code focus:12]
      content: {
        error: rule.string(),
        detail: rule.string().optional(),
      },
      handler(err) {
        return {
          error: err.code ?? 'ADMIN_ERROR',
          detail: err.message,
        };
      },
    }),
  ],
});

router.get('/ping', {
  action: async (ctx) => {
    ctx.throw(403, { code: 'FORBIDDEN' });
  },
});
```

訪問 `/admin/ping`，應看到 `{ "error": "FORBIDDEN", "detail": "..." }`。訪問其它路徑上的 throw，仍是全域性的 `{ code, message }`。

把內層 formatError 掛到全域性 `routers` **後面**是無效的：請求進不了那一層。組內專用形狀要掛在該 Router 上。

## 路由裡怎麼 throw

`ctx.throw` 會結束當前請求，並進入錯誤處理。常用寫法：

```typescript
ctx.throw(404);
ctx.throw(400, 'name required');
ctx.throw(403, { code: 'FORBIDDEN' });
```

第三種把業務碼放進物件。formatError 的 handler 從 `err.code` 讀取。

預設情況下，5xx 不會把你寫的說明原文給客戶端（避免漏出內部資訊）。若這條 5xx 的說明可以公開：

```typescript
ctx.throw(500, 'payment gateway timeout', { expose: true });
```

`expose: true` 時，響應裡會出現你寫的 message。不要把 SQL、磁碟路徑寫進去。

若還要順便帶上響應頭，可以放在第三個引數的 `headers` 裡。需要讓客戶端稍後再試時，帶上 `Retry-After`：

```typescript
ctx.throw(429, 'too many requests', {
  headers: { 'Retry-After': '30' },
});
```

只有 `Set-Cookie` 允許寫成字串陣列，其它頭用字串或數字。

`if (!user) { return ctx.throw(404); }` 這種寫法，能讓後面的程式碼把 `user` 當成一定存在。

formatError 掛在 `routers` 後面時，路由裡的 throw 走不到它，客戶端仍是純文本。`handler` 返回的欄位和 `content` 不一致時，型別檢查失敗。業務失敗卻 `ctx.send(404, ...)`：掛了 response() 之後型別對不上，也和「失敗走 throw」的約定不一致。

沒接住的異常會打到入口傳入的 logger。一般不必為了記日誌去聽 `app.on('error')`。**不要在那裡改響應體。** 見 [應用入口 · app.on('error')](/zh-TW/web/#apponerror)。

成功和失敗還要共用同一層外殼、外層 HTTP 固定 200 時，接著看 [響應體套殼](/zh-TW/web/envelope)。
