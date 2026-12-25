---
outline: deep
---

# 路徑引數

`/users/42` 裡的 `42` 是路徑引數：它寫在 URL 路徑中間，用來指出「這一個」資源。路由寫成 `/users/:id` 之後，匹配到的這一段會先以**字串**出現在 `ctx.request.params` 裡。

在路由 mount 裡掛 `params()`，用 [驗證器](/zh-TW/validators/) 做型別和範圍校驗。通過之後，業務裡用 `ctx.params`。形態不合法返回 **422**；形態合法但庫裡沒有這個人，再由你在 action 裡返回 **404**。路徑模板怎麼寫（`:id`、可選段、通配），見 [介面路由 · 路徑寫法](/zh-TW/web/router#路徑寫法rou3)。服務還沒起來時，先看 [Web 應用入口](/zh-TW/web/) 和 [介面路由](/zh-TW/web/router)。`params()` 從 `@aomex/web` 匯入，`rule` 從 `@aomex/common` 匯入，不必另裝包。

## 把 /users/:id 收成數字

新建 `src/routers/user.router.ts`（已有該檔案時，把這條路由追加進去）：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

function findUser(id: number) {
  return users.find((item) => {
    return item.id === id;
  });
}

router.get('/users/:id', { // [!code focus:15]
  mount: [
    params({
      id: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { id } = ctx.params;
    const user = findUser(id);
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

`:id` 能匹配任意一段文字，但這不代表它是合法 id。範圍、是否為整數，交給驗證器。形態錯用 **422**，查無此人再用 **404**，否則監控會把「id 寫錯了」統計成「資源不存在」。

`if (!user)` 之後還要用到 `user` 時，寫成 `return ctx.throw(...)`。只 throw、不 return 的話，後面的程式碼在型別上仍可能把 `user` 當成空值。

啟動服務後：

```bash
curl http://localhost:3000/users/1
curl http://localhost:3000/users/ab
curl http://localhost:3000/users/99
```

第一條返回 Ada 的 JSON。第二條 `ab` 不是整數，**422**。第三條形態合法但列表裡沒有，**404**。若路徑寫成 `/user/1`（少了 s），路由根本匹配不上，也是 404，但那是「沒有這條路由」，params() 不會執行。

掛上 `params({ id: rule.int().min(1) })` 之後，`ctx.params.id` 是 number。路由模板裡的名字和 schema 的鍵必須一致：路由寫 `:userId`，schema 也要寫 `userId`。沒掛 params() 時，值仍是字串，`"42"` 和 `42` 在比較時容易混。

::: warning
不要在 query 裡再傳一份 id、並以 query 為準。路徑和 query 不一致時，快取、許可權和日誌會對不上。
:::

## UUID，以及一條路徑上的多個引數

對外 id 是 UUID 時，用 `rule.uuid()`，避免把任意字串當成合法主鍵。UUID 是什麼、還有哪些寫法，見 [rule.uuid()](/zh-TW/validators/rules/uuid)。

把下面整段貼進 `src/routers/user.router.ts`（可替換本頁第一條的 `/users/:id`）：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: '550e8400-e29b-41d4-a716-446655440000', name: 'Ada' },
];

router.get('/users/:id', { // [!code focus:16]
  mount: [
    params({
      id: rule.uuid(),
    }),
  ],
  action: async (ctx) => {
    const user = users.find((item) => {
      return item.id === ctx.params.id;
    });
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

```bash
curl http://localhost:3000/users/550e8400-e29b-41d4-a716-446655440000
curl http://localhost:3000/users/1
```

第一條應返回 Ada 的 JSON。第二條 `1` 不是 UUID，**422**。

一條路徑裡有多個佔位時，在**同一個** `params({ ... })` 裡宣告所有鍵，鍵名必須和路由模板一致：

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

訪問 `/users/1/posts/9`，響應裡兩個欄位都是數字。`/users/ab/posts/9` 會 **422**。漏寫其中一個鍵，那個值不會出現在 `ctx.params` 裡。

## 多個路由共用同一份 id 規則

`:id` 在多個路由裡重複出現時，把 params 形狀抽到 schema 檔案，和 body / query 複用是同一套路。以後把 int 改成 uuid，只改 schema 一處。

```typescript
// src/schemas/user-id-param.schema.ts
import { schema, rule } from '@aomex/common';

export const userIdParamSchema = schema({
  id: rule.uuid(),
});
```

```typescript
// src/routers/user.router.ts
import { params, Router } from '@aomex/web';
import { userIdParamSchema } from '@/schemas/user-id-param.schema';

export const router = new Router();

router.get('/users/:id', { // [!code focus:6]
  mount: [params(userIdParamSchema)],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

用真實 UUID 訪問，例如 `/users/550e8400-e29b-41d4-a716-446655440000`，應 200；用 `/users/1` 則 422。

掛上 params() 之後，生成 OpenAPI 時這些欄位會標成路徑引數，並且是必填（欄位若寫了 `optional()`，則按可選處理）。

## 可選段沒有 id 時怎麼辦

路由寫成 `:id?`、`:path*` 時，匹配結果裡**可能沒有這個鍵**。schema 裡對應欄位要 `.optional()`（或給 `default`），否則「沒帶這段」的合法請求會在校驗時變成 422。

把下面這條追加到本頁第一條 demo 的 `src/routers/user.router.ts` 裡，檔案裡要留著 `users` 和 `findUser`：

```typescript
router.get('/users/:id?', {
  mount: [params({ id: rule.int().min(1).optional() })], // [!code highlight]
  action: async (ctx) => {
    if (ctx.params.id == null) {
      ctx.send(users);
      return;
    }
    const user = findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

`/users` 列出全部；`/users/1` 返回一個人；`/users/ab` 仍是 422。

`:path+` 表示至少一段，欄位一般必填。`:path*` 允許零段，欄位同樣用 `optional()`。路徑模板怎麼寫、和寫死的路徑誰優先，見 [介面路由 · 路徑寫法](/zh-TW/web/router#路徑寫法rou3)。

校驗失敗文案的語言跟 [WebApp.language](/zh-TW/web/#language) 走。成功體和 404 怎麼宣告，見 [約束響應](/zh-TW/web/response)。
