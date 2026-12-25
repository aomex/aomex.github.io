---
outline: deep
---

# 查詢字串

網址 `?` 後面的那一段，例如 `/users?page=1&keyword=ada` 裡的 `page` 和 `keyword`，就是查詢字串。列表篩選、分頁、排序，通常都放在這裡。

在路由的 mount 裡掛 `query()`，用 [驗證器](/zh-TW/validators/) 寫清每個引數的型別和範圍。通過之後，業務裡直接用 `ctx.query`；不通過則自動返回 **422**，不會進入 action。

本頁的 `query()` 是**查詢字串中介軟體**，不是 HTTP 動詞。複雜條件要放進請求體、又要保持只讀可重試時，用 [路由上的 `router.query`](/zh-TW/web/router#http-方法)（HTTP QUERY）。服務還沒起來時，先看 [Web 應用入口](/zh-TW/web/) 和 [介面路由](/zh-TW/web/router)。`query()` 從 `@aomex/web` 匯入，`rule` 從 `@aomex/common` 匯入，不必另裝包。`min`、`default`、`optional` 的完整說明在 [驗證器鏈式方法](/zh-TW/validators/chain)。

## 給 /users 掛上分頁

把下面整段貼進 `src/routers/user.router.ts`。沒有這個檔案就新建：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(5).max(50).default(10),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, size, keyword } = ctx.query;
    ctx.send({ page, size, keyword, items: [] });
  },
});
```

`page`、`size` 必須是整數；`page` 至少為 1。客戶端不傳時，分別落到 `1` 和 `10`。`keyword` 可以不傳，不傳時它是 `undefined`。掛了 query() 之後，action 裡用 `ctx.query`，不要再用 `ctx.request.query` 當已經校驗過的資料。

啟動服務（腳手架用 `pnpm start`），然後：

```bash
curl 'http://localhost:3000/users?page=2&size=20&keyword=ada'
curl 'http://localhost:3000/users'
curl 'http://localhost:3000/users?page=0'
```

第一條應看到 `"page": 2`、`"size": 20`（數字，不是字串）。第二條不帶引數時，`page` 為 `1`、`size` 為 `10`。第三條 `page=0` 不滿足 `min(1)`，HTTP 狀態是 **422**，不會進入 action。

掛了 query() 後，`ctx.query` 只含你宣告過的鍵。`default()` 之後，預設引數在型別上是必有的數字或字串。`optional()` 的欄位型別帶 `undefined`。沒掛 query() 時，只有 `ctx.request.query` 這種較寬的型別，不要直接當可信輸入。

::: warning
不要在 action 裡手寫 `Number(ctx.request.query.page)`。那樣既沒有 422，型別也不會收窄，OpenAPI 裡也看不到這些引數。
:::

查詢字串幾乎總是以文本形式進來。`rule.int()` 預設會把 `'2'` 收成數字 `2`。若你給 query 打開了 `strict()`，`'2'` 往往會校驗失敗。一般**不要**對查詢字串開 strict，見 [通用鏈式](/zh-TW/validators/chain)。

## 多個列表共用一份分頁規則

多個列表介面都要 `page` / `size` / `q` 時，把欄位收到 `src/schemas/*.schema.ts`，路由裡寫 `query(listQuerySchema)`。改分頁上限或預設值只動一處，OpenAPI 也會跟同一套描述走。schema 是什麼，見 [schema](/zh-TW/validators/schema)。

新建 `src/schemas/list-query.schema.ts`：

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  size: rule.int().max(100).default(20),
  q: rule.string().trim().optional(),
});
```

再在路由裡引用：

```typescript
// src/routers/user.router.ts
import { query, Router } from '@aomex/web';
import { listQuerySchema } from '@/schemas/list-query.schema';

export const router = new Router();

router.get('/users', { // [!code focus:7]
  mount: [query(listQuerySchema)],
  action: async (ctx) => {
    const { page, size, q } = ctx.query;
    ctx.send({ page, size, q, items: [] });
  },
});
```

啟動後：

```bash
curl 'http://localhost:3000/users?page=3&q=ada'
curl 'http://localhost:3000/users?page=0'
```

第一條應看到 `page` 為 `3`、`q` 為去掉首尾空格後的 `ada`。第二條 `page=0` 不滿足 schema 裡的 `min(1)`，應是 **422**。

排序欄位只允許幾個固定值時，用列舉，並給預設值：

```typescript
query({
  sort: rule.enum(['name', 'createdAt'] as const).default('createdAt'),
}),
```

訪問 `/users?sort=email` 會 422；不傳 `sort` 時，`ctx.query.sort` 是 `'createdAt'`。

若要在 OpenAPI 裡給引數加說明，寫在 rule 上：

```typescript
query({
  page: rule.int().min(1).default(1).docs({ description: '頁碼，從 1 起' }),
}),
```

## 和路徑引數、請求體怎麼分工

三種入參來源不要混用：**query** 做篩選和分頁（適合只讀的 GET），**params** 標識路徑裡的那一個資源，**body** 承載建立或更新時提交的內容。放錯位置，快取、日誌和 OpenAPI 都會和真實含義對不上。

| 來源 | 典型用途 | 專頁 |
| --- | --- | --- |
| query | 過濾、分頁、排序 | 本頁 |
| params | 路徑裡的資源 ID，如 `/users/:id` | [路徑引數](/zh-TW/web/params) |
| body | POST / PUT / PATCH 提交的 JSON 或表單 | [請求實體](/zh-TW/web/body) |

很長的 JSON 過濾條件若硬塞進 query，網址會非常長，快取也不好做。這類可以改成 POST + `body()`，但對外就不要再承諾「可以當 GET 快取」。建立資源卻用 query 傳一大段 JSON，也不符合常見約定。

列表頁的前端常常會多帶一些跟蹤引數。query 不要無故要求一堆必填項，否則對接方很容易收到 422。`default()` 會讓型別上有預設值，但訪問日誌裡的原始網址不一定帶 `?page=1`。

校驗失敗時的提示語言，跟 [WebApp.language](/zh-TW/web/#language) 走。若要把錯誤收成統一 JSON，見 [錯誤格式](/zh-TW/web/errors)。路徑裡的 id 怎麼校驗，見 [路徑引數](/zh-TW/web/params)。
