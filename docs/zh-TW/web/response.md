---
outline: deep
---

# 約束響應

介面處理完之後，要把結果寫回給客戶端。成功用 `ctx.send`，業務拒絕用 `ctx.throw`，跳轉用 `ctx.redirect`，下載檔案用 `ctx.download`。

若還要在 TypeScript 和 OpenAPI 裡寫清「這條介面可能返回哪些狀態碼、成功時 body 長什麼樣」，再在路由 mount 裡掛 `response()`。它**不會**在執行時再檢查一遍你 send 出去的內容，但會收窄上述方法的型別，並寫進介面文件。聲明瞭只能 200，action 裡卻 `send(201, ...)`，編譯器會報錯——這是有意的。

服務還沒起來、或還沒有路由時，先看 [Web 應用入口](/zh-TW/web/) 和 [介面路由](/zh-TW/web/router)。`response()` 從 `@aomex/web` 匯入；成功體的欄位規則用 `@aomex/common` 的 `rule`。入參校驗見 [查詢字串](/zh-TW/web/query)、[路徑引數](/zh-TW/web/params)、[請求實體](/zh-TW/web/body)。錯誤 JSON 要不要統一成 `{ code, message }`，見 [錯誤格式](/zh-TW/web/errors)。全站再包一層外殼見 [響應體套殼](/zh-TW/web/envelope)。

不掛 `response()` 也可以 `ctx.send`。上線前建議把成功狀態和常見的 404 / 422 補上，否則 OpenAPI 和型別裡的響應是空的。

## 先把結果寫回去

省略狀態碼時，`ctx.send` 預設 **200**。201、204 等要顯式寫在第一個引數。

業務拒絕走 `ctx.throw`，狀態碼只能是 **4xx / 5xx**。不要用 `throw new Error(...)` 代替：那樣更容易被當成未處理的伺服器錯誤。`if (!user)` 之後還要用 `user` 時，寫 `return ctx.throw(...)`，後面的型別才能當成「使用者一定存在」。

跳轉用 `ctx.redirect`。永久跳轉用 **301**，臨時跳轉常用 **302**（只傳目標地址、不寫狀態碼時，預設 302）。

先把下面幾條都登記到 `src/routers/demo.router.ts`，用來對照不同狀態碼怎麼發。為了先跑通，demo 裡用了記憶體資料。

```typescript
// src/routers/demo.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/ping', {
  action: async (ctx) => {
    ctx.send('plain text');
  },
});

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.delete('/sessions/current', {
  action: async (ctx) => {
    ctx.send(204);
  },
});

router.get('/users/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const id = ctx.params.id;
    if (id !== 1) {
      return ctx.throw(404);
    }
    ctx.send({ id, name: 'Ada' });
  },
});

router.get('/old-profile', {
  action: async (ctx) => {
    ctx.redirect(301, '/profile');
  },
});
```

啟動後：

```bash
curl -i http://localhost:3000/ping
curl -i -X POST http://localhost:3000/users
curl -i -X DELETE http://localhost:3000/sessions/current
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/2
curl -i http://localhost:3000/old-profile
```

對照：`/ping` 是 200 純文本；POST `/users` 是 **201**；DELETE 是 **204** 且沒有 JSON；`/users/1` 是 200；`/users/2` 是 **404**；`/old-profile` 是 **301**，並帶 `Location`。

| 你要的結果 | 怎麼寫 |
| --- | --- |
| 200 + body | `ctx.send(body)` 或 `ctx.send(200, body)` |
| 其它 2xx | `ctx.send(狀態碼, body)` |
| 204 等沒有 body | `ctx.send(狀態碼)` |
| 3xx 跳轉 | `ctx.redirect(狀態碼, 地址)`；省略狀態碼時預設 302 |
| 4xx / 5xx | `ctx.throw(狀態碼, …)` |

缺資源用 `throw(404)`，成功用 `send`。不要寫成 `send(404, ...)` 來表示失敗——掛了 `response()` 之後，404 應對應 `throw`。

`ctx.throw` 還可以帶文案或業務碼，細節見 [錯誤格式](/zh-TW/web/errors)。例如 `ctx.throw(403, { code: 'FORBIDDEN' })`。

## 把磁碟檔案交給客戶端

`ctx.download(檔案路徑)` 把磁碟上的檔案流式寫給客戶端。預設按附件下載（`Content-Disposition: attachment`）。第二個引數傳 `'inline'` 時，瀏覽器會嘗試直接開啟，而不是彈出下載。

