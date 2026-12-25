---
outline: deep
---

# schema

同一組欄位（使用者、訂單、分頁）往往會在註冊、登入、PATCH、測試裡反覆出現。`schema` 把這些欄位收成一份可複用單元，約定放在 `src/schemas/xxx.schema.ts`。路由上寫 `body(schema)` / `query(schema)`，測試裡寫 `validate(input, schema)`，規則和 `Validator.Infer` 型別都只維護一處。

單個 `rule.xxx()` 怎麼寫，見 [驗證器](./)。欄位上的 `optional` / `default` 等仍是 [通用鏈式](./chain)；本頁講 schema 自己身上的方法。

## 先收成一份使用者 schema

新建 `src/schemas/user.schema.ts`：

```typescript
// src/schemas/user.schema.ts
import { schema, rule, type Validator } from '@aomex/common';

export const userSchema = schema({ // [!code focus:6]
  id: rule.int(),
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
  password: rule.string().length({ min: 8 }),
});

export type User = Validator.Infer<typeof userSchema>;
```

`schema({ ... })` 的引數是欄位表。巢狀的裸物件也會收進去，效果等同內層再包 `rule.object(...)`：

```typescript
import { schema, rule } from '@aomex/common';

export const userWithProfileSchema = schema({
  name: rule.string(),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
  },
});
```

`Validator.Infer<typeof userSchema>` 就是校驗通過後的物件型別。路由上掛了同一份 schema 之後，`ctx.body` 應對齊這個型別。

用指令碼確認能跑。新建 `src/scripts/check-user-schema.ts`（完整寫法見 [手動校驗](./validate)）：

```typescript
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const user = await validate(
  {
    id: 1,
    name: ' Ada ',
    email: 'ada@example.com',
    password: 'correct-horse',
  },
  userSchema,
);

console.log(user);
```

在專案根目錄執行：

```bash
node --import tsx/esm src/scripts/check-user-schema.ts
```

成功時 `name` 會是去掉空格後的 `'Ada'`。

## 掛到註冊介面

註冊時客戶端不該傳主鍵 `id`。先 `omit('id')` 派生一份，再掛到 `body()`。開啟或新建 `src/routers/users.router.ts`：

```typescript
// src/routers/users.router.ts
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.post('/register', {
  mount: [body(userSchema.omit('id'))], // [!code highlight]
  action: async (ctx) => {
    ctx.send(201, {
      name: ctx.body.name,
      email: ctx.body.email,
    });
  },
});
```

啟動服務後：

```bash
curl -i -X POST http://localhost:3000/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","password":"correct-horse"}'
```

成功時狀態碼 **201**。漏傳 `email` 或密碼太短會 **422**。

註冊介面直接 `body(userSchema)`，客戶端還必須傳 `id`，或者你在業務裡再丟掉它，契約和實現容易漂。建立用的形狀單獨派生一份。

