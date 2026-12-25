---
outline: deep
---

# API ルート

ある URL、ある HTTP メソッドが入ってきたとき、どの業務を実行するかはルートが決めます。`src/routers` でドメインごとにファイルを分け、ファイル名は `*.router.ts` にし、各ファイルが一つの `Router` をエクスポートし、`get` / `post` で API を登録します。最後に [Web アプリのエントリ](/ja/web/) の `mount` に `routers('./src/routers')` と書くと、フレームワークがこのディレクトリを走査し、エクスポートされた Router を載せます。

サービスがまだ上がっていないときは、先に [Web アプリのエントリ](/ja/web/) で `src/web.ts` を動かしてください。エントリの `mount` に `routers('./src/routers')` がないと、新しく作ったルートファイルは読み込まれません。`@aomex/web` に `Router` と `routers` が入っているので、追加のパッケージは不要です。このページの demo はメモリ上の配列を使い、データベースは [サービス層](/ja/core/service) に置いてください。

## /users を書いてアクセスする

`src/web.ts` を開き、`mount` にこの行があることを確認します（なければ足してください）。

```typescript
mount: [routers('./src/routers')],
```

`src/routers/user.router.ts` を新しく作ります。ディレクトリ走査がルートだと認識するには、必ず `export const router` が必要です。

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

`action` が「この API が何をするか」です。`ctx.send` は JSON をクライアントに書き戻し、既定の HTTP は **200** です。

スキャフォールドなら `pnpm start`、ゼロから組んだプロジェクトなら `node --import tsx/esm --watch src/web.ts` が使えます。続けて:

```bash
curl http://localhost:3000/users
curl http://localhost:3000/users/count
```

それぞれユーザーの配列と `{ "count": 2 }` が見えるはずです。404 なら、先に次を確認してください。ファイル名が `*.router.ts` か、`router` をエクスポートしているか、エントリが `routers('./src/routers')` か、プロセスを再起動したか。

テストや機能フラグのときは、ディレクトリを走査せず、Router インスタンスを直接 `routers` に渡すこともできます。

```typescript
import { router as userRouter } from '@/routers/user.router.js';
import { router as postRouter } from '@/routers/post.router.js';

mount: [routers([userRouter, postRouter])],
```

ディレクトリに読み込みたくないファイルがあるときは、`ignore` 付きのオブジェクトに書けます。

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    ignore: ['**/*.test.ts'],
  }),
],
```

既定では `.` で始まるファイルは走査しません。こうしたファイルも載せたいときは、`dot` を `true` にします。

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    dot: true,
  }),
],
```

ファイルが `src/routers` の外にある、またはエクスポート名が `router` インスタンスでないと、ディレクトリ走査では飛ばされ、アクセスは 404 になります。

## この一本の API だけに検証を載せる

**mount** は「action に入る前に先に走るミドルウェア」です。一本のルート上の mount は、この API だけに効きます。たとえば、先にパス上の id を数字にし、それからユーザーを探します。query / body / params / response はここに載せます。載せたあと、action の ctx に対応するフィールドが増えます。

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

`/users/1` にアクセスすると、`ctx.params.id` はすでに number です。`/users/ab` にアクセスすると、検証の段階で **422** になり、action には入りません。パスパラメータの詳細は [パスパラメータ](/ja/web/params) を見てください。

同じファイルの、この mount を載せていない別のルートは、今回載せたフィールドを見ません。

## グループ全体のパスに prefix を付ける

`Router({ prefix })` は、このファイルの**すべての**パスに固定の接頭辞を付け、各 `router.get` で `/users` を手書きしなくてよくします。あとで `/v1` から `/v2` に変えるときも、コンストラクタの引数の一箇所だけ直します。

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

最終的なパス = prefix + 登録時に書いたパス（余分なスラッシュは一段に揃います）。上の二本は実際には `/users` と `/users/:id` です。連携で 404 になったとき、`router.get('/:id')` だけを見ず、先に prefix を足した完全なパスでアクセスしてください。

## ドキュメント向けのグループ

OpenAPI をドメインでグループにする、またはある API を廃止済みと印するときは、それぞれ **Router のコンストラクタ** と **一本のルート** に `docs` を書きます。Router 上の `tags` / `deprecated` は、そのファイルの各 API に合流します。

