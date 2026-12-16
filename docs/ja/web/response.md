---
outline: deep
---

# レスポンスの制約

ルート action でレスポンスを書くのは `ctx.send` / `ctx.throw` / `ctx.redirect`。さらに mount に `response()` を掛け、「返しうるステータスと成功体の形」を宣言する——データの送り方は変わらないが、この 3 メソッドの型が狭まり OpenAPI に載る。200 を宣言して `send(201)` するとコンパイラが赤くなる——意図的。

## レスポンスの書き方

ステータスを省略すると `ctx.send` は既定 **200**；201、204 などは第一引数に明示。業務拒否は `ctx.throw`（**4xx / 5xx** のみ）。`throw new Error` は使わない——公開 4xx を 5xx としてログを汚さない。`if (!user) { … }` のあとで `user` を使うなら `return ctx.throw(...)` と書き、型を狭める；throw だけで return しないと、後ろはまだ空の可能性として扱われがち。遷移は `ctx.redirect`：恒久 **301**、一時は多く **302**（ステータス省略時は既定 302）。

```typescript
router.get('/ping', {
  action: async (ctx) => {
    ctx.send('plain text'); // [!code highlight]
  },
});
```

```typescript
router.post('/users', {
  action: async (ctx) => {
    const user = await createUser(ctx.body);
    ctx.send(201, { id: user.id }); // [!code highlight]
  },
});
```

```typescript
router.delete('/sessions/current', {
  action: async (ctx) => {
    await revokeSession(ctx);
    ctx.send(204); // [!code highlight]
  },
});
```

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router();

router.get('/users/:id', {
  // [!code focus:12]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404); // [!code highlight]
    }
    if (!canView(ctx, user)) {
      return ctx.throw(403, { code: 'FORBIDDEN' });
    }
    ctx.send(user);
  },
});
```

```typescript
router.get('/old-profile', {
  action: async (ctx) => {
    ctx.redirect(301, '/profile'); // [!code highlight]
  },
});
```

| ステータス         | よくある送り方                            |
| ------------------ | ----------------------------------------- |
| `200`              | `send(body)` または `send(200, body)`     |
| その他 2xx         | `send(status, body)`                      |
| 204 など body なし | `send(status)`                            |
| 3xx                | `redirect(status, url)`（省略時既定 302） |
| 4xx / 5xx          | `throw(status, …)`                        |

`ctx.download(path)` はファイルストリームをクライアントへ送り、ストリーム終了後に Promise が settle する。「落としてすぐ削除」の一時ファイル向け。継続プッシュは [SSE](/ja/web/sse)。

## response() で型を狭める

欠損は `throw(404)`、成功は `send`——`send(404)` に混ぜない。`response()` はコンパイル期とドキュメント用で、実行時に send の body を再検証**しない**。

```typescript
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/me', {
  // [!code focus:19]
  mount: [
    response({
      // [!code highlight]
      statusCode: 200,
      content: {
        id: rule.int(),
        name: rule.string(),
      },
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) {
      return ctx.throw(404, 'not found');
    }
    ctx.send({ id: user.id, name: user.name });
  },
});
```

200 の `content` を掛けたあとは、`ctx.send({ id, name })` がバリデータ推論と一致する必要がある。`response({ statusCode: 404 })` を宣言したあと `ctx.throw(404, …)` が「合法出口」になる。**201** など非 200 の 2xx は send で**ステータスを明示**。**204** は `ctx.send(204)` で `{}` を足さない。**3xx** は `ctx.redirect(status, url)`。`response()` は複数回掛け、成功態とエラー態を別々に書ける。

## リソース作成 201

REST では新規成功に **201** がよく使われ、body に新リソースの id 等を載せる。mount で `response({ statusCode: 201, content: ... })` を宣言し、action で `ctx.send(201, body)` すると型と OpenAPI が 201 を合法出口として扱う。

```typescript
import { body } from '@aomex/web';

