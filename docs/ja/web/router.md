---
outline: deep
---

# HTTP ルート

`src/routers` をドメインごとに分割し、ファイル名は `*.router.ts`（ディレクトリ走査はこの接尾辞だけを認識）、各ファイルで 1 つの Router を export。`get` / `post` で action を登録し、`WebApp` の mount で `routers('./src/routers')` を一度に載せます。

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

アプリにマウント：

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger、language、proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

テストや機能フラグではディレクトリ走査の代わりに具体インスタンスを渡せます：

```typescript
import { router as userRouter } from '@/routers/user.router.js';
import { router as postRouter } from '@/routers/post.router.js';

mount: [routers([userRouter, postRouter])],
```

単一ルートの mount に `query()` / `body()` / `params()` / `response()` を掛けると、action の `ctx` に対応フィールドの型がマージされます。**メソッド級** mount はその API のみ；**ルート級** `Router({ mount: [...] })` はファイル内の全メソッドに効きます。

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
    ctx.tenant; // 型上は存在しない
  },
});
```

## prefix

`Router({ prefix })` はこのファイルで登録する**すべて**のパスに固定の接頭辞を付けます。各 `router.get` で `/users` を繰り返さなくてよくなります。バージョン切替（`/v1` → `/v2`）やドメインごとの URL 分割はコンストラクタを一箇所で変えれば足ります。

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

最終パス = prefix + 登録時の uri（余分なスラッシュは正規化）。404 を切り分けるときは `router.get('/:id')` だけでなく prefix を足したフルパスを確認してください。

OpenAPI のドメイングループ分け・廃止表示は **Router コンストラクタ**と**単一ルート**の `docs`（ルート級 tags / deprecated は各 operation にマージ）：

```typescript
export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/legacy-list', {
  docs: { deprecated: true, summary: '/users へ移行してください' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

単一ルートの `docs.summary` が同グループの既定タイトルを上書きします。詳細は [Tags グループ分け](/ja/openapi/tags)。

## ルート級 mount

ルート級 `Router({ mount: [...] })` はファイル内の全メソッドにミドルウェアを掛けます。グループ全体でログイン必須・監査・共通の query 既定など、各 `router.get` で mount を繰り返さないときに使います。

ファイル全体でログイン、監査、または共通のページング既定を一度だけ書く場合は、`Router({ mount })` に書けば足ります：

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

このファイルの各 action には `ctx.query.page` / `ctx.query.pageSize`（すでに number）が付きます。単一ルートだけ別のページングにするなら、メソッド級 mount で上書きまたは追加してください。

ルート級 mount はファイル内**全メソッド**に効きます。公開 API と要ログインを同じ Router に詰めないでください——公開用にファイルを分けるか、メソッド級 mount / skip を使います。

## 単一ルートの mount、docs、disabled

**メソッド級 mount** はこのルートのみ：入出力検証（query / body / params / response）、単 API の認証など。ルート級と重なるときはルート級のあとメソッド級です。

**disabled** は実行時にそのルートを**登録しない**（マッチせず action に入らない）。環境変数や機能フラグで未完成 API を切るのに向き、本番に 501 を残すより安全です。

**docs** は OpenAPI の説明（`summary` など）。`Router({ docs: { tags } })` がグループ分け；単ルート docs でタイトル・説明を上書きし、[response()](/ja/web/response) と一緒に契約スキャンに入ります。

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
  docs: { summary: 'ユーザー一覧' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

OpenAPI メタデータは [OpenAPI の生成](/ja/openapi/) · [Tags グループ分け](/ja/openapi/tags)。

単一のパスパラメータ：

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

パスパラメータに `params()` を掛けないと `ctx.request.params` はすべて文字列で、`"1"` と `1` を業務で混同しやすくなります。

## HTTP メソッド

各 `router.<method>(uri, { ... })` が 1 つの HTTP 動詞に束ねられます。登録順はマッチに影響せず、静的セグメントとリテラルパスは `:param` より優先されます。

| メソッド | 説明 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `get` | `GET`；**HEAD** は同名 `GET` と同じマッチを共有 |
| `query` | HTTP **QUERY**（[RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)）：ボディ付きの安全・冪等な照会；単純な読み取りは `get` |
| `post` / `put` / `patch` / `delete` | 対応する動詞 |
| `all` | 上記すべての動詞 |
| `customize` | 動詞配列を自分で指定 |

複雑な条件を body に入れつつ「読み取り専用・リトライ可能」にしたいときは `router.query` を使い、GET の querystring に無理やり詰めたり POST で照会を装ったりしないでください：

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

QUERY リクエストには **`Content-Type` 必須**（RFC）で、無いとフレームワークは直ちに **400** です。`body()` を掛けていれば JSON / フォームは通常どおり解析されます。URL 上の [クエリ文字列](/ja/web/query)（`query()` ミドルウェア）とは別物です。

同一パスで複数動詞（GET で検証、POST で受領など）を受けたいときは `customize`；標準の `get` / `post` を二重登録すると 2 ルートになり保守しづらくなります。サードパーティ Webhook やプローブ兼用のヘルスチェックでよく使います：

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` はフレームワークがサポートする**全動詞**（`GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE` 含む）を同じパスで受け、動詞ごとに登録し直さず 1 つの mount / action で済ませたいときに使います：

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## パス記法（rou3）

`router.get` / `post` / … の uri は **[rou3](https://www.npmjs.com/package/rou3)** でマッチします（URLPattern 風）。日常使うのは：**静的セグメント、`:name`、任意 `?`、複数セグメント `+` / `*`、セグメント内正規表現**。不正なテンプレートは**登録時**に `rou3: …` で投げられ、最初のリクエストまで遅れません。

名前付きパラメータのキーは `ctx.request.params` / `params()` のフィールド名です。[params()](/ja/web/params) で型と範囲を検証；掛けないときはすべて文字列です。

### 静的セグメントと名前付きパラメータ

まずパスを固定し、値を取るセグメントに `:name` を付けます。**リテラルセグメントはパラメータより優先**するため `/users/count` は `/users/:id` に飲まれません——登録順で救わないでください。

```typescript
router.get('/users', {
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/:id', { // [!code focus:7]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

複数プレースホルダは同じパスに書き、キー名を `params({ ... })` と揃えます：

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

リクエストパス末尾の `/` は通常マッチします（`/users/2/posts/5678/` は末尾なしと同等）。パラメータ値は `decodeURIComponent` されます；デコード失敗時は元の文字列のままです。静的セグメントは `URL.pathname` を**リテラル**にマッチします：`/%61dmin` は `/admin` に合わず、`/a%2Fb` は `/a/b` として扱われません。

### 任意セグメント `:name?`

詳細と一覧で action を共有したい、または「id があれば 1 件、なければ全部」のときはパラメータの後に `?` を付けます：

```typescript
router.get('/users/:id?', { // [!code focus:8]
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

`/users` → `id` なし；`/users/42` → `id: '42'`（検証後は number）；`/users/42/extra` → **404**（任意は**この 1 セグメント**のみで、その後ろのパスは飲みません）。

### 複数セグメント通配 `:name+` / `:name*`

「後ろのパス全体」（オブジェクトストレージのキー、ネストしたドキュメントパス）を取りたいときは修飾子を使い、**名前付き形式を優先**して `params()` にそのまま入れます：

| 書き方 | マッチ | `ctx.request.params` |
| --------------- | ---------------------------- | ------------------------- |
| `/files/:path+` | 少なくとも 1 セグメント：`/files/a/b` | `{ path: 'a/b' }` |
| `/files/:path*` | 0 セグメント以上：`/files`、`/files/a/b` | `{}` または `{ path: 'a/b' }` |

```typescript
router.get('/files/:path+', { // [!code focus:6]
  mount: [params({ path: rule.string() })],
  action: async (ctx) => {
    ctx.send({ path: ctx.params.path });
  },
});
```

`/files` は `:path+` では **404**；ディレクトリ自体もヒットさせたいときは `:path*` を使い、schema でフィールドを `optional()` にします。

匿名 `*` / `**` も複数セグメントにマッチできますが、パラメータキーは `"0"` / `"_"` で `params({ path: … })` と一致しません——業務ルートでは `:name+` / `:name*` を優先してください。詳細な構文は [rou3 ドキュメント](https://www.npmjs.com/package/rou3)。

### セグメント内正規表現

あるセグメントだけ数字や拡張子に限定したいときは括弧内に制約を書きます。JavaScript 文字列ではバックスラッシュは**2 回**書きます：

```typescript
router.get('/users/:id(\\d+)', { // [!code focus:5]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

`/users/12` はヒット；`/users/ab` → **404**（action に入らないため params の 400 にはなりません）。正規表現は「ルートにマッチできるか」だけ；業務範囲（`min(1)`、UUID 形式）は `params()` に任せます。

同じセグメント内で複数の名前付きパラメータに分割できます（ファイル名と拡張子など）——**最後のパラメータが残り全部**（中間の `.` 含む）を食います：

```typescript
router.get('/:file.:ext', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send(ctx.request.params);
    // /foo.json.html → { file: 'foo', ext: 'json.html' }
  },
});
```

`/foo` と `/foo.` はマッチしません。OpenAPI 生成時は `:id`、`:path+`、`:id(\\d+)` などを `{id}` / `{path}` 系の path パラメータに正規化します。詳細は [OpenAPI の生成](/ja/openapi/)。

### 複数パスで同一 action

uri は**文字列配列**にできます：エイリアスや新旧 URL の共存時、同じ mount / action を複数パスに掛けます。

```typescript
router.get(['/users', '/user'], {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

空配列 `[]` はルートを登録しません；`disabled: true` ならグループ全体が登録されません。

### 登録時検証と切り分け

`/:` や括弧が同じセグメントで閉じないなど不正なテンプレートは、ルート構築時に例外になります（メッセージは `rou3:` で始まる）。404 の切り分けではまず `prefix` を足したフルパスを確認し、より具体的な静的セグメントに負けていないか、匿名 `*` 通配で `params()` のキーがずれていないかを見てください。

glob でディレクトリを掃くときは Router の export だけにし、雑ファイルが多いと「登録されない」原因を追いにくくなります。

## 次のステップ

- [Web アプリケーション入口](/ja/web/)：WebApp とサイト全体の mount
- [クエリ文字列](/ja/web/query)：GET のフィルタとページング
- [パスパラメータ](/ja/web/params)、[リクエストボディ](/ja/web/body)