```typescript
export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/legacy-list', {
  docs: { deprecated: true, summary: '/users を使ってください' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

一本のルートの `docs.summary` は、同じグループの既定タイトルを上書きします。ある API をドキュメントに出したくないときは、`docs: { showInOpenapi: false }` と書きます。グループの詳細は [Tags グループ](/ja/openapi/tags)、ドキュメント全体の生成は [OpenAPI を生成](/ja/openapi/) を見てください。

## グループ全体でログインとページングを共有する

`Router({ mount: [...] })` は、ミドルウェアを**このファイルのすべてのメソッド**に載せます。グループ全体でログイン、監査、またはページングの既定値を揃えるときに使い、各 `router.get` で繰り返し書く必要はありません。

リクエストは先にルート単位の mount を通り、次に一本のルート上の mount を通り、最後に action に入ります。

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

上の `auth` は、すでに [認証](/ja/web/auth/) で Bearer を設定済みだと仮定しています。まだログインを作っていないなら、先に `auth.authenticate('bearer')` のこの行を外し、`query(...)` だけ残してもページングは確かめられます。`/admin/users?page=2` を開くと、応答の `page` は `2` です。

このファイルの各ルートの action には、`ctx.query.page` / `ctx.query.pageSize`（すでに number）が付きます。一本のルートが別のページングを欲しいときは、メソッド単位の mount に別の query を載せてください。

::: warning
ルート単位の mount は、そのファイル内の**すべて**のメソッドに効きます。公開の API と、ログインが必要な API を同じ Router に詰め込まないでください。公開の API は別ファイルに分けるか、メソッド単位の mount に移します。
:::

## 環境変数で半成品の API を閉じる

**disabled** が `true` のとき、このルートは**登録されません**（マッチせず、action にも入りません）。環境変数で半成品の API を閉じる方が、本番に途中の実装を残すより安定します。既定は `false` です。

**docs** は、このルートの OpenAPI 上の説明、たとえば `summary` を書きます。

次の全文を `src/routers/user.router.ts` に貼ります。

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
  docs: { summary: 'ユーザー一覧' },
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

環境変数 `FEATURE_USERS` を `1` にしてから起動すると、`/users` が存在します。設定しない、または別の値にすると、アクセスは 404 です。`response()` の書き方は [レスポンスの制約](/ja/web/response) を見てください。

パスパラメータは同じルートに載せられます。

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

params() を載せないと、パス上の値は文字列で、`"1"` と `1` が業務の判定で混ざりやすいです。

## HTTP メソッド

各 `router.<メソッド>(パス, { ... })` は一種の HTTP 動詞に結びます。登録順はマッチに影響しません。固定のパス（例: `/users/count`）は、`/users/:id` のようなパラメータ付きのパスより、やはり優先されます。

| メソッド | 説明 |
| --- | --- |
| `get` | `GET`。ブラウザやクライアントが **HEAD** を送ったときも、同じ GET ルートを通る |
| `query` | HTTP **QUERY**（[RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)）。リクエストボディを持つ、安全で冪等な問い合わせ。普通の読み取りは続けて `get` を使う |
| `post` / `put` / `patch` / `delete` | POST / PUT / PATCH / DELETE に対応 |
| `all` | フレームワークが対応するすべての動詞 |
| `customize` | 受け取る動詞を自分で列挙する |

複雑な絞り込みや条件をリクエストボディに入れ、それでも「読み取り専用、再試行できる」状態を保ちたいときは `router.query` を使います。とても長い条件を GET のクエリ文字列に押し込まないでください。また、問い合わせのふりをした POST も使わないでください。これは URL 上の [クエリ文字列](/ja/web/query)（`query()` ミドルウェア）とは別物です。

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

QUERY リクエストは **必ず** `Content-Type` を付けます。ないとすぐ **400** です。自分で確かめる:

```bash
curl -X QUERY http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"keyword":"ada"}'

curl -i -X QUERY http://localhost:3000/search \
  -d '{"keyword":"ada"}'
```

1 本目は 200 で、JSON の `keyword` が `ada`、`limit` が `10` になるはずです。2 本目は `Content-Type` がなく、**400** になるはずです。

`customize` は、同じパスが複数の動詞を同時に受け取るようにします（たとえば GET で検証し、POST で領収を受ける）。`get` と `post` を別々に書くと二つのルートになり、保守しにくいです。外部の webhook、ヘルスチェックと探測を兼ねるときに使うことが多いです。

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` はフレームワークが対応するすべての動詞（`GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE`）を受け取ります。同じパス、同じ mount / action なら、一つずつ登録する必要はありません。

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## パスの書き方（rou3） {#路径写法rou3}