返回的 Promise 要等傳輸結束（發完或連線關掉）才會完成，適合「下完再刪臨時檔案」。

把下面這條追加到 `src/routers/demo.router.ts`：

```typescript
router.get('/reports/today', {
  action: async (ctx) => {
    await ctx.download('./data/today.csv');
  },
});
```

先在專案裡放好 `./data/today.csv`，否則客戶端會看到錯誤響應。

```bash
curl -i http://localhost:3000/reports/today
```

應看到附件下載頭。檔案不存在時不會得到那份 CSV。持續推送事件流見 [服務端推送 SSE](/zh-TW/web/sse)，不要用 download 去推 SSE。

## 給 /me 宣告 200 和 404

下面這條 `/me`：找到使用者就 200 返回 `{ id, name }`，否則 404。把兩份 `response()` 都掛上。

```typescript
// src/routers/me.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

let loggedIn = true;

router.get('/me', { // [!code focus:18]
  mount: [
    response({
      statusCode: 200,
      content: {
        id: rule.int(),
        name: rule.string(),
      },
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (!loggedIn) {
      return ctx.throw(404, 'not found');
    }
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

啟動後訪問 `/me`，應 200 並看到 `{ "id": 1, "name": "Ada" }`。把檔案裡的 `loggedIn` 改成 `false` 再請求，應 **404**。

掛了 200 的 `content` 之後，`ctx.send({ id, name })` 必須和宣告一致：少欄位、多欄位、型別不對，編輯器會報錯。聲明瞭 `response({ statusCode: 404 })` 之後，`ctx.throw(404, …)` 才是這條路由型別上允許的失敗出口。

可以在同一條路由上多次掛 `response()`，分別寫成功和失敗。同一種狀態碼不要掛兩次。

**201** 以及其它不是 200 的成功狀態，必須在 `send` 裡寫出狀態碼。**204** 用 `ctx.send(204)`，不要再塞 `{}`。**3xx** 用 `ctx.redirect`。

## response() 上還能寫哪些說明

`statusCode` 必填。其餘都可選，按需要加：

| 選項 | 做什麼 | 什麼時候寫 |
| --- | --- | --- |
| `content` | 成功時 body 的形狀 | 要收窄 `ctx.send`、並寫進 OpenAPI |
| `contentType` | 文件裡的媒體型別，如 `'application/json'`、`'pdf'`、`'sse'` | 不是預設推斷出的 JSON / 文本時；SSE 必須寫 |
| `description` | 這一狀態在文件裡的說明文字 | 給對接的人看 |
| `example` | 文件裡的示例值 | 希望 Swagger 裡直接看到樣例 |
| `headers` | 響應頭的形狀（每個頭一份 rule） | 要在文件裡宣告自定義響應頭 |
| `skipEnvelope` | 全站套殼時，**僅這一狀態碼**原樣寫出 | 下載 CSV、PDF 等，見下文 |

`contentType` 不寫時：物件或陣列按 JSON，普通字串按文本。完整可寫的簡寫包括 `'json'`、`'csv'`、`'pdf'` 等，以型別提示為準。

帶說明和示例的寫法：

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
  description: '當前登入使用者',
  example: { id: 1, name: 'Ada' },
  headers: {
    'X-Request-Id': rule.string(),
  },
}),
```

這些欄位主要進入 OpenAPI，不改變你在 action 裡怎麼 `send`。真正要寫出 `X-Request-Id` 這個頭，仍需在中介軟體或 action 裡設定響應頭。

## 建立資源時宣告 201

