---
outline: deep
---

# Fastify から移行

[Fastify](https://fastify.dev/) は、プラグインのカプセル化、JSON Schema による検証、フックによるリクエストのライフサイクルを重視します。aomex へ移すときは、先にこれらの名前を合わせられます。

| Fastify | aomex |
| --- | --- |
| `fastify.get` / `route` | `Router` + `action` + `ctx.send` |
| ルート上の `schema.querystring` / `body` | mount 上の `query()` / `body()` + `rule` |
| `preHandler` / `onRequest` | 同じ層、または外側の `mount` ミドルウェア |
| `fastify-plugin` + `decorate` | ミドルウェアで ctx に載せるか、[サービス層](/ja/core/service) に置く |
| `setErrorHandler` | [formatError](/ja/web/errors) |
| `register` のプラグイン木 | `WebApp` の `mount` の順番 + ルートディレクトリ |

先に [クイックインストール](/ja/starting/installation) で aomex のプロジェクトを作り、トップで `Hello World` が見え、Docker が動いていることを確認します。リポジトリ全体の順番は [移行ガイドの概要](/ja/migrate/) を見てください。それから元の Fastify プロジェクトを開き、先に schema 付きの GET を一本選びます。スキャフォールドはすでに `src/web.ts` を書いてあります。移すときは先にルートファイルを足し、`mount` の末尾がまだ `routers('./src/routers')` であることを確認してください。

## アプリの入口を WebApp に合わせる

Fastify:

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

aomex は [`Logger`](/ja/core/logger) のインスタンスを渡す必要があります。スキャフォールドはすでに `src/services/logger.service.ts` を生成しています。下は対照用だけで、スキャフォールドのファイルを上書きしないでください。

```typescript
// 対照用だけ。普段はスキャフォールドが生成した src/web.ts を直す。
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:7]
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify | aomex |
| --- | --- |
| 組み込みの `logger: true` | 必須の Logger インスタンス（スキャフォールドが生成済み） |
| `trustProxy` | `proxyIP`。ローカルは `detect` でよく、本番は `specify` に替える |
| `register(plugin)` | `mount` のミドルウェアまたは `routers`。再利用する能力は `@aomex/*` パッケージかローカルのミドルウェアに替える |
| `register` 時の `prefix` | `Router({ prefix })` |
| `close` フック | アプリのシャットダウン + Service の解放 |

`pnpm start` のあと、トップはまだ `Hello World` です。[Web アプリのエントリ](/ja/web/) を見てください。

## ルートを Router ファイルにし、明示的に send する

Fastify は戻り値を直接返すことも、`route` オブジェクトも使えます。

```typescript
app.get('/users', async () => {
  return [{ id: 1, name: 'Ada' }];
});

app.route({
  method: 'POST',
  url: '/users',
  schema: {
    body: {
      type: 'object',
      required: ['username'],
      properties: {
        username: { type: 'string', minLength: 2 },
      },
    },
  },
  handler: async (req, reply) => {
    reply.code(201);
    return req.body;
  },
});
```

aomex は戻り値を自動では応答ボディにせず、必ず `ctx.send` します。検証は mount に書きます。

`src/routers/user.router.ts` を新しく作ります。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});

router.post('/', { // [!code focus:11]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      email: rule.email().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});
```

自分で確かめる:

```bash
curl -i http://localhost:3000/users
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a"}'
```

前の二本は成功するはずで、ユーザー名が短すぎると 422 です。

| Fastify | aomex |
| --- | --- |
| `return data` / `reply.send(data)` | `ctx.send(data)` |
| `reply.code(201).send(data)` | `ctx.send(201, data)` |
| 同じパスに複数のメソッドを登録 | `router.get` / `router.post` をそれぞれ書く |
| ルートを包む plugin | 一つの `src/routers/*.router.ts` ファイル |

action の中で配列だけ `return` すると、クライアントは JSON を受け取れません。[API ルート](/ja/web/router) を見てください。

## JSON Schema をバリデータに替える

Fastify は JSON Schema で実行時の検証をし、TypeScript の型はよくインターフェイスをもう一枚書く必要があります。aomex の `rule` は検査と型の推論を同時に受け持ち、OpenAPI にも参加します。

Fastify のクエリ文字列:

```typescript
app.get('/users', {
  schema: {
    querystring: {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1, default: 1 },
        size: { type: 'integer', minimum: 5, maximum: 50, default: 10 },
      },
    },
  },
  handler: async (req) => {
    return { page: req.query.page, items: [] };
  },
});
```

`src/routers/user.router.ts` の `GET /` を次に替えます。

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

router.get('/', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(5).max(50).default(10),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, size, keyword } = ctx.query;
    ctx.send({ page, size, keyword, items: [] });
  },
});
```

```bash
curl -i 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=abc'
```

正当なリクエストでは `page`、`size` はすでに number、`page=abc` は 422 です。

| JSON Schema | aomex の `rule` |
| --- | --- |
| `type: 'integer'` | `rule.int()` |
| `type: 'number'` | `rule.number()` |
| `type: 'string', format: 'email'` | `rule.email()` |
| `minLength` / `maxLength` | `.length({ min, max })` |
| `minimum` / `maximum` | `.min` / `.max` |
| `default` | `.default(…)` |
| 省略できる属性 | `.optional()` |
| `type: 'object', properties` | `rule.object({ … })` または `schema({ … })` |
| `type: 'array'` | `rule.array(…)`。ルートが配列の本文は [リクエストボディ](/ja/web/body) を見てください |
| `oneOf` / `anyOf` | `rule.oneOf` / `rule.anyOf` |

再利用するフィールド表は `src/schemas/*.schema.ts` に置きます。[バリデータ](/ja/validators/) · [schema](/ja/validators/schema) を見てください。

パスパラメータ:

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

ファイル先頭に `params` の import を足すことを忘れないでください。`/users/1` は `{"id":1}` を返すはずです。

Fastify の `schema.response` は [response()](/ja/web/response) に対応します。`ctx.send` を縛り、OpenAPI に書き込みますが、代わりに本当の応答を送りはしません。

## フックを mount に替える

| Fastify のフック | aomex ではどうするか |
| --- | --- |
| `onRequest` | `WebApp` または Router の mount で、前寄りのミドルウェア |
| `preParsing` / `preValidation` | 普通は `body()` / `query()` をそのまま使い、もう一層に分けなくてよい |
| `preHandler`（認証、ユーザーを載せる） | ルートまたは Router の `mount` |
| `preSerialization` / `onSend` | ミドルウェアの `await next()` のあと、または envelope |
| `onResponse` | アクセスログなど。[アクセスログ](/ja/web/middleware/access-log) を見てください |
| `onError` / `setErrorHandler` | [formatError](/ja/web/errors) |

`preHandler` でログインを検査するときは、[`@aomex/auth`](/ja/web/auth/) を使います。`authorization` ヘッダを読む処理を手書きしないでください。スキャフォールドは既定で Bearer を付けます。作成時に「なし」を選んだ場合:

```bash
pnpm add @aomex/auth
```

すぐ確かめられるように、先に開発トークンを使います。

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

それぞれ 401 と 200 になるはずです。ストラテジーの詳細は [認証](/ja/web/auth/) · [Bearer ストラテジー](/ja/web/auth/auth-bearer-strategy) を見てください。

## decorate を ctx かサービス層に載せ替える

Fastify:

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

今回のリクエストに関係するフィールドは、ミドルウェアで ctx に載せます。ログイン状態は前の節の `@aomex/auth` を使います。プロセス単位のクライアント（データベース、Redis）は [サービス層](/ja/core/service) に置くか、スキャフォールドがすでに生成した `cache` / `prisma` を使います。

リクエスト番号の例。`src/middleware/request-id.md.ts` を新しく作ります。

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

それから `src/web.ts` の `mount` で、`routers(...)` の前に `withRequestId` を足します。サイト全体に載せたあと、ファイル末尾の `declare module '@aomex/web'` を残してください。

`fastify-plugin` で包んだ再利用できる能力は、プロジェクト内の `src/middleware` にするか、独立したパッケージにしてミドルウェア関数をエクスポートし、`mount` で呼びます。Fastify の `register` の包み方を残す必要はありません。Fastify のプラグインも、そのまま aomex の `mount` には置けません。

## 応答とエラーの書き方

| Fastify | aomex |
| --- | --- |
| `return data` | `ctx.send(data)` |
| `reply.send(data)` | `ctx.send(data)` |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')` |
| `reply.redirect('/x')` | `ctx.redirect('/x')` |
| `setErrorHandler` | `formatError` |
| 検証エラーの既定の形 | フレームワークが 422 を返す。外向けの封筒は formatError と language |

id でユーザーを取る処理を、確かめられる版にします。下の内容を `src/routers/user.router.ts` にまとめます。

```typescript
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

それぞれ 200、404、422 になるはずです。

## 静的リソース、レート制限、圧縮

| Fastify の生態 | aomex |
| --- | --- |
| `@fastify/static` | [静的ファイル](/ja/web/middleware/serve-static) |
| `@fastify/cors` | [CORS](/ja/web/middleware/cors) |
| `@fastify/rate-limit` | [リクエストのレート制限](/ja/web/security/rate-limit) |
| `@fastify/compress` | [圧縮](/ja/web/middleware/compress) |
| `@fastify/swagger` | [OpenAPI を生成](/ja/openapi/) + ドキュメント UI のパッケージ |

`WebApp` の `mount` に載せるときは、CORS とログを前に、`routers` を後ろに置きます。本番の IP ごとのレート制限と圧縮は、普通 Node プロセスより Nginx を優先します。検証規則は [バリデータ](/ja/validators/) を見てください。ほかのフレームワークの対照は [移行ガイドの概要](/ja/migrate/) を見てください。
