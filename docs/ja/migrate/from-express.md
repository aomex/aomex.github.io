---
outline: deep
---

# Express から移行

[Express](https://expressjs.com/) はよく使われる Node.js の HTTP フレームワークです。`app.get` でパスを登録し、`(req, res, next)` の中でリクエストを読み、応答を書きます。このページはその書き方を aomex に合わせます。入口は `WebApp` に替え、ルートは `Router` ファイルに分け、検証は mount に置き、応答は `ctx.send` です。データベースや料金計算などの業務関数は、たいてい action の中でそのまま呼べるか、[サービス層](/ja/core/service) にまとめられます。

リポジトリ全体の順番は [移行ガイドの概要](/ja/migrate/) を見てください。

先に [クイックインストール](/ja/starting/installation) で aomex のプロジェクトを作り、`http://localhost:3000` で `Hello World` が見えること、Docker が動いていることを確認します。それから元の Express プロジェクトを開き、いちばん簡単な GET を一本、最初の切り口にします。スキャフォールドはすでに `src/web.ts` の logger、language、proxyIP を書いてあります。移している間は、この三項目を先に消さないでください。一つ欠けると TypeScript がエラーを出し、サービスも上がりません。

## アプリの入口を WebApp に合わせる

Express のよくある書き方は、`app` を作り、グローバルなミドルウェアを載せ、`listen` することです。

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

aomex では `new WebApp` を使います。**logger、language、proxyIP の三つは必須**です。ルートは `mount` で載せ、あちこちで `app.use('/users', userRouter)` を呼ぶのではありません。

スキャフォールドが生成した `src/web.ts` を開くと、次のような構造が見えます（ミドルウェアの数は作成時の選択肢によります）。ルートを移すときは、先に最後にこの項目があることを確認してください。

```typescript
mount: [routers('./src/routers')],
```

下は対照用の最小の入口で、三つの必須項目が見えやすいようにしています。スキャフォールドのファイルはこれより充実しているので、普段はスキャフォールドのファイルを正とし、すでに載っている CORS やエラー形式などのミドルウェアを、ファイルごと上書きしないでください。

```typescript
// 対照用だけ。普段はスキャフォールドが生成した src/web.ts を直し、このファイルで上書きしない。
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

| Express | aomex | 説明 |
| --- | --- | --- |
| `express.json()` | ルート上の [body()](/ja/web/body) | API ごとに宣言して解析する。サイト全体のサイズ上限は `WebApp` の `body.payload.maxSize` |
| `app.set('trust proxy', …)` | `proxyIP` | `ctx.request.ip` を決める。ローカルは `detect` でよい。本番はリバースプロキシの層数に合わせて `specify` にする |
| `morgan` / 自前のアクセスログ | [アクセスログ](/ja/web/middleware/access-log) | `mount` に載せ、順番は `routers` の前 |
| プロセスが SIGTERM を受けて自分で後始末 | アプリのシャットダウン + サービスの解放 | [Web アプリのエントリ](/ja/web/) · [サービス層](/ja/core/service) を見てください |

`language` が司るのは検証失敗などのフレームワークの案内文で、ページ上の業務の多言語は [業務の国際化](/ja/advanced/i18n) を見てください。`proxyIP: { mode: 'detect' }` はローカル向きです。本番で前に Nginx があるのに detect のままだと、クライアントが転送ヘッダを偽装でき、ログとリスク管理の IP が正しくなりません。本番の書き方は [Web アプリのエントリ](/ja/web/) を見てください。`pnpm start` を動かしたまま、ブラウザでまだトップの `Hello World` が開けるなら、入口は壊れていません。

## GET を一本、Router ファイルに書く

Express は処理関数を直接 `app` に載せることも、`express.Router()` に分けることもできます。

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

aomex の約束は、ドメイン一つに `*.router.ts` ファイル一つで、`router` という名前の Router をエクスポートすることです。`routers('./src/routers')` がこのディレクトリを走査します。ファイル名が違う、または Router をエクスポートしていないと、このパスは現れません。

`src/routers/user.router.ts` を新しく作り、貼ります。

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});
```

`prefix: '/users'` は Express の `app.use('/users', users)` に当たります。ファイルの `'/'` の最終パスは `/users` です。

`pnpm start` が動いていれば、保存したあとでたいてい再読み込みされます。ブラウザで [http://localhost:3000/users](http://localhost:3000/users) を開くと、次が見えるはずです。

```json
[{ "id": 1, "name": "Ada" }]
```

次でも確かめられます。

```bash
curl -i http://localhost:3000/users
```

| Express | aomex |
| --- | --- |
| `Router({ mergeParams: true })` | パスパラメータはこのルートの `params()` で宣言する |
| `router.route('/x').get().post()` | `router.get` / `router.post` をそれぞれ書く |
| `app.use('/v1', v1Router)` | `new Router({ prefix: '/v1' })`、または接頭辞付きのファイルを複数 |
| 404 の受け皿ミドルウェア | マッチしないパスはフレームワークが扱う。業務上「このデータが見つからない」は `ctx.throw(404, '…')` |

`export const users = new Router()` と書くと走査では見つからず、`/users` にアクセスすると 404 になります。`ctx.send` を書き忘れると、クライアントは JSON を受け取れません。メソッド単位とルート単位の mount、ドキュメントのフィールド、あるルートを一時的に閉じることは [API ルート](/ja/web/router) を見てください。

## リクエストのフィールドは ctx のどちら側か

ミドルウェアやログを移すときは、この表でフィールドを探してください。

| Express | aomex |
| --- | --- |
| `req.method` / `req.url` | `ctx.request.method` / `ctx.request.url` |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']` |
| `req.ip` | `ctx.request.ip`（`proxyIP` の影響を受ける） |
| `req.query`（未検証） | 業務の入力は `query()` を載せたあとの `ctx.query`。元の値は `ctx.request.query` |
| `req.params` | `params()` を載せたあとの `ctx.params` |
| `req.body` | `body()` を載せたあとの `ctx.body` |

`query()` / `body()` / `params()` を載せていないときは、`ctx.request.*` をすでに検査済みの業務入力として使わないでください。それらの値の型は広く、自動で 422 を返すこともありません。

## 手書きの解析をルート上の検証に替える

Express 自体は検証しません。よくあるのは手書きか、別の検証ライブラリを載せることです。

```typescript
app.get('/users', async (req, res) => {
  const page = Number(req.query.page) || 1;
  const size = Math.min(Number(req.query.size) || 10, 50);
  res.json({ page, size, items: [] });
});

app.post('/users', async (req, res) => {
  const username = String(req.body?.username ?? '');
  if (username.length < 2) {
    res.status(400).json({ message: 'username invalid' });
    return;
  }
  res.status(201).json({ username });
});
```

aomex では規則をルートの mount に載せます。検査が通ると型が絞られ、失敗すると自動で **422** になり、action には入りません。

`src/routers/user.router.ts` をファイルごと次に替えます。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      age: rule.int().min(0).max(150).optional(),
    }),
  ],
  action: async (ctx) => {
    const { username, age } = ctx.body;
    ctx.send(201, { username, age });
  },
});
```

自分で確かめる:

```bash
curl -i 'http://localhost:3000/users'
curl -i 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=abc'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a"}'
```

パラメータなしのとき `page` は `1`、`page=abc` は 422、正当な POST は 201、ユーザー名が短すぎると 422 です。

パスパラメータも先に検査します。次の段を同じルートファイルに足します。

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

同時に、ファイル先頭の import に `params` を足します。

```typescript
import { body, params, query, Router } from '@aomex/web';
```

`/users/1` にアクセスすると `{"id":1}` が返り、`/users/abc` は 422 になるはずです。

複数の一覧 API でページングを共有するときは、`src/schemas/*.schema.ts` に抜き出してから `query(listQuerySchema)` します。[クエリ文字列](/ja/web/query) · [リクエストボディ](/ja/web/body) · [パスパラメータ](/ja/web/params) · [バリデータ](/ja/validators/) を見てください。Express のファイルアップロードではよく multer を使います。aomex は [ファイルアップロード attach](/ja/web/attach)（`rule.file()`）です。同じルートにもう一層 multer を載せないでください。

## Express ミドルウェアを `(ctx, next)` に替える

Express のミドルウェアは `(req, res, next)` で、エラー時はよく `next(err)` を呼びます。aomex は `(ctx, next)` です。後ろの処理を続けるときは、必ず `await next()` します。業務上の拒否は `ctx.throw` を使い、もう `next(err)` にはしません。

Express:

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex: ctx にフィールドを載せるときは、ジェネリクスでフィールド名と型を宣言し、後ろの action が補完できるようにします。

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

サイト全体に載せるときは、`src/web.ts` を開き、既存の `mount` 配列の、`routers('./src/routers')` の前に `withRequestId` を足します。スキャフォールドがすでに持っているほかの項目は消さないでください。最小の対照は次のとおりです。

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

サイト全体に載せ、ctx にフィールドを足したあとは、`src/web.ts` にスキャフォールドの `declare module '@aomex/web'` を残してください。そうしないと、実行時には `ctx.requestId` があるのに、エディタは知りません。[Web アプリのエントリ](/ja/web/) を見てください。

一組のリソースでログインが必要なときは、[`@aomex/auth`](/ja/web/auth/) を使います。自前の JWT や、独自ヘッダだけを見る Express ミドルウェアを載せ続けないでください。スキャフォールドは既定で Bearer を付けるので、そのとき `@aomex/auth` はすでに入っています。作成時に「なし」を選んだ場合は、プロジェクトのルートで実行します。

```bash
pnpm add @aomex/auth
```

すぐ curl で確かめられるように、下の `onLoaded` は先に固定の開発トークンを認めます。本当のユーザー表につないだら、データベースを見るように替えます。

`src/middleware/auth.md.ts` がすでにあれば、下の内容で直します。なければ新しく作ります。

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

`src/routers/admin.router.ts` を新しく作ります。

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

自分で確かめる:

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
```

1 本目は 401、2 本目は 200 で、ユーザーオブジェクトが戻るはずです。

| どこに載せるか | いつ |
| --- | --- |
| `WebApp` の `mount` | CORS、アクセスログ、requestId、formatError |
| `Router({ mount })` | `/admin` 全体でログインが必要（上の例） |
| 一本のルートの `mount` | この一本専用の body / query、または `auth.authorize(...)` |

Express のミドルウェアをそのまま aomex の `mount` に書かないでください。署名は `req/res/next` で、型も合流しません。aomex のミドルウェアに書き直すか、包み関数の中で `ctx.request` を読み、`ctx.send` を呼びます。公式の CORS / Helmet / 圧縮などは、対応する `@aomex/*` パッケージを直接入れます。層の詳細は [ミドルウェア](/ja/core/middleware)、ストラテジーの説明は [認証](/ja/web/auth/) を見てください。

## 応答とエラーの書き方

| Express | aomex |
| --- | --- |
| `res.json(data)` | `ctx.send(data)`（既定は 200） |
| `res.status(201).json(data)` | `ctx.send(201, data)` |
| `res.sendStatus(204)` | `ctx.send(204)` |
| `res.redirect(302, '/x')` | `ctx.redirect('/x')`（ステータスコードを省略すると既定は 302） |
| `next(err)` / `res.status(404).json(...)` | `ctx.throw(404, '見つかりません')` |
| 中央の `app.use((err, req, res, next) => …)` | [formatError](/ja/web/errors) |

「id でユーザーを取る」を貼れる版にします。下の関数とルートを `src/routers/user.router.ts` にまとめます（すでに `GET /:id` があるなら、この段で置き換えます）。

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

それぞれ 200、404、422 になるはずです。スキャフォールドの `src/web.ts` は、たいていすでに `formatError` を載せています（エクスポート名は `globalErrorRewrite`）。それがあるとエラーは JSON になり、ないと既定はプレーンテキストです。揃った封筒の書き方は [エラー形式](/ja/web/errors) を見てください。成功時のボディを縛り、OpenAPI に書くときは、さらに [response()](/ja/web/response) を載せます。

非同期関数の中で投げたエラーは、aomex が Promise として下へ伝え、受け止めなかったものは `logger` に記録します。リソースがない、権限が足りないときは `ctx.throw` を使います。検証失敗は `query` / `body` / `params` に任せ、422 を手書きする必要はありません。プログラミング上のエラーは `Error` を投げてもよく、フレームワークは 5xx として記録しますが、スタックをクライアントに返さないでください。

## 静的ファイル、CORS、および Console

| Express | aomex |
| --- | --- |
| `express.static('public')` | [静的ファイル](/ja/web/middleware/serve-static) |
| `cors` パッケージ | [CORS](/ja/web/middleware/cors) |

スキャフォールドはたいていすでに CORS を載せています。どれも `WebApp` の `mount`（または必要な Router）に置き、`routers` の前に置きます。

Express のプロジェクトには、よく `scripts/migrate.js` や独立した `bin/` があります。aomex ではこれらを [Console のコマンド](/ja/console/) にし、Web と `services` / `schemas` を共有できます。定期タスクは [Cron](/ja/console/cron) を見てください。HTTP を移し終えたら、別のターミナルで `pnpm aomex hello` を実行し、コマンドの入口も残っているか確認できます。ほかのフレームワークの対照は [移行ガイドの概要](/ja/migrate/) を見てください。