`router.get` / `post` などのパスは **[rou3](https://www.npmjs.com/package/rou3)** でマッチします。日常で使うのはこれで足ります。固定の一段、`:name` のプレースホルダ、省略できる `?`、複数段を飲み込む `+` / `*`、およびある一段への正規表現。パスの書き方が不正だと、**ルートを登録したその瞬間**にエラーになります（メッセージは `rou3:` で始まる）。最初のリクエストまで待って気づく、ということはありません。

プレースホルダの名前が、あとの `ctx.request.params` と [params()](/ja/web/params) のフィールド名です。params() を載せて型と範囲を検証します。載せないときは、これらの値はどれも文字列です。

### 固定のパスと名前付きパラメータ

先に固定のパスを書き、値を取りたいその段に `:name` を付けます。**固定の一段はパラメータより優先**されるので、`/users/count` が `/users/:id` に奪われることはありません。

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

一本のパスにプレースホルダを複数置け、キー名は `params({ ... })` と揃えます。次のルートをルートファイルに足します（先に `params` の import を足してください）。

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

1 本目は二つのフィールドがどちらも数字です。2 本目は **422** です。

パスの末尾に `/` が一つ多いときも、普通はまだマッチします（`/users/2/posts/5678/` は末尾スラッシュなしと同じ）。パラメータの値は URL デコードされ、デコードに失敗すると元の文字列のままです。固定の一段は URL 上のパスと**そのまま**照合します。`admin` を `/%61dmin` にエンコードしても、`/admin` には合いません。

### 省略できる段 `:name?`

「id があれば一人を探し、なければ全部並べる」ときは、パラメータの後ろに `?` を付けます。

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

`listUsers` / `findUser` は自分の問い合わせ関数に置き換えてください。`/users` には `id` がなく、`/users/42` には id があり、`/users/42/extra` は **404** です（省略可は「この段がなくてもよい」だけを意味し、後ろのパスまで飲み込みません）。schema の対応フィールドは `.optional()` にしてください。そうしないと、「この段がない」正当なリクエストが検証の段階で 422 になります。

### 複数段のワイルドカード `:name+` / `:name*`

「後ろのパス全体」（オブジェクトストレージの key、入れ子のドキュメントパス）を受け止めるときはこれらの書き方を使い、**名前付きの形を優先**してください。そうすると params() に渡せます。

| 書き方 | マッチ | マッチしたパラメータ |
| --- | --- | --- |
| `/files/:path+` | 少なくとも一段。例: `/files/a/b` | `{ path: 'a/b' }` |
| `/files/:path*` | ゼロ段または複数段。例: `/files`、`/files/a/b` | そのキーがない、または `{ path: 'a/b' }` |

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

1 本目の `path` は `a/b` です。`/files` は `:path+` に対して **404** です。「ディレクトリそのものもヒットさせたい」なら `:path*` に変え、schema でフィールドを `optional()` にします。

`*` / `**` だけでも複数段にマッチしますが、パラメータ名が `params({ path: ... })` と合いません。業務ルートでは `:name+` / `:name*` を使ってください。より詳しい文法は [rou3 のドキュメント](https://www.npmjs.com/package/rou3) を見てください。

### ある一段に正規表現を付ける

ある一段が数字だけ、またはある拡張子だけ、としたいときは、括弧の中に制約を書きます。JavaScript の文字列ではバックスラッシュを二回書きます。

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

`/users/12` はこのルートに入れます。`/users/ab` は **404** です（そもそもマッチせず、params の 422 にはなりません）。正規表現が決めるのは「このルートにマッチするか」だけで、`min(1)` や UUID のような業務上の範囲は、やはり params() に任せます。

同じ段の中で名前を複数に分けることもできます。たとえばファイル名と拡張子。**最後のパラメータが残りの部分を飲み込みます**（途中の `.` を含む）。

```typescript
router.get('/:file.:ext', {
  action: async (ctx) => {
    ctx.send(ctx.request.params);
  },
});
```

`/foo.json.html` にアクセスすると `{ "file": "foo", "ext": "json.html" }` が見えます。`/foo`、`/foo.` はマッチしません。OpenAPI を生成すると、`:id`、`:path+`、`:id(\\d+)` は `{id}` / `{path}` のようなパスパラメータに揃います。[OpenAPI を生成](/ja/openapi/) を見てください。

### 複数のパスで同じ処理を共有する

パスは**文字列の配列**に書けます。新旧の URL が同時にある、または別名が並ぶとき、同じ mount / action を複数のパスに載せます。

```typescript
router.get(['/users', '/user'], {
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

空配列 `[]` はどのルートも登録しません。`disabled: true` のとき、この組はどれも載りません。

### 連携時に 404 を調べる順

`/:`、括弧が同じ段の中で閉じていない、といった不正なテンプレートは、起動してルートを読み込むときに例外を投げます。アクセスが 404 になったら、この順で確認してください。

1. `prefix` を足して完全なパスになっているか。
2. より具体的な固定パスに奪われていないか。
3. ワイルドカードを名前なしの `*` にして、params() のキーが合っていないか。
4. ファイルが `routers('./src/routers')` に走査されているか。

ディレクトリを走査するときは、できるだけ Router ファイルだけを置きます。雑多なファイルが多いと、「なぜ載らなかったか」を判断しにくくなります。

一覧の絞り込みとページングは、たいてい URL の `?` の後ろのパラメータを通ります。[クエリ文字列](/ja/web/query) を見てください。