Web 路由裡能掛 `body` / `query` 就掛中介軟體。報錯文案語言跟應用 `language` 走，見 [Web](/zh-TW/web/#language) · [Console](/zh-TW/console/#language)。

## schema 上的方法

`pick` / `omit` / `extend` / `partial` / `required` 都會產出**新的** schema，原來那份不變。OpenAPI 元件名也不會自動帶到派生結果上；要進元件庫，每一份形狀自己再 `asName(...)`。

| 方法 | 什麼時候用 |
| --- | --- |
| `schema({ ... })` | 第一次把欄位收成單元 |
| `asName('User')` | OpenAPI `components.schemas` 裡要用 `$ref` |
| `pick('email', 'password')` | 登入只要兩個欄位 |
| `omit('password')` | 對外資料、註冊不讓傳 `id` |
| `extend({ nickname: rule.string() })` / `extend(otherSchema)` | 在已有形狀上加欄位 |
| `extend('name', (v) => { return v.trim(); })` | 改已有欄位的鏈（trim、optional、換成別的驗證器） |
| `partial()` / `partial('name')` | PATCH、草稿 |
| `required()` / `required('name')` | 草稿變正式提交 |

鍵名可以逐個傳入，也可以放進一個數組：`pick('id', 'name')` 與 `pick(['id', 'name'])` 等價。`omit` / `partial` / `required` 同樣支援這兩種寫法。

### asName(name)

給這份 schema 起一個 OpenAPI 元件名。不呼叫時，生成文件往往按內容內聯展開。名稱不會傳到後面的 `pick` / `omit` / `extend` / `partial` / `required` 結果。

把 `src/schemas/user.schema.ts` 改成：

```typescript
// src/schemas/user.schema.ts
import { schema, rule, type Validator } from '@aomex/common';

export const userSchema = schema({
  id: rule.int(),
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
  password: rule.string().length({ min: 8 }),
}); // [!code --]
}).asName('User'); // [!code ++]

export const publicUserSchema = userSchema.omit('password').asName('PublicUser'); // [!code ++]

export type User = Validator.Infer<typeof userSchema>;
```

生成 OpenAPI 後（見 [生成OpenAPI](/zh-TW/openapi/)），文件裡應能看到名為 `User`、`PublicUser` 的元件。只給 `userSchema` 起名、派生結果不起名時，`PublicUser` 不會自動出現。

### pick / omit

`pick` 只留下點名的欄位；`omit` 去掉點名的欄位。

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('email', 'password');
userSchema.omit('password');
```

登入路由可以這樣掛：

```typescript
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.post('/login', { // [!code focus:8]
  mount: [body(userSchema.pick('email', 'password'))],
  action: async (ctx) => {
    ctx.send({
      email: ctx.body.email,
    });
  },
});
```

這時 `ctx.body` 只有 `email` 和 `password`。

### extend

在已有 schema 上追加或覆蓋欄位。同名時以這次傳入的為準。你可以傳欄位表、另一份 schema，或「欄位名 + 回撥」改寫已有欄位。

先加欄位。新建 `src/schemas/account.schema.ts`：

```typescript
// src/schemas/account.schema.ts
import { schema, rule } from '@aomex/common';

export const accountSchema = schema({
  email: rule.email(),
  password: rule.string().length({ min: 8, max: 128 }),
}).asName('Account');

export const registerSchema = accountSchema.extend({
  nickname: rule.string().trim().length({ min: 1, max: 32 }), // [!code highlight]
});
```

傳入另一份 schema：

```typescript
import { schema, rule } from '@aomex/common';
import { accountSchema } from '@/schemas/account.schema';

const profileSchema = schema({ // [!code focus:5]
  nickname: rule.string().trim().length({ min: 1, max: 32 }),
});

export const registerSchema = accountSchema.extend(profileSchema);
```

已有欄位只要加 `trim`、改成 `optional`、或整段換成別的驗證器時，用欄位名 + 回撥。回撥的入參仍是該欄位原來的驗證器，返回值決定新型別：

```typescript
import { userSchema } from '@/schemas/user.schema';

export const trimmedUserSchema = userSchema.extend('name', (v) => { // [!code highlight]
  return v.trim();
});

export const softNameSchema = userSchema.extend('name', (v) => {
  return v.optional();
});
```

只能對映 schema 裡已經有的鍵；回撥必須返回驗證器。改完後若要進 OpenAPI 元件庫，再 `asName(...)`。

### partial / required

`partial()` 把欄位變成可選，適合 PATCH：沒傳的鍵結果裡是 `undefined`，業務裡跳過即可。無參表示全部欄位；也可以只點名其中幾個。

`required()` 是反向操作。欄位上已有 `default` 時，收緊後預設仍走預設值。含 `transform` 的欄位也可以 `partial()` / `required()`。

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('name', 'email').partial();
```

PATCH 路由：

```typescript
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.patch('/users', { // [!code focus:9]
  mount: [body(userSchema.pick('name', 'email').partial())],
  action: async (ctx) => {
    ctx.send({
      name: ctx.body.name,
      email: ctx.body.email,
    });
  },
});
```

請求 `PATCH /users` 且 body 為 `{ "name": "Bea" }` 時，`ctx.body.email` 是 `undefined`。

草稿收回正式提交：

```typescript
import { userSchema } from '@/schemas/user.schema';

const draftSchema = userSchema.partial();
draftSchema.required();
draftSchema.required('name', 'email');
```

PATCH 仍用全部必填的 `userSchema`，客戶端改一個欄位也得把所有欄位再傳一遍。

## 列表示例：分頁 query

多個列表介面共用分頁時，把 query 欄位收到 schema。新建 `src/schemas/list-query.schema.ts`：

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
  q: rule.string().trim().optional(),
});
```

路由裡：

```typescript
import { query, Router } from '@aomex/web';
import { listQuerySchema } from '@/schemas/list-query.schema';

export const router = new Router();

router.get('/users', { // [!code focus:10]
  mount: [query(listQuerySchema)],
  action: async (ctx) => {
    ctx.send({
      page: ctx.query.page,
      pageSize: ctx.query.pageSize,
      q: ctx.query.q,
    });
  },
});
```

`page` / `pageSize` 有預設值，客戶端可以省略。日誌裡「未傳」會顯示成預設值。指令碼、單測裡跑同一套 schema，見 [手動校驗](./validate)。物件、陣列、元組、二選一見 [object](./rules/object) / [array](./rules/array) / [tuple](./rules/tuple) / [oneOf](./rules/one-of)。
