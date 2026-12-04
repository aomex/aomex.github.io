---
outline: deep
---

# HTTP ルート

`src/routers` をドメインごとに分割し、各ファイルで 1 つの Router を export。`get` / `post` で action を登録し、`WebApp` の mount で `routers('./src/routers')` を一度に載せます。

```typescript
// src/routers/user.ts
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

アプリへのマウント：

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger、language、proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

テストや機能フラグではディレクトリスキャンではなくインスタンスを渡せます：

```typescript
import { userRouter } from '@/routers/user';
import { postRouter } from '@/routers/post';

mount: [routers([userRouter, postRouter])],
```

単一ルートの mount に `query()` / `body()` / `params()` / `response()` を掛けると、そのルートの action で ctx に型がマージされます。**メソッド級** mount はその API だけ；**ルート級** `Router({ mount: [...] })` はファイル内の全メソッドに効きます。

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
    ctx.tenant; // 型上は無い
  },
});
```

## prefix

`Router({ prefix })` はこのファイルの**すべて**のパスに固定接頭辞を付けます。バージョン切替（`/v1` → `/v2`）やドメインごとの URL 分割はコンストラクタ一处で済みます。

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

最終パス = prefix + 登録時の uri（余分なスラッシュは正規化）。404 のときは `router.get('/:id')` だけでなく prefix を足したフルパスを確認してください。

OpenAPI のドメイングループ分け・廃止表示は **Router コンストラクタ**と**単一ルート**の `docs`（ルート級 tags / deprecated は各 operation にマージ）：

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

単一ルートの `docs.summary` が同グループの既定タイトルを上書きします。詳細は [Tags グループ分け](/ja/openapi/tags)。

## ルート級 mount

ルート級 `Router({ mount: [...] })` はファイル全体にミドルウェアを掛けます。ファイル全体でログイン必須・監査・共通の query 既定など、各 `router.get` で繰り返さないときに使います。

ファイル全体でログイン、監査、または共通ページング既定を一度だけ：

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [ // [!code focus:4]
    auth.authenticate('bearer'),
    query({ page: rule.int().min(1).default(1), pageSize: rule.int().min(1).max(100).default(20) }),
  ],
});

router.get('/users', {
  action: async (ctx) => {
    const { page, pageSize } = ctx.query;
    ctx.send(await listUsers(page, pageSize));
  },
});
```

このファイルの各 action に `ctx.query.page` / `ctx.query.pageSize`（すでに number）が付きます。単一ルートだけ別ページングにするならメソッド級 mount で上書きまたは追加。

ルート級 mount はファイル内**全メソッド**に効きます。公開 API と要ログインを同じ Router に詰めない——公開用にファイルを分けるか、メソッド級 mount / skip を使ってください。

## メソッド級 mount、docs、disabled

**メソッド級 mount** はそのルートだけ：入出力検証（query / body / params / response）、単 API の認証など。ルート級と重なるときはルート級のあとメソッド級です。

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
  docs: { summary: '用户列表' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

OpenAPI メタデータは [OpenAPI の生成](/ja/openapi/) · [Tags グループ分け](/ja/openapi/tags)。

パスパラメータ単体：

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

`params()` を掛けないと `ctx.request.params` はすべて文字列で、`"1"` と `1` を業務で混同しやすくなります。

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

QUERY リクエストには **`Content-Type` 必須**（RFC）で、無いとフレームワークは **400** です。URL 上の [クエリ文字列](/ja/web/query)（`query()` ミドルウェア）とは別物です。

同一路径で複数動詞（GET で検証、POST で受領など）を受けたいときは `customize`；標準の `get` / `post` を二重登録するより保守しやすく、Webhook やヘルスチェック兼プローブでよく使います：

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` はフレームワークがサポートする**全動詞**（`GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE` 含む）を同じパスで受け、mount / action を一度書けばよいときに使います：

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## パスの書き方

登録 uri では**リテラルセグメント**が `:param` より優先されるため `/users/count` は `/:id` に飲まれません。名前付きパラメータのキーは `params()` のフィールドと一致させます。uri は**文字列配列**も可で、同じ mount / action を複数パスに掛けられます（別名・新旧 URL 共存）。

```typescript
router.get(['/users', '/user'], {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

空配列 `[]` は何も登録しません。`disabled: true` ならグループ全体が登録されません。

| 書き方 | 意味 |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `/users/:id` | 名前付きパラメータ `id` |
| `['/users', '/user']` | 複数パスで同一 action |
| `/users/count` と `/users/:id` 共存 | リテラル優先；`:id` は `count` を取らない。順序に頼らず、静的セグメントは明示的に書く |

glob でディレクトリを掃くときは Router の export だけにし、余計なファイルがあると「登録されない」原因を追いにくくなります。

## 次のステップ

- [Web アプリケーション入口](/ja/web/)：WebApp とサイト全体の mount
- [クエリ文字列](/ja/web/query)：GET のフィルタとページング
- [パスパラメータ](/ja/web/params)、[リクエストボディ](/ja/web/body)