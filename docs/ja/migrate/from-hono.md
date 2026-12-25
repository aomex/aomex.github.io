---
outline: deep
---

# Hono から移行

[Hono](https://hono.dev/) のルートはチェーンで書け、処理関数の中では `c.json` / `c.req` でリクエストを読み書きします。aomex へ移すときは、先にこれらの名前を合わせられます。

| Hono | aomex |
| --- | --- |
| `new Hono()` + アダプタ `serve` | `new WebApp` + `listen`（Node プロセスの中で動く） |
| `app.get(path, handler)` | `Router` + `action` |
| `c.json` / `c.text` | `ctx.send` |
| `c.req.query` / `param` / `json` | mount 上の `query` / `params` / `body`。そのあと `ctx.*` を読む |
| `c.set` / `c.get` | ミドルウェアがフィールドを ctx に載せる |
| `app.route('/api', sub)` | 複数の `Router({ prefix })`、またはディレクトリ下の複数ファイル |
| Zod の検証ミドルウェア | `rule` + `query()` / `body()` |

aomex は Node.js 向けです。スキャフォールドとフレームワークは、どちらも Node `>=26.13.0` を要求します。Node プロセスの中で動き、Cloudflare Workers、Deno Deploy、`Bun.serve` のようなエッジランタイムとは合いません。いまの Hono アプリがエッジで動いているなら、移すことはランタイムとデプロイの替えに等しいです。先にサーバーで Node が動くことを確認し、それからルートを運んでください。

ターミナルで `node -v` を実行し、手元が Node.js `>=26.13.0` であることを確認します。それから [クイックインストール](/ja/starting/installation) で aomex のプロジェクトを作り、トップで `Hello World` が見え、Docker が動いていることを確認します。古い Hono サービスは Node 上でデプロイする準備をしてください。エッジランタイムに残す必要があるなら、このページの手順はそのままでは置けません。スキャフォールドはすでに `src/web.ts` の必須項目を書いてあります。リポジトリ全体の順番は [移行ガイドの概要](/ja/migrate/) を見てください。

## 先に Node であることを確認し、WebApp でサービスを上げる

Hono を Node 上で動かすときによくある書き方:

```typescript
import { Hono } from 'hono';
import { serve } from '@hono/node-server';

const app = new Hono();
app.get('/health', (c) => {
  return c.json({ ok: true });
});

serve({ fetch: app.fetch, port: 3000 });
```

エッジ環境では `export default app` とし、`fetch` をプラットフォームに渡すことがあります。aomex はプロセスの中で `listen` します。

```typescript
// 対照用だけ。普段はスキャフォールドが生成した src/web.ts を直す。
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:5]
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Hono | aomex |
| --- | --- |
| `app.fetch` をランタイムに渡す | `app.listen(port)`、またはスキャフォールドの `app.http(...).listen(...)` |
| logger は必須ではない | 必須の [`Logger`](/ja/core/logger) |
| ミドルウェア `app.use('*', …)` | `WebApp` の `mount` |
| プロキシを信じるか（ランタイムによる） | `proxyIP` |

`pnpm start` のあと、ターミナルに `HTTP server is listening` が出て、ブラウザでトップを開くと `Hello World` です。[Web アプリのエントリ](/ja/web/) を見てください。Node のバージョンが `26.13.0` より低いと、スキャフォールドや依存のインストールが失敗します。まだエッジのやり方で `export default` し、`listen` しないと、手元に待ち受けポートは現れません。

## チェーンのルートを Router ファイルにまとめる

Hono:

```typescript
const app = new Hono().basePath('/api');

app.get('/users', (c) => {
  return c.json([{ id: 1, name: 'Ada' }]);
});

app.get('/users/:id', (c) => {
  return c.json({ id: c.req.param('id') });
});

app.post('/users', async (c) => {
  const body = await c.req.json<{ username: string }>();
  return c.json(body, 201);
});
```

aomex はファイルで分けます。パスパラメータとリクエストボディは mount に置きます。処理関数は必ず `ctx.send` し、データだけ `return` しても応答は出ません。

`src/routers/user.router.ts` を新しく作ります。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/api/users' });

router.get('/', {
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});

router.get('/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { username: ctx.body.username });
  },
});
```

自分で確かめる（接頭辞は `/api/users` であることに注意）:

```bash
curl -i http://localhost:3000/api/users
curl -i http://localhost:3000/api/users/1
curl -i http://localhost:3000/api/users/abc
curl -i -X POST http://localhost:3000/api/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

`/api/users/1` の `id` はすでに number、`abc` は 422、正当な POST は 201 です。

| Hono | aomex |
| --- | --- |
| `.basePath('/api')` | `Router({ prefix: '/api/…' })`、または各ファイルが自分で接頭辞を書く |
| `app.route('/users', usersApp)` | 独立した Router ファイル + それぞれの prefix |
| チェーンの `.get().post()` で同じパス | `router.get` / `router.post` をそれぞれ書く |
| 処理関数の `return c.json(...)` | `ctx.send(...)` |

[API ルート](/ja/web/router) を見てください。

## `c.set` を、ctx に載せるフィールドに替える

Hono:

```typescript
app.use('*', async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  await next();
});

app.get('/debug', (c) => {
  return c.json({ requestId: c.get('requestId') });
});
```

aomex はフィールド名を使い、文字列キーの `get` / `set` は使いません。ctx にフィールドを載せるときはジェネリクスを書き、後ろの action が補完できるようにします。

`src/middleware/request-id.md.ts` を新しく作ります。

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID(); // [!code focus:3]
  await next();
});
```

