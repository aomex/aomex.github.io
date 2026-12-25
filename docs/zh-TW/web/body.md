---
outline: deep
---

# 請求實體

POST / PUT / PATCH 提交的那段內容，常見是 JSON 或表單，叫請求實體（也叫 body、請求體）。帶請求體的 [HTTP QUERY](/zh-TW/web/router#http-方法) 也走同一套。

在路由 mount 裡掛 `body()`，用 [驗證器](/zh-TW/validators/) 描述欄位。通過之後，`ctx.body` 的型別會收窄。欄位形狀不對返回 **422**；整包太大返回 **413**（上限在 [Web 應用入口](/zh-TW/web/#body) 的 `body.payload` / `body.formData` 裡改，預設 JSON 上限是 `'2mb'`）。上傳解析失敗時，狀態碼常見是 **400** 或 **413**，和欄位校驗的 422 分開。QUERY 請求缺少 `Content-Type` 也會 **400**。

服務還沒起來時，先看 [Web 應用入口](/zh-TW/web/) 和 [介面路由](/zh-TW/web/router)。`body()` 從 `@aomex/web` 匯入，`rule` 從 `@aomex/common` 匯入。上傳檔案見 [檔案上傳](/zh-TW/web/attach)；本頁先做 JSON。不必為解析 JSON 再裝 `body-parser` 一類的包。不要自己去讀原始請求流再 `JSON.parse`——容易和已經解析好的內容衝突，體積上限也不統一。

常見 Content-Type：`application/json`、`application/x-www-form-urlencoded`、`text/*`。欄位裡出現 `rule.file()` 時，按 `multipart/form-data` 解析。

## 用 JSON 建立使用者

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:12]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      age: rule.int().min(0).max(150).optional(),
    }),
  ],
  action: async (ctx) => {
    const { username, age } = ctx.body;
    ctx.send(201, { username, age });
  },
});
```

`username` 必填，長度 2 到 32。`age` 可省略；若傳了，必須是 0 到 150 的整數。通過之後，`ctx.body.username` 是 string，`age` 是 `number | undefined`。

啟動後：

```bash
curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"ada","age":20}'

curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"a"}'
```

第一條 HTTP 狀態 **201**，body 類似 `{ "username": "ada", "age": 20 }`。第二條 `username` 太短，**422**。

沒掛 body() 時，不要把 `ctx.body` 當成已經檢查過的輸入。客戶端忘了帶 `Content-Type: application/json` 時，框架可能解析不到 JSON 欄位，必填項會 422，或看起來像空物件。

JSON 整包超過應用級 `payload.maxSize` 時，還沒輪到欄位校驗就會 **413**。欄位規則管的是「形狀對不對」，管不住「包大到解析不完」。

## 把整站 JSON 上限收到 1mb

開放給公網的介面、webhook，若擔心超大 JSON 佔滿記憶體，在 `src/web.ts` 收緊整站上限：

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:3]
    payload: { maxSize: '1mb' },
  },
  mount: [routers('./src/routers')],
});
```

超過 1mb 的 JSON 會 **413**。各子屬性的預設值和 formData 上限，見 [Web 應用入口 · body](/zh-TW/web/#body)。可以先準備一個超過 1mb 的 `too-big.json`，再：

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d @./too-big.json
```

應看到 **413**。合法的短 JSON 仍按上一節的欄位規則走。

## 根級直接提交陣列

有的客戶端把 JSON 根建成陣列（一批 id、事件列表），而不是 `{ items: [...] }`。在 `body()` 裡傳入 `rule.array(...)`，通過後 `ctx.body` 就是陣列。

把下面這條追加到 `src/routers/user.router.ts`：

```typescript
router.post('/batch-delete', {
  mount: [body(rule.array(rule.int()))], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ deleted: ctx.body.length });
  },
});
```

```bash
curl -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '[1,2,3]'

