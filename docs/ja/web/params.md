---
outline: deep
---

# パスパラメータ

`/users/42` の `42` がパスパラメータです。URL のパスの途中に書かれ、「この一つ」のリソースを指します。ルートを `/users/:id` にしたあと、マッチしたこの一段は、まず**文字列**として `ctx.request.params` に入ります。

ルートの mount に `params()` を載せ、[バリデータ](/ja/validators/) で型と範囲を検証します。通れば、業務では `ctx.params` を使います。形が正しくなければ **422** を返します。形は正しいがデータベースにその人がいないときは、action の中であなたが **404** を返します。パステンプレートの書き方（`:id`、省略できる段、ワイルドカード）は [API ルート · パスの書き方](/ja/web/router#路径写法rou3) を見てください。サービスがまだ上がっていないときは、先に [Web アプリのエントリ](/ja/web/) と [API ルート](/ja/web/router) を見てください。`params()` は `@aomex/web` から、`rule` は `@aomex/common` から import します。追加のパッケージは不要です。

## /users/:id を数字にする

`src/routers/user.router.ts` を新しく作ります（すでにファイルがあるときは、このルートを足してください）。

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

`:id` は任意の一段の文字にマッチしますが、それが正しい id だという意味ではありません。範囲や整数かどうかはバリデータに任せます。形の誤りは **422**、その人が見つからないときは **404** にします。そうしないと、監視は「id の書き間違い」を「リソースがない」として数えてしまいます。

`if (!user)` のあとでも `user` を使うときは、`return ctx.throw(...)` と書いてください。throw だけで return しないと、そのあとのコードは型のうえでは `user` を空値として扱うことがあります。

サービスを起動したあと:

```bash
curl http://localhost:3000/users/1
curl http://localhost:3000/users/ab
curl http://localhost:3000/users/99
```

1 本目は Ada の JSON を返します。2 本目の `ab` は整数ではないので **422** です。3 本目は形は正しいがリストにないので **404** です。パスを `/user/1`（s が足りない）と書くと、ルート自体がマッチせず、これも 404 ですが、それは「このルートがない」であり、params() は動きません。

`params({ id: rule.int().min(1) })` を載せたあと、`ctx.params.id` は number です。ルートテンプレートの名前と schema のキーは一致していなければなりません。ルートが `:userId` なら、schema も `userId` と書きます。params() を載せていないときは、値はまだ文字列で、`"42"` と `42` を比べるときに混ざりやすいです。

::: warning
query にもう一度 id を送り、query を正としないでください。パスと query が食い違うと、キャッシュ、権限、ログが揃わなくなります。
:::

## UUID と、一本のパス上の複数パラメータ

外向けの id が UUID なら、`rule.uuid()` を使い、任意の文字列を正しい主キーとして扱わないようにします。UUID とは何か、ほかにどんな書き方があるかは [rule.uuid()](/ja/validators/rules/uuid) を見てください。

次の全文を `src/routers/user.router.ts` に貼ります（このページ最初の `/users/:id` を置き換えても構いません）。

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

1 本目は Ada の JSON を返すはずです。2 本目の `1` は UUID ではないので **422** です。

一本のパスにプレースホルダが複数あるときは、**同じ** `params({ ... })` の中ですべてのキーを宣言し、キー名はルートテンプレートと一致させます。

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

`/users/1/posts/9` にアクセスすると、応答の二つのフィールドはどちらも数字です。`/users/ab/posts/9` は **422** になります。キーを一つ書き忘れると、その値は `ctx.params` に現れません。

## 複数のルートで同じ id 規則を使う

`:id` が複数のルートに繰り返し出るときは、params の形を schema ファイルに抜き出します。body / query の再利用と同じやり方です。あとで int を uuid に変えるときも、schema の一箇所だけ直せば済みます。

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

実際の UUID、たとえば `/users/550e8400-e29b-41d4-a716-446655440000` でアクセスすると 200 になるはずです。`/users/1` なら 422 です。

params() を載せたあと、OpenAPI を生成すると、これらのフィールドはパスパラメータとして印が付き、必須になります（フィールドに `optional()` を書いた場合は省略可として扱います）。

## 省略できる段に id がないときはどうするか

ルートを `:id?`、`:path*` と書くと、マッチ結果に**そのキーがないことがあります**。schema の対応フィールドは `.optional()`（または `default`）にしてください。そうしないと、「この段がない」正当なリクエストが検証の段階で 422 になります。

次のルートを、このページ最初の demo の `src/routers/user.router.ts` に足します。ファイルには `users` と `findUser` が残っている必要があります。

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

`/users` はすべてを並べ、`/users/1` は一人を返し、`/users/ab` はやはり 422 です。

`:path+` は少なくとも一段を意味し、フィールドは普通必須です。`:path*` はゼロ段を許し、フィールドも `optional()` を使います。パステンプレートの書き方と、固定パスとの優先順位は [API ルート · パスの書き方](/ja/web/router#路径写法rou3) を見てください。

検証失敗の案内文の言語は [WebApp.language](/ja/web/#language) に従います。成功時のボディと 404 の宣言の仕方は [レスポンスの制約](/ja/web/response) を見てください。