`src/web.ts` を開き、`routers('./src/routers')` の前に `withRequestId` を足します。

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:3]
    routers('./src/routers'),
  ],
});
```

普段は、スキャフォールドがすでに持っている `mount` 配列にこの項目を差し込み、CORS やエラー形式などは消さないでください。サイト全体で ctx を広げたときは、`declare module '@aomex/web'` を残します。[Web アプリのエントリ](/ja/web/) · [ミドルウェア](/ja/core/middleware) を見てください。

それからデバッグ用のルートを一本足し、フィールドが読めるか確認できます。`src/routers/debug.router.ts` を新しく作ります。

```typescript
// src/routers/debug.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

エディタが `ctx.requestId` を知らないときは、先に `src/web.ts` がこのミドルウェアを載せているか、`declare module` が残っているかを確認してください。それから:

```bash
curl -i http://localhost:3000/debug
```

`requestId` 付きの JSON が返るはずです。

`app.use('/admin/*', authMiddleware)` は `Router({ prefix: '/admin', mount: […] })` に対応し、長いパスのパターンを保守するより分かりやすいです。Hono 専用のミドルウェアは、コンテキストオブジェクトが同じではないので、aomex の `mount` に直接は置けません。

## 手書きの query や Zod をバリデータに替える

Hono ではよく手書きするか、`@hono/zod-validator` を載せます。

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

ユーザー一覧を、検証付きに替えます。別に `src/routers/users-page.router.ts` を作るか、prefix `/users` の一覧ルートを別ファイルに置き、前の `/api/users` の例と混ざらないようにします。下は `/users` を使います。

```typescript
// src/routers/users-page.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, keyword: ctx.query.keyword, items: [] });
  },
});
```

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i 'http://localhost:3000/users?page=abc'
```

| Hono | aomex |
| --- | --- |
| `c.req.query('page')` | `query({ page: rule… })`。そのあと `ctx.query.page` を読む |
| `c.req.param('id')` | `params({ id: rule… })`。そのあと `ctx.params.id` を読む |
| `await c.req.json()` | `body({ … })`。そのあと `ctx.body` を読む（フレームワークが解析と検証を受け持つ） |
| `zValidator('json', schema)` | `body(schema)` または `body({ … })` |

[クエリ文字列](/ja/web/query) · [リクエストボディ](/ja/web/body) · [バリデータ](/ja/validators/) を見てください。

## 応答とエラーの書き方

| Hono | aomex |
| --- | --- |
| `c.json(data)` | `ctx.send(data)` |
| `c.json(data, 201)` | `ctx.send(201, data)` |
| `c.body(null, 204)` | `ctx.send(204)` |
| `c.text('…', 404)` | `ctx.throw(404, '…')` |
| `c.notFound()` | `ctx.throw(404, '…')`、またはマッチしないルートはフレームワークに任せる |
| `c.redirect('/x')` | `ctx.redirect('/x')` |

id でユーザーを取る処理を、確かめられる版にします。`src/routers/users-page.router.ts` に置いても構いません。

```typescript
import { params, query, Router } from '@aomex/web';
import { rule } from '@aomex/common';

const findUser = async (id: number) => {
  if (id === 1) {
    return { id: 1, name: 'Ada' };
  }
  return null;
};

router.get('/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'ユーザーが見つかりません');
    }
    ctx.send(user);
  },
});
```

```bash
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
```

それぞれ 200、404、422 になるはずです。揃ったエラー JSON は [エラー形式](/ja/web/errors) を見てください。スキャフォールドの `src/web.ts` は、たいていすでに formatError を載せています。

## ログイン、CORS、レート制限

ログインの検査は [`@aomex/auth`](/ja/web/auth/) を使います。Hono で自前の bearer や `c.set('user')` の一式を、そのまま mount に運ばないでください。スキャフォールドは既定で Bearer を付けます。作成時に「なし」を選んだ場合:

```bash
pnpm add @aomex/auth
```

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        if (token !== 'dev-token') {
          return false;
        }
        return { id: 1, name: 'Ada' };
      },
    }),
  },
});
```

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  prefix: '/admin', // [!code focus:3]
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});
```

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
```

CORS は [CORS](/ja/web/middleware/cors)、レート制限は [リクエストのレート制限](/ja/web/security/rate-limit) を見てください。

## 業務をサービス層に置く

Hono ではモジュールのトップレベルでクライアントを作ることが多いです。aomex に移したあとは、[サービス層](/ja/core/service) にまとめ、Console / Cron が共有できるようにすることを勧めます。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

`src/services/index.ts` の `combineServices` に登録します。

```typescript
user: () => import('./user.service.js'),
```

ルートでは:

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

前にすでに `/users` の一覧ルートを作っているなら、action を `services.user.findAll()` の呼び出しに替えるだけでよく、衝突する `GET /users` をもう一枚作る必要はありません。

## JSX、RPC、クライアント

| Hono の能力 | aomex では |
| --- | --- |
| JSX で HTML を出す | API は JSON。ページは独立したフロントに任せる |
| `hc` の RPC クライアント | OpenAPI からクライアントを生成するか、fetch を手書きする。[OpenAPI を生成](/ja/openapi/) を見てください |
| エッジの Streams 特化 | Node 環境で改めて判断する。サーバー送信は [SSE](/ja/web/sse) を見てください |

先に JSON の API を移し終えてから、ページ層を別のランタイムに残すかを決めてください。ほかのフレームワークの対照は [移行ガイドの概要](/ja/migrate/) を見てください。