curl -i -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '{"ids":[1,2,3]}'
```

第一條應看到 `{ "deleted": 3 }`。第二條根是物件而不是陣列，**422**。

## 同一地址只接受一種形狀

同一 URL 可能收到按 `type` 分支的 JSON，但一次只能是其中一種。`rule.oneOf([...])` 會要求**恰好一種**能通過；兩種都能過、或一種都不過，都是 **422**。oneOf 的細節見 [rule.oneOf](/zh-TW/validators/rules/one-of)。

新建 `src/routers/event.router.ts`：

```typescript
// src/routers/event.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/events', {
  mount: [ // [!code focus:8]
    body(
      rule.oneOf([
        rule.object({ type: rule.literal('a'), a: rule.int() }),
        rule.object({ type: rule.literal('b'), b: rule.string() }),
      ]),
    ),
  ],
  action: async (ctx) => {
    ctx.send({ ok: true, body: ctx.body });
  },
});
```

```bash
curl -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","a":1}'

curl -i -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","b":"x"}'
```

第一條應 200。第二條對不上任何一種形狀，**422**。

## 建立用完整欄位，PATCH 用可選版

建立時欄位往往都要填；區域性更新時客戶端只傳要改的鍵。把欄位收到 `src/schemas/post.schema.ts`，POST 用完整 schema，PATCH 用 `.partial()`：各欄位變為可選，規則仍共用一套。

```typescript
// src/schemas/post.schema.ts
import { schema, rule } from '@aomex/common';

export const createPostSchema = schema({
  title: rule.string(),
  content: rule.string(),
});
```

```typescript
// src/routers/post.router.ts
import { body, Router } from '@aomex/web';
import { createPostSchema } from '@/schemas/post.schema';

export const router = new Router();

router.post('/posts', { // [!code focus:13]
  mount: [body(createPostSchema)],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});

router.patch('/posts/:id', {
  mount: [body(createPostSchema.partial())],
  action: async (ctx) => {
    ctx.send({ id: ctx.request.params['id'], patch: ctx.body });
  },
});
```

真正改庫時，路徑裡的 id 應再掛 [params()](/zh-TW/web/params)。上面為了先跑通，暫時從 `ctx.request.params` 讀字串。

```bash
curl -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello","content":"world"}'

curl -X PATCH http://localhost:3000/posts/1 \
  -H 'Content-Type: application/json' \
  -d '{"title":"new"}'

curl -i -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello"}'
```

前兩條應分別 201 和 200。第三條缺 `content`，POST 應 **422**。

::: warning
`partial()` 之後，空物件 `{}` 也能通過校驗。若業務要求「至少改一個欄位」，在 action 裡再判斷。客戶端忘傳 Content-Type 時，空 body 可能被當成 `{}`；欄位又全是可選時，會看起來像「什麼都沒改」卻返回成功。
:::

## 請求裡帶檔案

頭像、附件在 body() 裡把欄位標成 `rule.file()`。通過後從 `ctx.body` 拿到臨時檔案資訊。完整步驟、體積和型別限制見 [檔案上傳](/zh-TW/web/attach)。

新建 `src/routers/avatar.router.ts`：

```typescript
// src/routers/avatar.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/avatar', {
  mount: [ // [!code focus:6]
    body({
      name: rule.string(),
      avatar: rule.file().maxSize('2mb').mimeTypes('image/*'),
    }),
  ],
  action: async (ctx) => {
    const { name, avatar } = ctx.body;
    ctx.send({ name, size: avatar.size });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada' \
  -F 'avatar=@./logo.png'

curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada'
```

第一條應 200，JSON 裡有 `name` 和 `size`。第二條漏傳 `avatar`，**422**。

| 寫法 | 結果 |
| --- | --- |
| `{ avatar: rule.file() }` | 單個檔案，欄位名等於表單裡的 name |
| `{ photos: rule.array(rule.file()).length({ max: 5 }) }` | 同名欄位多個檔案，最多 5 個 |
| 巢狀物件裡再包 `rule.file()` | 通常對不上 multipart 的平鋪欄位名，不要這樣寫 |

欄位上的 `maxSize` 與應用級 `formData.maxFileSize` **取更嚴**的一方。出現 413 時兩層都要查。

若把很長的過濾條件改成 POST + body()，文件和快取策略要寫清楚，不要再按 GET 對外承諾。

校驗失敗文案的語言跟 [WebApp.language](/zh-TW/web/#language) 走。成功響應的形狀若要寫進 OpenAPI，再掛 [response()](/zh-TW/web/response)。