router.post('/users', {
  // [!code focus:15]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1 }),
    }),
    response({
      // [!code highlight]
      statusCode: 201,
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    const user = await createUser(ctx.body);
    ctx.send(201, { id: user.id, name: user.name });
  },
});
```

## 削除成功 204

削除成功で** JSON を返す必要がない**ときは **204 No Content**。`response({ statusCode: 204 })` を宣言したあと `ctx.send(204)` が狭められた正しい書き方。204 に `{}` を入れない。

```typescript
import { params } from '@aomex/web';

router.delete('/users/:id', {
  mount: [
    params({ id: rule.int().min(1) }),
    response({ statusCode: 204 }), // [!code highlight]
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const ok = await deleteUser(ctx.params.id);
    if (!ok) {
      return ctx.throw(404);
    }
    ctx.send(204);
  },
});
```

## リダイレクト 3xx

短縮 URL、ログイン後の遷移、旧 URL の新ドメイン移行は **3xx**。業務では Location を手書きせず `ctx.redirect(status, url)`。mount に対応する `response({ statusCode: 302 })`（または他の 3xx）を掛けると、型が redirect を合法出口に含める。使える状態コードは **300 / 301 / 302 / 303 / 307 / 308**（廃止の 305 は含まない）。

```typescript
router.get('/go', {
  mount: [
    response({ statusCode: 302 }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.redirect(302, 'https://example.com');
  },
});
```

## ページングリストのエンベロープ

リスト API は 200 で `{ total, items }` のような固定エンベロープを返すことが多く、裸配列にしない。`response({ statusCode: 200, content: { total, items: rule.array(...) } })` と [query()](/ja/web/query) でページング入力を揃え、フロントと OpenAPI が同じ形を見られる。

```typescript
import { query } from '@aomex/web';

router.get('/users', {
  // [!code focus:22]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(1).max(50).default(20),
    }),
    response({
      // [!code highlight]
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
    const { total, items } = await listUsers({ page, size });
    ctx.send({ total, items });
  },
});
```

エラー状態を OpenAPI に載せるには、ここで明示宣言する。検証系 422 だけ掛け、フィールド形状を書かないとき、本文は多くグローバル `formatError` に揃う（`formatError` 自体はドキュメント槽を書かず、この `response()` が借用；**4xx / 5xx** のみ借りる；成功コードで `content` なしではエラー封筒を付けない）：

```typescript
response({ statusCode: 422 }),
```

SSE 出口は `contentType: 'sse'`（または `text/event-stream`）にし、`content` を**イベント名 → data 規則**として `ctx.sse().send` を狭める。詳細と完全な demo は [サーバープッシュ SSE](/ja/web/sse)。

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

## レスポンスラップのスキップ

サイト全体で [envelope](/ja/web/envelope) を有効にしているとき、特定ステータスだけ**裸で書き出す**なら、該当 `response()` に `skipEnvelope: true`。影響はこの宣言の `statusCode` のみ。同ルートの他ステータスは従来どおりラップ。実行時と OpenAPI の両方に登録される。

```typescript
router.get('/report.pdf', {
  // [!code focus:12]
  mount: [
    response({
      statusCode: 200,
      contentType: 'application/pdf',
      content: rule.string(),
      skipEnvelope: true, // [!code highlight]
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    ctx.send(await loadPdf());
  },
});
```

ドキュメントページ、裸の OpenAPI JSON といったインフラ出口は、action で `ctx.response.skipEnvelope = true`（今回の書き出しを無条件スキップ）も使える。業務ルートは上のオプションを優先し、ドキュメント漏れを避ける。

`response()` なしでも `ctx.send` は可能。本番前に成功態とよくある 422/404 を足し、OpenAPI と型のレスポンスが空洞にならないように。200 を宣言して action が `send(201)` すると型エラー——ステータスか `response()` 宣言を直す。

## 次のステップ

- [エラー形式](/ja/web/errors)（4xx/5xx JSON と response の組み合わせ）
- [レスポンスのエンベロープ](/ja/web/envelope)（外側 200 固定、body 統一外殻；`skipEnvelope`）
- [リクエストボディ](/ja/web/body) / [クエリ](/ja/web/query)（入力側の対称な書き方）
- [OpenAPI ドキュメント生成](/ja/openapi/)
