---
outline: deep
---

# 介面路由

在 `src/routers` 裡按領域拆檔案，檔名用 `*.router.ts`（目錄掃描只認這個字尾），每個檔案匯出一個 Router，用 get / post 註冊 action；在 WebApp 的 mount 裡用 `routers('./src/routers')` 一次性掛上。

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

router.get('/users', {
  // [!code focus:5]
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

掛到應用：

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger、language、proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

測試或特性開關時，可傳具體例項，不必掃目錄：

```typescript
import { router as userRouter } from '@/routers/user.router.js';
import { router as postRouter } from '@/routers/post.router.js';

mount: [routers([userRouter, postRouter])],
```

單條路由的 mount 裡掛了 query() / body() / params() / response() 後，action 裡的 ctx 會合並對應欄位型別。**方法級** mount 隻影響當前介面；**路由級** `Router({ mount: [...] })` 對該檔案內所有方法生效。

```typescript
router.get('/users', {
  // [!code focus:11]
  mount: [
    middleware.web<{ tenant: string }>(async (ctx, next) => {
      // [!code highlight]
      ctx.tenant = ctx.request.headers['x-tenant'] as string;
      await next();
    }),
  ],
  action: (ctx) => {
    ctx.tenant;
  },
});

router.get('/users/:id', {
  action: (ctx) => {
    ctx.tenant; // 类型上不存在
  },
});
```

## prefix

`Router({ prefix })` 給本檔案裡**所有**註冊路徑加一段固定字首，避免每條 `router.get` 都手寫 `/users`。版本切換（`/v1` → `/v2`）或按域拆 URL 時只改構造引數一處即可。

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' }); // [!code highlight]

router.get('/', {
  // [!code focus:5]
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

最終路徑 = prefix + 註冊時的 uri（多餘斜槓會歸一）。聯調 404 時別隻看 `router.get('/:id')`，要先拼上 prefix 全路徑。

OpenAPI 按域分組、標廢棄介面時，分別在 **Router 構造** 和 **單條路由** 上寫 `docs`（路由級 tags / deprecated 會合並進每條 operation）：

```typescript
export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/legacy-list', {
  docs: { deprecated: true, summary: '请改用 /users' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

單路由的 `docs.summary` 會覆蓋同組預設標題；詳見 [Tags 分組](/zh-TW/openapi/tags)。

## 路由級 mount

路由級 `Router({ mount: [...] })` 把中介軟體掛在整個檔案的所有方法上：整組都要登入、記審計、或統一掛 query 預設值時用這個入口，比在每個 `router.get` 裡重複 mount 省事。

整檔案都要登入、審計，或統一掛上分頁預設值時，在 `Router({ mount })` 裡寫一次即可：

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [
    // [!code focus:4]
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
    ctx.send(await listUsers(page, pageSize));
  },
});
```

本檔案裡每條路由的 action 都會帶上 `ctx.query.page` / `ctx.query.pageSize`（已是 number）；單條路由若要另一套分頁，再在方法級 mount 裡覆蓋或疊掛。

路由級 mount 對該檔案內**所有**方法生效；公開介面和要登入的介面別擠在同一 Router 裡——公開頁拆檔案，或改方法級 mount / skip。

## 單條路由 mount、docs、disabled

**方法級 mount** 只作用於這一條路由：入參校驗（query / body / params / response）、單介面鑑權等。和路由級 mount 疊在一起時，先走路由級，再進方法級。

**disabled** 讓某條路由在執行時**不註冊**（匹配不到、不會進 action）。常用環境變數或特性開關關掉半成品介面，比在生產裡留 501 更安全。

**docs** 寫這條路由在 OpenAPI 裡的說明（如 `summary`）。`Router({ docs: { tags } })` 負責分組；單路由 docs 可覆蓋標題和描述，生成文件時和 [response()](/zh-TW/web/response) 一起被掃進契約。

```typescript
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

router.get('/users', {
  // [!code focus:11]
  disabled: process.env['FEATURE_USERS'] !== '1', // [!code highlight]
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({ statusCode: 200, content: rule.array({ id: rule.int() }) }),
  ],
  docs: { summary: '用户列表' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

OpenAPI 後設資料詳見 [生成OpenAPI](/zh-TW/openapi/) · [Tags 分組](/zh-TW/openapi/tags)。

單條路徑引數：

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

路徑引數不掛 params() 時，`ctx.request.params` 全是字串，"1" 和 1 在業務裡容易混。

## HTTP 方法

每個 `router.<method>(uri, { ... })` 繫結一種 HTTP 動詞；登記順序不影響匹配，靜態段和字面量路徑仍優先於 `:param`。

| 方法                                | 說明                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `get`                               | `GET`；**HEAD** 與同名 `GET` 共享匹配                                                                                     |
| `query`                             | HTTP **QUERY**（[RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)）：帶請求體的安全、冪等查詢；普通讀繼續用 `get` |
| `post` / `put` / `patch` / `delete` | 對應動詞                                                                                                                  |
| `all`                               | 上述全部動詞                                                                                                              |
| `customize`                         | 自選動詞陣列                                                                                                              |

複雜篩選、條件進 body 又仍要「只讀、可重試」時，用 `router.query`，別硬塞進 GET 的 querystring，也別用 POST 冒充查詢：

```typescript
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.query('/search', {
  // [!code focus:14]
  mount: [
    body({
      keyword: rule.string(),
      limit: rule.int().min(1).default(10),
    }),
  ],
  action: async (ctx) => {
    const { keyword, limit } = ctx.body;
    ctx.send({ items: await search(keyword, limit) });
  },
});
```

QUERY 請求**必須**帶 `Content-Type`（RFC 要求），否則框架直接 **400**；掛 body() 時按 JSON / 表單正常解析。這和 URL 上的 [查詢字串](/zh-TW/web/query)（`query()` 中介軟體）不是一回事。

`customize` 在同一路徑上同時接受多種動詞（GET 校驗、POST 回執等），標準 `get` / `post` 各註冊一遍會佔兩條路由、也不好維護。第三方 webhook、健康檢查兼探測時常用它：

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` 接受框架支援的**全部**動詞（含 `GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE`），同一路徑一套 mount / action 時省得逐個註冊：

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## 路徑寫法（rou3）

`router.get` / `post` / … 的 uri 按 **[rou3](https://www.npmjs.com/package/rou3)** 匹配（URLPattern 風格）。日常只要會：**靜態段、`:name`、可選 `?`、多段 `+` / `*`、段內正則**。非法模板在**註冊時**就拋 `rou3: …`，不會拖到第一個請求才爆。

命名引數的鍵就是 `ctx.request.params` / `params()` 裡的欄位名。掛 [params()](/zh-TW/web/params) 做型別與範圍校驗；不掛時全是字串。

### 靜態段與命名引數

先寫死路徑，再在需要取值的段上加 `:name`。**字面量段優先於引數**，所以 `/users/count` 不會被 `/users/:id` 吃掉——別指望靠註冊順序救場。

```typescript
router.get('/users', {
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/:id', {
  // [!code focus:7]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

多段佔位寫在同一條路徑裡，鍵名和 `params({ ... })` 對齊：

```typescript
router.get('/users/:userId/posts/:postId', {
  // [!code focus:6]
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

請求路徑末尾多一個 `/` 一般仍能匹配（`/users/2/posts/5678/` 與不帶尾斜槓等價）。引數值會做 `decodeURIComponent`；解碼失敗則保留原串。靜態段按 `URL.pathname` **字面**匹配：`/%61dmin` 對不上 `/admin`，`/a%2Fb` 也不會當成 `/a/b`。

### 可選段 `:name?`

資源詳情和列表想共用一條 action、或「有 id 查一個、沒有列全部」時，在引數後加 `?`：

```typescript
router.get('/users/:id?', {
  // [!code focus:8]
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

`/users` → 沒有 `id`；`/users/42` → `id: '42'`（校驗後是 number）；`/users/42/extra` → **404**（可選只吃**這一段**，不會吞後面的路徑）。

### 多段通配 `:name+` / `:name*`

要吃掉「後面一整截路徑」（物件儲存 key、巢狀文件路徑）時用修飾符，**優先寫命名形式**，這樣能直接進 `params()`：

| 寫法            | 匹配                               | `ctx.request.params`      |
| --------------- | ---------------------------------- | ------------------------- |
| `/files/:path+` | 至少一段：`/files/a/b`             | `{ path: 'a/b' }`         |
| `/files/:path*` | 零段或多段：`/files`、`/files/a/b` | `{}` 或 `{ path: 'a/b' }` |

```typescript
router.get('/files/:path+', {
  // [!code focus:6]
  mount: [params({ path: rule.string() })],
  action: async (ctx) => {
    ctx.send({ path: ctx.params.path });
  },
});
```

`/files` 對 `:path+` 是 **404**；要「目錄本身也命中」用 `:path*`，並在 schema 裡把欄位標成 `optional()`。

匿名 `*` / `**` 也能匹配多段，但引數鍵是 `"0"` / `"_"`，和 `params({ path: … })` 對不上——業務路由優先 `:name+` / `:name*`。更全的語法見 [rou3 文件](https://www.npmjs.com/package/rou3)。

### 段內正則約束

只想讓某一段滿足數字、列舉副檔名等時，在括號裡寫約束。JavaScript 字串裡反斜槓要**寫兩遍**：

```typescript
router.get('/users/:id(\\d+)', {
  // [!code focus:5]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

`/users/12` 命中；`/users/ab` → **404**（根本進不了 action，也就談不上 params 的 400）。正則只負責「能不能匹配路由」；業務範圍（`min(1)`、UUID 形態）仍交給 `params()`。

同段裡還可以拆多個命名引數，例如檔名與副檔名——**最後一個引數會吃掉剩餘部分**（含中間的 `.`）：

```typescript
router.get('/:file.:ext', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send(ctx.request.params);
    // /foo.json.html → { file: 'foo', ext: 'json.html' }
  },
});
```

`/foo`、`/foo.` 匹配不到。OpenAPI 生成時會把 `:id`、`:path+`、`:id(\\d+)` 等歸一成 `{id}` / `{path}` 這類 path 引數，詳見 [生成 OpenAPI](/zh-TW/openapi/)。

### 多路徑共用一套 action

uri 可以是**字串陣列**：別名、新舊 URL 並存時，同一套 mount / action 掛多條路徑。

```typescript
router.get(['/users', '/user'], {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

空陣列 `[]` 不會註冊任何路由；`disabled: true` 時整組都不掛。

### 註冊期校驗與排查

寫成 `/:`、括號不在同一段閉合等非法模板，構造路由時就會拋錯（資訊以 `rou3:` 開頭）。聯調 404 時先拼上 `prefix` 看全路徑，再確認是不是被更具體的靜態段搶走、或通配寫成了匿名 `*` 導致 `params()` 鍵對不上。

glob 掃目錄時儘量只放 Router 匯出，雜檔案多了難排查「為什麼沒註冊上」。

## 下一步

- [Web 應用入口](/zh-TW/web/)：WebApp 與全站 mount
- [查詢字串](/zh-TW/web/query)：GET 篩選與分頁
- [路徑引數](/zh-TW/web/params)、[請求實體](/zh-TW/web/body)
