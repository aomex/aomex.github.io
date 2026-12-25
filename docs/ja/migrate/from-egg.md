---
outline: deep
---

# Egg から移行

[Egg](https://www.eggjs.org/) および同じ系統の規約型フレームワークは、ディレクトリの約束、`exports` で出す Controller、`config.*.js`、フレームワークが拡張するオブジェクトでアプリを組み立てます。aomex へ移すときは、先にこれらの名前を合わせられます。

| Egg | aomex |
| --- | --- |
| フレームワークのロード + 規約どおりの起動 | 明示的な `new WebApp` + `listen` |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts`（パスと処理関数を同じファイルに書く） |
| `config.middleware = ['a','b']` | `WebApp` または `Router` の `mount` 配列 |
| `ctx.service.user` | `import { services }` のあと `await services.user` |
| `ctx.body = …` | `ctx.send` |
| `app/schedule` | Console + [Cron](/ja/console/cron) |
| プラグインが `ctx` に能力を載せる | `@aomex/*` パッケージ、プロジェクトのミドルウェア、または Service |

先に [クイックインストール](/ja/starting/installation) で aomex のプロジェクトを作り、トップで `Hello World` が見え、Docker が動いていることを確認します。それから元の Egg プロジェクトを開き、先に `app/controller` のいちばん簡単な問い合わせ API を一つロックします。スキャフォールドは、Egg の規約どおりの起動の代わりに明示的なファイルを使っています。先に `src/web.ts` が上がることを確認してから、Controller を運んでください。リポジトリ全体の順番は [移行ガイドの概要](/ja/migrate/) を見てください。

## ディレクトリの対応

| Egg | aomex の目安 |
| --- | --- |
| `app.js` / フレームワークの起動 | `src/web.ts`、`src/cli.ts` |
| `config/config.default.js` | `WebApp` のオプション + [環境変数](/ja/core/env) + `.env` |
| `app/router.js` | 各 Router ファイルでパスを登録する |
| `app/controller/**` | `src/routers/**` |
| `app/service/**` | `src/services/**` |
| `app/middleware/**` | `src/middleware/**`。そのあと mount に載せる |
| `app/extend/context.js` | ミドルウェアが ctx にフィールドを載せる。サイト全体で必要なフィールドだけ、型の宣言を広げることを考える |
| `app/schedule/**` | Console のコマンド + [Cron](/ja/console/cron) |
| `agent.js` | バックグラウンドの仕事は Console か独立したプロセスへ |

## config のミドルウェア名簿を、明示的な入口に替える

Egg はフレームワークが設定を読み、自分で `listen` を呼ぶことは少ないです。

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

aomex は入口で明示的にアプリを作る必要があります。スキャフォールドの `src/web.ts` はすでに必須項目を書いてあります。必要ならリクエストボディの上限を足せます。たとえばサイト全体の JSON を `1mb` までにします。`src/web.ts` を開き、`new WebApp({ ... })` の中、`mount` のそばに `body` を足します（logger / language / proxyIP は消さない）。

```typescript
body: {
  payload: { maxSize: '1mb' },
},
```

対照用の最小の入口は次のとおりです。普段はやはりスキャフォールドのファイルを正とします。

```typescript
// 対照用だけ。普段はスキャフォールドが生成した src/web.ts を直す。
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:10]
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: { maxSize: '1mb' },
  },
  mount: [withRequestId, routers('./src/routers')],
});

app.listen(Number(process.env.PORT) || 3000);
```

スキャフォールドが実際に待ち受けるのは `configs.http_port` で、既定では環境変数 `PORT` を読み、なければ `3000` です。

| Egg の config | aomex |
| --- | --- |
| `exports.middleware` | `mount` 配列の順番。前にあるほど、先にリクエストに触れる |
| `exports.proxy` | `proxyIP`。ローカルは `detect` でよく、本番は `specify` に替える |
| `bodyParser.jsonLimit` | `body.payload.maxSize` |
| `exports.security.csrf` | 必要なときに [CSRF](/ja/web/security/csrf) を載せる |
| `exports.cors` | [CORS](/ja/web/middleware/cors)。スキャフォールドはたいていすでに載せている |
| `config.local.js` / `config.prod.js` | `.env` + `src/configs/`。[環境変数](/ja/core/env) を見てください |

リクエストボディが `maxSize` を超えると、クライアントは **413** を受け取り、action には入りません。フィールドの全体は [Web アプリのエントリ](/ja/web/) を見てください。直したあと `pnpm start` すると、トップはまだ `Hello World` のはずです。

## router.js と Controller を Router ファイルにまとめる

Egg でよくある書き方:

```javascript
// app/router.js
module.exports = (app) => {
  const { router, controller } = app;
  router.get('/users', controller.user.index);
  router.get('/users/:id', controller.user.show);
  router.post('/users', controller.user.create);
};
```

```javascript
// app/controller/user.js
exports.index = async (ctx) => {
  const page = Number(ctx.query.page) || 1;
  ctx.body = { page, items: await ctx.service.user.list(page) };
};

exports.show = async (ctx) => {
  const user = await ctx.service.user.find(ctx.params.id);
  if (!user) {
    ctx.throw(404, 'ユーザーが見つかりません');
  }
  ctx.body = user;
};

exports.create = async (ctx) => {
  const user = await ctx.service.user.create(ctx.request.body);
  ctx.status = 201;
  ctx.body = user;
};
```

aomex はパスと処理を同じファイルに書き、「router.js が controller を指す」表は持ちません。`routers('./src/routers')` がこれらのファイルを見つけます。

先にデータベースにつながらない版を書き、すぐ確かめられるようにします。あとでサービス層の節で Service に替えます。

`src/routers/user.router.ts` を新しく作ります。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send({
      page: ctx.query.page,
      items: [{ id: 1, name: 'Ada' }],
    });
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    if (ctx.params.id !== 1) {
      return ctx.throw(404, 'ユーザーが見つかりません');
    }
    ctx.send({ id: 1, name: 'Ada' });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { id: 1, username: ctx.body.username });
  },
});
```

Egg では `ctx.body` に代入すると応答が出ます。aomex では必ず `ctx.send` します。`ctx.body = …` とだけ書いても、古い習慣どおりには効きません。

自分で確かめる:

```bash
curl -i "http://localhost:3000/users?page=2"
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

それぞれ、`page: 2` 付きの一覧、ユーザーオブジェクト、404、422、201 が見えるはずです。

ファイル名は必ず `*.router.ts` にし、`export const router = new Router(...)` します。そうしないとディレクトリ走査で載らず、アクセスは 404 になります。[API ルート](/ja/web/router) を見てください。

## ミドルウェア名簿を mount 配列に替える

Egg:

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

exports.requestId = {
  enable: true,
};
```

aomex は順番を `mount` に書きます。あるグループの URL だけに効く処理は、サイト全体に詰め込まないでください。

先に requestId を作ります。`src/middleware/request-id.md.ts` を新しく作ります。

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

`src/web.ts` を開き、既存の `mount` で、`routers('./src/routers')` の前に `withRequestId` を足します。最小の対照:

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

`/admin` だけログインが必要なときは、[`@aomex/auth`](/ja/web/auth/) を使います。Egg の設定の `auth` という名前を、そのまま mount に書かないでください。スキャフォールドは既定で Bearer を付けます。作成時に「なし」を選んだ場合:

```bash
pnpm add @aomex/auth
```

curl しやすいように、先に開発トークンを使います。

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

Egg の `match` / `ignore` は、公開 Router と非公開 Router を分ける、またはミドルウェアに `.skip(...)` を付ける、に替えられます。skip はこのリクエストで実行するかどうかだけを変え、「ログイン済み」を型から外しません。requestId、監査のようなログイン以外のミドルウェアは、続けて普通のミドルウェアを使います。[ミドルウェア](/ja/core/middleware) を見てください。ストラテジーの説明は [認証](/ja/web/auth/) です。

## `ctx.service` をサービス層に替える

Egg の service は約束どおり `app/service` に置き、実行時に `ctx.service` へ載ります。

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

aomex には ctx に載った `service` プロパティはありません。明示的に `import { services }` する必要があります。

`src/services/user.service.ts` を新しく作ります。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async list(page: number) {
    return [{ id: 1, name: 'Ada', page }];
  }

  async find(id: number) {
    if (id === 1) {
      return { id, name: 'Ada' };
    }
    return null;
  }

  async create(input: { username: string }) {
    return { id: 1, ...input };
  }
}
```

`src/services/index.ts` を開き、元のキーを残して次を足します。

```typescript
user: () => import('./user.service.js'),
```

`src/routers/user.router.ts` を、サービス層経由の版にファイルごと替えます。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    const items = await services.user.list(ctx.query.page);
    ctx.send({ page: ctx.query.page, items });
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.find(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'ユーザーが見つかりません');
    }
    ctx.send(user);
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    const user = await services.user.create(ctx.body);
    ctx.send(201, user);
  },
});
```

前の節の curl をもう一度実行すると、結果は先ほどと同じはずです。外から `services.user` のメソッドを呼ぶときは、必ず `await` します。ライフサイクルは [サービス層](/ja/core/service) を見てください。続けて `ctx.service.user` と書くと、型エラーか実行時の失敗になります。自分で `new UserService()` して登録しないと、シャットダウン時にフレームワークはこのインスタンスを扱えません。

## 検証を Controller に書かない

Egg では controller で手書きするか、検証プラグインを使うことが多いです。

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

aomex は規則を mount に置き、失敗すると自動で 422 になります。前のルートファイルの `query()` / `params()` / `body()` がすでにこの書き方です。複数箇所で再利用するときは `src/schemas/*.schema.ts` に抜き出します。

```typescript
// src/schemas/user.schema.ts
import { rule, schema } from '@aomex/common';

export const listUsersSchema = schema({
  page: rule.int().min(1).default(1),
  keyword: rule.string().optional(),
});
```

ルートでは次のように替えます。

```typescript
mount: [query(listUsersSchema)],
```

[バリデータ](/ja/validators/) · [schema](/ja/validators/schema) を見てください。

## 応答とエラーの対応

| Egg | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)` |
| `ctx.throw(404)` | `ctx.throw(404, '…')` |
| `ctx.redirect` | `ctx.redirect` |
| 揃ったエラーミドルウェア | [formatError](/ja/web/errors) |

スキャフォールドの `src/web.ts` は、たいていすでに formatError を載せています。それがあると、`ctx.throw` の外向けの本文は JSON になります。

## プラグイン、拡張、定期タスク

| Egg | aomex |
| --- | --- |
| プラグインが能力を `ctx` / `app` に載せる | `@aomex/*`、プロジェクトのミドルウェア、または Service |
| `app/extend/helper.js` | 普通のユーティリティ関数。直接 `import` し、ctx に載せる必要はない |
| `app/extend/context.js` | 優先してミドルウェアで ctx にフィールドを載せる |
| `app/schedule` | [Cron](/ja/console/cron) を Console に載せる |
| `egg-scripts` / クラスタ | [マルチプロセスとスケール](/ja/advanced/cluster) |

コマンドと HTTP は同じ `services` を共有できます。マイグレーションスクリプトやキャッシュの洗いは [Console のコマンド](/ja/console/) にすると向いています。HTTP を移し終えたら、別のターミナルで `pnpm aomex hello` を実行し、コマンドの入口が使えるか確認してください。ほかのフレームワークの対照は [移行ガイドの概要](/ja/migrate/) を見てください。