新建成功常用 **201**，body 裡帶新資源的 id。mount 裡宣告 `statusCode: 201`，action 裡必須 `ctx.send(201, body)`。

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, response, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:15]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1 }),
    }),
    response({
      statusCode: 201,
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send(201, { id: 1, name: ctx.body.name });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada"}'

curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":""}'
```

第一條成功是 201。第二條 `name` 為空，**422**。若聲明瞭 201，卻寫成 `ctx.send({ id, name })`（預設 200），型別檢查會失敗。

## 刪除成功用 204

刪除成功且不必返回 JSON 時用 **204**。宣告 `response({ statusCode: 204 })` 之後，正確寫法是 `ctx.send(204)`。

新建或改 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, response, Router } from '@aomex/web';

export const router = new Router();

router.delete('/users/:id', {
  mount: [
    params({ id: rule.int().min(1) }),
    response({ statusCode: 204 }), // [!code highlight]
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (ctx.params.id !== 1) {
      return ctx.throw(404);
    }
    ctx.send(204);
  },
});
```

```bash
curl -i -X DELETE http://localhost:3000/users/1
curl -i -X DELETE http://localhost:3000/users/99
```

第一條 **204** 且沒有 JSON。第二條 **404**。不要在 204 裡再 `send` 一個 `{}`。

## 短鏈和舊地址用 3xx

短鏈、登入後跳轉、舊地址遷到新地址時用 3xx。業務裡寫 `ctx.redirect`，不要自己拼 `Location` 頭。mount 裡掛上對應的 `response({ statusCode: 302 })`（或其它 3xx），型別裡才會把 redirect 算進允許的出口。

可寫的狀態碼是 **300 / 301 / 302 / 303 / 307 / 308**。

新建 `src/routers/go.router.ts`：

```typescript
// src/routers/go.router.ts
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/go', {
  mount: [
    response({ statusCode: 302 }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.redirect(302, 'https://example.com');
  },
});
```

```bash
curl -i http://localhost:3000/go
```

應看到 302 和指向 `https://example.com` 的 `Location`。

## 列表返回 `{ total, items }`

列表常常返回 `{ total, items }`，而不是光禿禿的陣列。用 `response()` 宣告這個形狀，並和 [query()](/zh-TW/web/query) 的分頁入參對齊，前端和 OpenAPI 看到的是同一份結構。

把 `src/routers/user.router.ts` 的列表改成：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:25]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(1).max(50).default(20),
    }),
    response({
      statusCode: 200,
      content: {
        total: rule.int(),
        items: rule.array({
          id: rule.int(),
          name: rule.string(),
        }),
      },
    }),
  ],
  action: async (ctx) => {
    const { page, size } = ctx.query;
    ctx.send({
      total: 1,
      items: [{ id: page, name: `page-${size}` }],
    });
  },
});
```

```bash
curl 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=0'
```

第一條應 200，body 含 `total` 和 `items`。第二條 `page=0` 應 **422**。

錯誤狀態要出現在 OpenAPI 裡，必須在這裡顯式宣告。只寫狀態碼、不寫 `content` 時：

```typescript
response({ statusCode: 422 }),
```

若全域性掛了 [formatError](/zh-TW/web/errors)，**4xx / 5xx** 且沒寫 `content` 的宣告，會借用 formatError 的錯誤形狀。成功狀態碼不會去借錯誤信封。formatError 自己不會往文件裡新增錯誤狀態——路由不寫 `response({ statusCode: 422 })`，生成的文件裡就不會憑空出現 422。

## 推送介面宣告事件表

推送介面把 `contentType` 寫成 `'sse'` 或 `'text/event-stream'`。`content` 寫成「事件名 → 這條事件 data 的規則」，會收窄 `ctx.sse().send`。只能搭配 `statusCode: 200`。完整 demo 見 [服務端推送 SSE](/zh-TW/web/sse)。

```typescript
response({
  statusCode: 200,
  contentType: 'sse', // [!code highlight]
  content: {
    ready: { ok: rule.boolean() },
    tick: rule.object({ n: rule.number() }),
  },
}),
```

## 全站套殼時，某一狀態仍要原樣返回

全站配了 [envelope](/zh-TW/web/envelope) 時，某個狀態仍要**不套外殼**（例如直接返回 PDF），在對應的 `response()` 上加 `skipEnvelope: true`。隻影響這一條聲明裡的 `statusCode`；同一路由的其它狀態仍套殼。執行時和 OpenAPI 會一起按這個登記。

新建 `src/routers/report.router.ts`：

```typescript
// src/routers/report.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/report.pdf', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'application/pdf',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    await ctx.download('./data/report.pdf', 'inline');
  },
});
```

先在專案裡放好 `./data/report.pdf`。

文件頁、直接返回 OpenAPI JSON 這類基礎設施響應，也可以在 action 裡寫 `ctx.response.skipEnvelope = true`，本次響應全部不套殼。業務路由優先用上面的 `skipEnvelope` 選項，這樣文件能登記到對應狀態。

聲明瞭 200，action 裡卻 `send(201)`，型別會報錯：要麼改 send 的狀態碼，要麼改 `response()` 的宣告。`response()` 不在執行時核對 body，所以 action 裡仍要自己保證查出的資料和宣告一致。

失敗時客戶端拿到的 JSON 形狀，見 [錯誤格式](/zh-TW/web/errors)。
