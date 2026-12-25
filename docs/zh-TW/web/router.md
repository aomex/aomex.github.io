---
outline: deep
---

# 介面路由

某個 URL、某種 HTTP 方法進來時，執行哪一段業務，由路由決定。你在 `src/routers` 裡按領域拆檔案，檔名用 `*.router.ts`，每個檔案匯出一個 `Router`，再用 `get` / `post` 登記介面。最後在 [Web 應用入口](/zh-TW/web/) 的 `mount` 裡寫 `routers('./src/routers')`，框架會掃這個目錄，把匯出的 Router 掛上。

服務還沒起來時，先按 [Web 應用入口](/zh-TW/web/) 把 `src/web.ts` 跑通。入口的 `mount` 裡要有 `routers('./src/routers')`，否則新建的路由檔案不會被載入。`@aomex/web` 已包含 `Router` 和 `routers`，不必另裝包。本頁 demo 用記憶體陣列，查庫請放到 [服務層](/zh-TW/core/service)。

## 寫出 /users 並訪問

開啟 `src/web.ts`，確認 `mount` 裡有這一行（沒有就補上）：

```typescript
mount: [routers('./src/routers')],
```

新建 `src/routers/user.router.ts`。必須 `export const router`，掃目錄時才會認出這是一份路由。

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

router.get('/users', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/count', {
  action: async (ctx) => {
    ctx.send({ count: users.length });
  },
});
```

`action` 就是「這條介面做什麼」。`ctx.send` 把 JSON 寫回客戶端，預設 HTTP **200**。

腳手架用 `pnpm start`；從零搭的專案可用 `node --import tsx/esm --watch src/web.ts`。然後：

```bash
curl http://localhost:3000/users
curl http://localhost:3000/users/count
```

應分別看到使用者陣列，以及 `{ "count": 2 }`。若是 404，先核對：檔名是否 `*.router.ts`、是否匯出 `router`、入口是否 `routers('./src/routers')`、程序是否已重啟。

測試或特性開關時，也可以不掃目錄，直接把 Router 例項交給 `routers`：

```typescript
import { router as userRouter } from '@/routers/user.router.js';
import { router as postRouter } from '@/routers/post.router.js';

mount: [routers([userRouter, postRouter])],
```

目錄裡若有不想載入的檔案，可以寫成帶 `ignore` 的物件：

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    ignore: ['**/*.test.ts'],
  }),
],
```

預設不會掃以 `.` 開頭的檔案。需要把這類檔案也掛上時，把 `dot` 設為 `true`：

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    dot: true,
  }),
],
```

檔案放在 `src/routers` 外面、或匯出名字不是 `router` 例項，掃目錄時會被跳過，訪問就是 404。

## 只給這一條介面掛校驗

**mount** 就是「進入 action 之前要先跑的中介軟體」。單條路由上的 mount 隻影響這一條介面。例如先把路徑裡的 id 收成數字，再查使用者。query / body / params / response 都掛在這裡。掛上之後，action 裡的 ctx 會多出對應欄位。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/users/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

訪問 `/users/1` 時，`ctx.params.id` 已經是 number。訪問 `/users/ab` 會在校驗階段得到 **422**，不會進入 action。路徑引數細節見 [路徑引數](/zh-TW/web/params)。

同一檔案裡另一條沒掛這段 mount 的路由，看不到這次掛上的欄位。

## 給整組路徑加 prefix

`Router({ prefix })` 給本檔案裡**所有**路徑加一段固定字首，避免每條 `router.get` 都手寫 `/users`。以後從 `/v1` 換成 `/v2`，只改構造引數這一處。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' }); // [!code highlight]

router.get('/', {
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

最終路徑 = prefix + 登記時寫的路徑（多餘斜槓會收成一段）。上面兩條實際是 `/users` 和 `/users/:id`。聯調 404 時，不要只看 `router.get('/:id')`，要先把 prefix 拼成完整路徑再訪問。

## 寫給文件看的分組

OpenAPI 按領域分組、或把某條介面標成廢棄時，分別在 **Router 構造** 和 **單條路由** 上寫 `docs`。Router 上的 `tags` / `deprecated` 會合並進該檔案裡每條介面。

```typescript
export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/legacy-list', {
  docs: { deprecated: true, summary: '請改用 /users' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

單條路由的 `docs.summary` 會覆蓋同組預設標題。若某條介面不想出現在文件裡，寫 `docs: { showInOpenapi: false }`。分組細節見 [Tags 分組](/zh-TW/openapi/tags)；怎麼生成整份文件見 [生成OpenAPI](/zh-TW/openapi/)。

## 整組介面共用登入和分頁

`Router({ mount: [...] })` 把中介軟體掛在**這個檔案的所有方法**上。整組都要登入、記審計、或統一掛分頁預設值時用這個，不必在每個 `router.get` 裡重複寫。

請求會先走路由級 mount，再走單條路由上的 mount，最後才進 action。

```typescript
// src/routers/admin.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  prefix: '/admin',
  mount: [ // [!code focus:7]
    auth.authenticate('bearer'),
    query({
      page: rule.int().min(1).default(1),
      pageSize: rule.int().min(1).max(100).default(20),
    }),
  ],
});

router.get('/users', {
  action: async (ctx) => {
    const { page, pageSize } = ctx.query;
    ctx.send({ page, pageSize, items: [] });
  },
});
```

上面的 `auth` 假定你已經按 [身份認證](/zh-TW/web/auth/) 配好 Bearer。若還沒做登入，先去掉 `auth.authenticate('bearer')` 這一行，只保留 `query(...)`，照樣能驗證分頁：開啟 `/admin/users?page=2`，響應裡 `page` 為 `2`。

本檔案裡每條路由的 action 都會帶上 `ctx.query.page` / `ctx.query.pageSize`（已是 number）。單條路由若要另一套分頁，再在方法級 mount 裡另掛一份 query。

::: warning
路由級 mount 對該檔案內**所有**方法生效。公開介面和必須登入的介面不要擠在同一個 Router 裡——公開介面拆到另一個檔案，或改到方法級 mount。
:::

## 用環境變數關掉半成品介面

**disabled** 為 `true` 時，這條路由**不會被登記**（匹配不到，也不會進 action）。用環境變數關掉半成品介面，比在生產裡留一個半截實現更穩妥。預設是 `false`。

**docs** 寫這條路由在 OpenAPI 裡的說明，例如 `summary`。

把下面整段貼進 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:11]
  disabled: process.env['FEATURE_USERS'] !== '1',
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({ statusCode: 200, content: rule.array({ id: rule.int() }) }),
  ],
  docs: { summary: '使用者列表' },
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

