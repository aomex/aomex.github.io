---
outline: deep
---

# schema

同じフィールド群（ユーザー、注文、ページング）は、登録、ログイン、PATCH、テストで繰り返し現れます。`schema` はそれらを再利用できる一つの単位にまとめ、置き場所は慣習として `src/schemas/xxx.schema.ts` です。ルートでは `body(schema)` / `query(schema)`、テストでは `validate(input, schema)` と書き、ルールと `Validator.Infer` の型は一箇所だけ保守します。

単体の `rule.xxx()` の書き方は [バリデータ](./) を見てください。フィールド上の `optional` / `default` などは引き続き [共通チェーン](./chain) です。このページでは schema 自身のメソッドを扱います。

## まずユーザー schema にまとめる

`src/schemas/user.schema.ts` を新規作成します。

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

`schema({ ... })` の引数はフィールド表です。ネストした裸のオブジェクトも取り込まれ、内側を `rule.object(...)` で包んだのと同じ効果になります。

```typescript
import { schema, rule } from '@aomex/common';

export const userWithProfileSchema = schema({
  name: rule.string(),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
  },
});
```

`Validator.Infer<typeof userSchema>` は、検証が通ったあとのオブジェクト型です。ルートに同じ schema を載せたら、`ctx.body` はこの型に揃うはずです。

スクリプトで動くことを確認します。`src/scripts/check-user-schema.ts` を新規作成します（詳しい書き方は [手動検証](./validate)）。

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

プロジェクトルートで実行します。

```bash
node --import tsx/esm src/scripts/check-user-schema.ts
```

成功すると `name` は空白を除いた `'Ada'` になります。

## 登録 API に載せる

登録時、クライアントは主キー `id` を送るべきではありません。先に `omit('id')` で派生形を作り、`body()` に載せます。`src/routers/users.router.ts` を開くか新規作成します。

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

サービスを起動したあと：

```bash
curl -i -X POST http://localhost:3000/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","password":"correct-horse"}'
```

成功時のステータスは **201** です。`email` を忘れる、またはパスワードが短すぎると **422** になります。

登録 API で直接 `body(userSchema)` すると、クライアントは `id` も送らなければならず、あるいは業務側で捨てる必要が出て、契約と実装がずれやすくなります。作成用の形は別に派生してください。

Web ルートでは `body` / `query` を載せられるならミドルウェアを載せます。エラー文言の言語はアプリの `language` に従います。[Web](/ja/web/#language) · [Console](/ja/console/#language) を見てください。

## schema のメソッド

`pick` / `omit` / `extend` / `partial` / `required` はいずれも**新しい** schema を作り、元のものは変わりません。OpenAPI のコンポーネント名も派生結果へ自動では引き継がれません。コンポーネント庫に出すなら、各形ごとに自分で `asName(...)` します。

| メソッド | いつ使うか |
| --- | --- |
| `schema({ ... })` | 初めてフィールドを単位にまとめる |
| `asName('User')` | OpenAPI の `components.schemas` で `$ref` する |
| `pick('email', 'password')` | ログインは二つのフィールドだけでよい |
| `omit('password')` | 公開プロフィール、登録で `id` を送らせない |
| `extend({ nickname: rule.string() })` / `extend(otherSchema)` | 既存の形にフィールドを足す |
| `extend('name', (v) => { return v.trim(); })` | 既存フィールドのチェーンを変える（trim、optional、別バリデータへ差し替え） |
| `partial()` / `partial('name')` | PATCH、下書き |
| `required()` / `required('name')` | 下書きを正式提出に戻す |

キー名は一つずつ渡しても、配列にまとめても構いません。`pick('id', 'name')` と `pick(['id', 'name'])` は同じです。`omit` / `partial` / `required` も両方の書き方を受けます。

### asName(name)

この schema に OpenAPI のコンポーネント名を付けます。呼ばないと、生成ドキュメントは内容をインラインで展開しがちです。名前は後続の `pick` / `omit` / `extend` / `partial` / `required` の結果へは渡りません。

`src/schemas/user.schema.ts` を次のように変えます。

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

OpenAPI を生成したあと（[OpenAPI を生成](/ja/openapi/)）、ドキュメントに `User` と `PublicUser` という名前のコンポーネントが見えるはずです。`userSchema` だけに名前を付け、派生結果に付けないと、`PublicUser` は自動では現れません。

### pick / omit

`pick` は指定したフィールドだけ残し、`omit` は指定したフィールドを外します。

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('email', 'password');
userSchema.omit('password');
```

ログインルートは次のように載せられます。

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

このとき `ctx.body` にあるのは `email` と `password` だけです。

### extend

既存 schema にフィールドを足したり上書きしたりします。同名なら、今回渡したほうが勝ちます。フィールド表、別の schema、または「フィールド名 + コールバック」で既存フィールドを書き換えられます。

まずフィールドを足します。`src/schemas/account.schema.ts` を新規作成します。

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

別の schema を渡す：

```typescript
import { schema, rule } from '@aomex/common';
import { accountSchema } from '@/schemas/account.schema';

const profileSchema = schema({ // [!code focus:5]
  nickname: rule.string().trim().length({ min: 1, max: 32 }),
});

export const registerSchema = accountSchema.extend(profileSchema);
```

既存フィールドに `trim` を足す、`optional` にする、まるごと別のバリデータへ差し替えるときは、フィールド名 + コールバックを使います。コールバックの引数はそのフィールドの元のバリデータで、戻り値が新しい型を決めます。

```typescript
import { userSchema } from '@/schemas/user.schema';

export const trimmedUserSchema = userSchema.extend('name', (v) => { // [!code highlight]
  return v.trim();
});

export const softNameSchema = userSchema.extend('name', (v) => {
  return v.optional();
});
```

写像できるのは schema に既にあるキーだけです。コールバックはバリデータを返す必要があります。書き換えたあと OpenAPI のコンポーネント庫に出すなら、改めて `asName(...)` します。

### partial / required

`partial()` はフィールドを任意にし、PATCH に向きます。送られなかったキーは結果が `undefined` になり、業務側ではスキップすれば足ります。引数なしは全フィールドです。いくつかだけ指定することもできます。

`required()` は逆操作です。フィールドに既に `default` がある場合、締め直しても省略時は既定値が使われます。`transform` を含むフィールドも `partial()` / `required()` できます。

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('name', 'email').partial();
```

PATCH ルート：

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

`PATCH /users` を送り、body が `{ "name": "Bea" }` のとき、`ctx.body.email` は `undefined` です。

下書きを正式提出に戻す：

```typescript
import { userSchema } from '@/schemas/user.schema';

const draftSchema = userSchema.partial();
draftSchema.required();
draftSchema.required('name', 'email');
```

PATCH でも全必須の `userSchema` を使うと、クライアントは一つのフィールドを変えるだけでも全フィールドを送り直す必要があります。

## 一覧の例：ページング query

複数の一覧 API がページングを共有するときは、query フィールドを schema にまとめます。`src/schemas/list-query.schema.ts` を新規作成します。

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
  q: rule.string().trim().optional(),
});
```

ルートでは：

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

`page` / `pageSize` には既定値があるので、クライアントは省略できます。ログでは「未送信」が既定値として見えます。スクリプトや単体テストで同じ schema を回す方法は [手動検証](./validate) を見てください。オブジェクト、配列、タプル、どちらか一方は [object](./rules/object) / [array](./rules/array) / [tuple](./rules/tuple) / [oneOf](./rules/one-of) にあります。
