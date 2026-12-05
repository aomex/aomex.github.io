---
outline: deep
---

# パスパラメータ

ルートを `/users/:id` のように書くと、一致したセグメントはまず**文字列**として `ctx.request.params` に入ります。`mount` の `params()` で型と範囲を検証し、業務ではクリーンな `ctx.params` を使います。形が不正なら **400**、存在しなければ **404**。

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/users/:id', {
  // [!code focus:15]
  mount: [
    params({
      // [!code highlight]
      id: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { id } = ctx.params;
    const user = await findUser(id);
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

`:id` が任意文字列にマッチしても合法 ID ではありません——範囲・UUID はバリデータへ。形の誤りは **400**、未存在は **404**。監視で typo を欠落リソースと混同しないでください。

`params({ id: rule.int().min(1) })` のあと `ctx.params.id` は number。ルートテンプレート `:userId` と schema キー `userId` は一致させる必要があります。`params()` なしは文字列のみ——`"42"` と `42` が業務で混ざりやすい。パスがルートにマッチしなければ `params()` は実行されず、それは 404 の話で検証 400 ではありません。

ルートが `:userId` なのに `params({ id: ... })` だとキーが一致しません。`query` で id を重複させて query を正としないでください——パスと query がずれるとキャッシュ・権限・ログが壊れます。

## UUID と複数セグメント

外部 ID が UUID のときは `rule.uuid()` を使い、任意文字列を合法な主キーにしないでください。パスに複数プレースホルダ（`/users/:userId/posts/:postId`）があるときは、**同じ** `params({ ... })` にすべてのキーを宣言し、キー名はルートテンプレートと一致させます。

UUID を外部公開するリソース：

```typescript
params({ id: rule.uuid() }),
```

```typescript
router.get('/users/:userId/posts/:postId', {
  // [!code focus:12]
  mount: [
    params({
      // [!code highlight]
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

## param schema の再利用

`:id` が複数ルートに繰り返すときは `params` 形状を schema ファイルへ。[body / query の再利用](/ja/web/body) と同じです。int → uuid など ID 規則の変更は schema 一箇所で済みます。

```typescript
// src/schemas/user-id-param.schema.ts
import { schema, rule } from '@aomex/common';

export const userIdParamSchema = schema({
  id: rule.uuid(),
});
```

```typescript
import { params } from '@aomex/web';
import { userIdParamSchema } from '@/schemas/user-id-param.schema';

router.get('/users/:id', {
  // [!code focus:5]
  mount: [params(userIdParamSchema)], // [!code highlight]
  action: async (ctx) => {
    ctx.send(await findUser(ctx.params.id));
  },
});
```

`params()` を掛けたあと、OpenAPI の path パラメータは自動で `in: path` かつ `required` になります。

## 任意セグメントと複数セグメント通配

ルートテンプレートに `:id?` や `:path*` を使うと、マッチ結果に**そのキーが無い**場合があります。schema の対応フィールドは `.optional()`（または default）にしないと、「そのセグメントなし」の合法リクエストが検証で **400** になります。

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

`:path+` は少なくとも 1 セグメント——フィールドは通常必須；`:path*` は 0 セグメント可——フィールドも `optional()` にします。パステンプレートの書き方と静的セグメントの優先は [HTTP ルート · パス記法](/ja/web/router#パス記法rou3) を参照してください。

## 次のステップ

- [クエリ文字列](/ja/web/query)
- [リクエストボディ](/ja/web/body)
- [HTTP ルート](/ja/web/router)：rou3 パステンプレート（任意 / 通配 / 正規表現）