把環境變數 `FEATURE_USERS` 設成 `1` 再啟動，`/users` 才存在；不設或設成別的值，訪問會 404。`response()` 的寫法見 [約束響應](/zh-TW/web/response)。

路徑引數可以掛在同一條路由上：

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

不掛 params() 時，路徑上的值是字串，`"1"` 和 `1` 在業務判斷裡容易混。

## HTTP 方法

每個 `router.<方法>(路徑, { ... })` 繫結一種 HTTP 動詞。登記順序不影響匹配；寫死的路徑（如 `/users/count`）仍然優先於 `/users/:id` 這種帶引數的路徑。

| 方法 | 說明 |
| --- | --- |
| `get` | `GET`。瀏覽器或客戶端發 **HEAD** 時，走同一條 GET 路由 |
| `query` | HTTP **QUERY**（[RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)）：帶請求體的安全、冪等查詢。普通讀取繼續用 `get` |
| `post` / `put` / `patch` / `delete` | 對應 POST / PUT / PATCH / DELETE |
| `all` | 框架支援的全部動詞 |
| `customize` | 自己列出要接受的動詞 |

複雜篩選、條件放進請求體、又仍要「只讀、可重試」時，用 `router.query`。不要把很長的條件硬塞進 GET 的查詢字串，也不要用 POST 冒充查詢。這和 URL 上的 [查詢字串](/zh-TW/web/query)（`query()` 中介軟體）不是一回事。

```typescript
// src/routers/search.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.query('/search', { // [!code focus:12]
  mount: [
    body({
      keyword: rule.string(),
      limit: rule.int().min(1).default(10),
    }),
  ],
  action: async (ctx) => {
    const { keyword, limit } = ctx.body;
    ctx.send({ keyword, limit, items: [] });
  },
});
```

QUERY 請求**必須**帶 `Content-Type`，否則直接 **400**。自測：

```bash
curl -X QUERY http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"keyword":"ada"}'

curl -i -X QUERY http://localhost:3000/search \
  -d '{"keyword":"ada"}'
```

第一條應 200，JSON 裡 `keyword` 為 `ada`、`limit` 為 `10`。第二條沒帶 `Content-Type`，應是 **400**。

