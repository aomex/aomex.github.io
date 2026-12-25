---
outline: deep
---

# Koa から移行

[Koa](https://koajs.com/) はオニオン型のミドルウェアと `ctx` で HTTP を扱います。すでに `await next()` に慣れていれば、ミドルウェアの層は見覚えがあるはずです。aomex へ移すときは、応答を `ctx.send` に替えます。検証はルートの mount に置きます。ctx にフィールドを載せるときはジェネリクスを書きます。ルートは `routers('./src/routers')` でファイル単位に載せ、手書きの `app.use(router.routes())` の名簿の代わりにします。

先に [クイックインストール](/ja/starting/installation) で aomex のプロジェクトを作り、トップが `Hello World` であること、Docker が動いていることを確認します。それから元の Koa プロジェクトを開き、先にログイン不要の GET を一本選びます。スキャフォールドはすでに `src/web.ts` の logger、language、proxyIP を書いてあるので、先に消さないでください。リポジトリ全体の順番は [移行ガイドの概要](/ja/migrate/) を見てください。

## アプリの入口を WebApp に合わせる

Koa:

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

aomex のスキャフォールドが生成した `src/web.ts` には、下の必須項目がすでに入っています。移すときは、先に `mount` の末尾に `routers('./src/routers')` があることを確認してください。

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

| Koa | aomex | 説明 |
| --- | --- | --- |
| `app.proxy = true` | `proxyIP` | `detect` はローカル向き。本番はリバースプロキシの層数に合わせて `specify` にし、`header` と `hops` を書く |
| `koa-bodyparser` / `koa-body` | ルート上の [body()](/ja/web/body) | API ごとに宣言する。サイト全体の上限は `body.payload.maxSize` |
| `app.on('error', …)` | 未処理のエラーは既定で `logger` に出る | 外向けのエラー JSON を変えるのは [formatError](/ja/web/errors)。error イベントだけで応答ボディを変えない |
| SIGTERM を自分で扱う | アプリのシャットダウンの流れ | [Web アプリのエントリ](/ja/web/) を見てください |

`language` が司るのは検証失敗などのフレームワークの案内で、業務の多言語は [業務の国際化](/ja/advanced/i18n) を見てください。`pnpm start` のあと、トップがまだ `Hello World` なら、入口はまだ上がります。

## `@koa/router` を Router ファイルにまとめる

`@koa/router`:

```typescript
import Router from '@koa/router';

const router = new Router({ prefix: '/users' });

router.get('/', async (ctx) => {
  ctx.body = [{ id: 1, name: 'Ada' }];
});

router.get('/:id', async (ctx) => {
  ctx.body = { id: ctx.params.id };
});

app.use(router.routes()).use(router.allowedMethods());
```

aomex では各ファイルが一つの `Router` をエクスポートし、応答は必ず `ctx.send` します。パスパラメータは先に `params()` で検査します。

`src/routers/user.router.ts` を新しく作ります。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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
```

`src/web.ts` に次があることを確認します。

```typescript
mount: [routers('./src/routers')],
```

自分で確かめる:

```bash
curl -i http://localhost:3000/users
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/abc
```

前の二本は 200 の JSON、`/users/abc` は 422 になるはずです。

| `@koa/router` | aomex |
| --- | --- |
| `prefix` オプション | `Router({ prefix })` |
| `router.use(middleware)` | `Router({ mount: [...] })` |
| 一本の `router.get(path, mw1, mw2, handler)` | オブジェクト形式: `mount: [mw1, mw2]` + `action` |
| `allowedMethods()` | 許されないメソッドはフレームワークが扱う。もう一層載せる必要はない |
| 複数の `app.use(a.routes())` | ディレクトリ走査。テスト時は `routers([a, b])` |

`ctx.body = …` とだけ書いても、aomex は Koa の習慣どおりには応答を送りません。一律 `ctx.send` / `ctx.throw` / `ctx.redirect` に替えてください。細則は [API ルート](/ja/web/router) を見てください。

## ミドルウェアの署名は似ているが、型は宣言する

署名はまだ `(ctx, next)` で、`await next()` を忘れないでください。Koa とのいちばん大きな違いは、ctx に代入するだけでジェネリクスを書かないと、実行時にはこのフィールドがあるのに、TypeScript はまだ存在しないものとして扱うことです。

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

| Koa | aomex |
| --- | --- |
| `app.use(...)` | `WebApp` の `mount` |
| `router.use(...)` | `Router({ mount: [...] })` |
| `router.get(path, mw, handler)` | そのルートオブジェクトの `mount` + `action` |

`src/web.ts` を開き、`routers('./src/routers')` の前に `withRequestId` を足し、import を補います。スキャフォールドがすでに持っている項目は消さないでください。最小の対照:

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:4]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

サイト全体の mount が ctx にフィールドを載せたときは、`src/web.ts` に `declare module '@aomex/web'` を残してください。[Web アプリのエントリ](/ja/web/) を見てください。ミドルウェアの専用ページ: [ミドルウェア](/ja/core/middleware)。

「ヘッダを読むだけ、ログを書く、応答ボディは変えない」Koa ミドルウェアがすでにあるなら、移すときはたいてい二箇所を替えます。フィールドの読みを `ctx.request.headers` に替え、aomex のミドルウェアとしてエクスポートします。本当に手間がかかるのは、action に散らばった検証を `rule` にまとめることです。Koa のミドルウェアはそのまま aomex の `mount` には入れられません。公式の CORS、圧縮、Helmet、レート制限は、対応する `@aomex/*` パッケージを使ってください。

## パラメータを action の中で解析しない

Koa でよくある書き方:

```typescript
router.get('/', async (ctx) => {
  const page = Number(ctx.query.page) || 1;
  ctx.body = { page, items: [] };
});

router.post('/', async (ctx) => {
  const body = ctx.request.body as { username?: string };
  if (!body.username || body.username.length < 2) {
    ctx.throw(400, 'username invalid');
  }
  ctx.body = { username: body.username };
  ctx.status = 201;
});
```

mount 上のバリデータに替えます。`src/routers/user.router.ts` の一覧と作成を次のように変えます。

```typescript
// これらの import を src/routers/user.router.ts に足す
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

router.get('/', { // [!code focus:12]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, keyword } = ctx.query;
    ctx.send({ page, keyword, items: [] });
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

自分で確かめる:

```bash
curl -i "http://localhost:3000/users?page=2"
curl -i "http://localhost:3000/users?page=0"
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

`default(1)` により、page を送らなくても型のうえでは必須の number のままです。`query()` を載せていないときは、広い `ctx.request.query` しかなく、信頼できる入力としては使わないでください。`page=0` は 422 になるはずです。クエリ文字列は [クエリ文字列](/ja/web/query)、JSON / フォームは [リクエストボディ](/ja/web/body)、`:id` は [パスパラメータ](/ja/web/params)、アップロードは [ファイルアップロード](/ja/web/attach)、再利用するフィールド表は [schema](/ja/validators/schema) を見てください。

## 応答とエラーの対応

| Koa | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)` |
| `ctx.status = 204` | `ctx.send(204)` |
| `ctx.throw(404, 'msg')` | `ctx.throw(404, 'msg')`（そのまま） |
| `ctx.redirect('/x')` | `ctx.redirect('/x')` |
| `ctx.set('X-Foo', '1')` | `ctx.response.setHeader(...)` を使う（エディタの型ヒントを正とする） |
| `app.on('error')` の中で JSON を組み立てる | 優先は [formatError](/ja/web/errors) |

id でユーザーを取る処理を、貼れる版にします。下の内容を `src/routers/user.router.ts` にまとめ、元の `GET /:id` を置き換えます。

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

それぞれ 200、404、422 になるはずです。成功時のボディの形をドキュメントに入れるときは [response()](/ja/web/response) を使います。サイト全体を `{ code, data }` で包むときは [envelope](/ja/web/envelope) です。

## ログインを `@aomex/auth` に載せ替える

Koa の `koa-session` や自前の JWT ミドルウェアは、[`@aomex/auth`](/ja/web/auth/)（Bearer / Session / JWT / API Key）に対応します。スキャフォールドは既定で Bearer を付けます。作成時に「なし」を選んだ場合:

```bash
pnpm add @aomex/auth
```

すぐ確かめるため、下は先に開発トークン `dev-token` を認めます。ユーザー表につないだら `onLoaded` を替えます。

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

それぞれ 401 と 200 になるはずです。ストラテジーの詳細は [認証](/ja/web/auth/) を見てください。

## データベースの呼び出しをサービス層にまとめる

Koa のプロジェクトは、データのアクセスをルートファイルや `ctx.state` に直接書くことが多いです。aomex に移したあとは Service にまとめ、`combineServices` で登録することを勧めます。そうすれば Console / Cron も同じメソッドを呼べます。

先にデータベースにつながない例を置き、動かせるようにします。`src/services/user.service.ts` を新しく作ります。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

`src/services/index.ts` を開き、既存の `combineServices({ ... })` に一行足します（元のキーは残し、`passport` などは消さない）。

```typescript
user: () => import('./user.service.js'),
```

それからルートを直します。

```typescript
// src/routers/user.router.ts の GET /
import { services } from '@/services';

router.get('/', {
  action: async (ctx) => { // [!code focus:4]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

ブラウザでもう一度 `/users` を開くと、ユーザーの配列が見えるはずです。[サービス層](/ja/core/service) を見てください。自分で `new UserService()` して登録しないと、シャットダウン時にフレームワークはこのインスタンスを扱えません。本番のコードの遅延ロードの工場は、`() => import('./user.service.js')` この書き方のままにしてください。ほかのフレームワークの対照は [移行ガイドの概要](/ja/migrate/) を見てください。