`customize` 讓同一路徑同時接受多種動詞（例如 GET 做校驗、POST 收回執）。分別寫一遍 `get` 和 `post` 會變成兩條路由，不好維護。第三方 webhook、健康檢查兼探測時常用它：

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` 接受框架支援的全部動詞（`GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE`）。同一路徑、同一套 mount / action 時，不必逐個登記：

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## 路徑寫法（rou3） {#路徑寫法rou3}

`router.get` / `post` 等的路徑，按 **[rou3](https://www.npmjs.com/package/rou3)** 匹配。日常會用這些就夠：寫死的一段、`:name` 佔位、可選的 `?`、吃掉多段的 `+` / `*`、以及某一段上的正則。路徑寫得不合法時，**登記路由的那一刻**就會報錯（資訊以 `rou3:` 開頭），不會等到第一個請求才發現。

佔位符的名字，就是後面 `ctx.request.params` 和 [params()](/zh-TW/web/params) 裡的欄位名。掛 params() 做型別和範圍校驗；不掛時這些值都是字串。

### 寫死的路徑與命名引數

先寫死路徑，再在需要取值的那一段加上 `:name`。**寫死的一段優先於引數**，所以 `/users/count` 不會被 `/users/:id` 搶走。

```typescript
router.get('/users', {
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

一條路徑裡可以有多個佔位，鍵名和 `params({ ... })` 對齊。把下面這條追加到路由檔案（先補上 `params` 的 import）：

```typescript
router.get('/users/:userId/posts/:postId', {
  mount: [
    params({
      userId: rule.int().min(1),
      postId: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { userId, postId } = ctx.params;
    ctx.send({ userId, postId });
  },
});
```

```bash
curl http://localhost:3000/users/1/posts/9
curl -i http://localhost:3000/users/ab/posts/9
```

第一條兩個欄位都是數字。第二條 **422**。

路徑末尾多一個 `/` 一般仍能匹配（`/users/2/posts/5678/` 與不帶尾斜槓相同）。引數值會做 URL 解碼；解碼失敗則保留原字串。寫死的那一段按網址裡的路徑**原樣**匹配：把 `admin` 編碼成 `/%61dmin` 對不上 `/admin`。

### 可選段 `:name?`

「有 id 查一個、沒有就列出全部」時，在引數後加 `?`：

```typescript
router.get('/users/:id?', {
  mount: [params({ id: rule.int().min(1).optional() })],
  action: async (ctx) => {
    if (ctx.params.id == null) {
      ctx.send(await listUsers());
      return;
    }
    ctx.send(await findUser(ctx.params.id));
  },
});
```

把 `listUsers` / `findUser` 換成你自己的查詢函式。`/users` 沒有 `id`；`/users/42` 有 id；`/users/42/extra` 是 **404**（可選只表示「這一段可以沒有」，不會吞掉後面的路徑）。schema 裡對應欄位要 `.optional()`，否則「沒帶這段」的合法請求會在校驗時變成 422。

### 多段通配 `:name+` / `:name*`

要接住「後面一整截路徑」（物件儲存的 key、巢狀文件路徑）時用這些寫法，**優先寫帶名字的形式**，這樣才能交給 params()：

| 寫法 | 匹配 | 匹配到的引數 |
| --- | --- | --- |
| `/files/:path+` | 至少一段，如 `/files/a/b` | `{ path: 'a/b' }` |
| `/files/:path*` | 零段或多段，如 `/files`、`/files/a/b` | 沒有該鍵，或 `{ path: 'a/b' }` |

```typescript
router.get('/files/:path+', {
  mount: [params({ path: rule.string() })],
  action: async (ctx) => {
    ctx.send({ path: ctx.params.path });
  },
});
```

```bash
curl http://localhost:3000/files/a/b
curl -i http://localhost:3000/files
```

第一條 `path` 為 `a/b`。`/files` 對 `:path+` 是 **404**。若「目錄本身也要命中」，改用 `:path*`，並在 schema 裡把欄位標成 `optional()`。

只寫 `*` / `**` 也能匹配多段，但引數名會對不上 `params({ path: ... })`。業務路由請用 `:name+` / `:name*`。更全的語法見 [rou3 文件](https://www.npmjs.com/package/rou3)。

### 給某一段加正則

只想讓某一段是數字、或帶某種副檔名時，在括號裡寫約束。JavaScript 字串裡反斜槓要寫兩遍：

```typescript
router.get('/users/:id(\\d+)', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

```bash
curl http://localhost:3000/users/12
curl -i http://localhost:3000/users/ab
```

`/users/12` 能進這條路由；`/users/ab` 是 **404**（根本匹配不上，談不上 params 的 422）。正則只決定「能不能匹配這條路由」；`min(1)`、UUID 這類業務範圍仍交給 params()。

同一段裡還可以拆出多個名字，例如檔名和副檔名。**最後一個引數會吃掉剩下的部分**（包括中間的 `.`）：

```typescript
router.get('/:file.:ext', {
  action: async (ctx) => {
    ctx.send(ctx.request.params);
  },
});
```

訪問 `/foo.json.html` 時，你會看到 `{ "file": "foo", "ext": "json.html" }`。`/foo`、`/foo.` 匹配不到。生成 OpenAPI 時，`:id`、`:path+`、`:id(\\d+)` 會收成 `{id}` / `{path}` 這種路徑引數，見 [生成OpenAPI](/zh-TW/openapi/)。

### 多條路徑共用同一套處理

路徑可以寫成**字串陣列**：新舊 URL 同時存在、或別名並存時，同一套 mount / action 掛多條路徑。

```typescript
router.get(['/users', '/user'], {
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

空陣列 `[]` 不會登記任何路由。`disabled: true` 時這一組都不掛。

### 聯調時怎麼查 404

寫成 `/:`、括號沒有在同一段裡閉合等非法模板，啟動載入路由時就會拋錯。訪問 404 時按這個順序查：

1. 是否拼上了 `prefix`，得到完整路徑。
2. 是否被更具體的寫死路徑搶走。
3. 通配是否寫成了不帶名字的 `*`，導致 params() 的鍵對不上。
4. 檔案是否被 `routers('./src/routers')` 掃到。

掃目錄時儘量只放 Router 檔案，目錄裡雜檔案多了，更難判斷「為什麼沒掛上」。

列表篩選和分頁通常走網址 `?` 後面的引數，見 [查詢字串](/zh-TW/web/query)。
