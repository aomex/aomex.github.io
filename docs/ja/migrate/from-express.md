---
outline: deep
---

# Express から移行

Express の「`app.get` + `req` / `res` / `next`」を aomex に対応させる：入口は `WebApp`、ルートは `Router` ファイルへ、検証は mount へ、レスポンスは `ctx.send`。DB 照会・価格計算などの業務関数は多くそのまま action に `import` するか [サービス層](/ja/core/service) に収められる。

共通の心構えと推奨順は [移行ガイド概要](/ja/migrate/)。まだ aomex プロジェクトがなければ先に [クイックインストール](/ja/starting/installation)。

## このページでやること

1. `express()` + `listen` を `WebApp` に置き換える
2. 一本の `app.get` を `src/routers` の action にする
3. 手書き parse を `query()` / `body()` / `params()` に換える
4. `(req, res, next)` ミドルウェアを `middleware.web` にする
5. `res.json` / `next(err)` を `ctx.send` / `ctx.throw` に揃える

## アプリケーション入口

Express では `app` を作り、グローバルミドルウェアを掛け、`listen` する：

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

aomex では `new WebApp`。**logger、language、proxyIP の三つは必須**——一つ欠けるとコンパイラがエラーにする。ルートは `mount` で掛け、`app.use('/users', userRouter)` のように散らばった呼び出しではない：

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Express                     | aomex                                               | 説明                                                              |
| --------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| `express.json()`            | ルート上の [body()](/ja/web/body)                   | エンドポイントごとに宣言して解析；サイト全体の上限は `WebApp` の `body.payload.maxSize` |
| `app.set('trust proxy', …)` | `proxyIP`                                           | `ctx.request.ip` を決める；本番で偽造可能な detect で済ませない |
| `morgan` / 自前 access log  | [アクセスログ](/ja/plugins/access-log) など、`mount` へ | 順は `routers` の前                                             |
| SIGTERM を自分で後始末      | アプリシャットダウン + サービス `onDestroy`         | [Web アプリケーション入口](/ja/web/) · [サービス層](/ja/core/service) |

ローカル実行：

```bash
node --import tsx/esm --watch src/web.ts
```

## ルート登録

Express ではハンドラを `app` に直接掛けるか、`express.Router()` に分ける：

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

aomex の約束：**ドメインごとに一つの `*.router.ts`**、`Router` を export し、`routers('./src/routers')` でディレクトリを走査して掛ける（テスト時はインスタンス配列も可；スキャン対象は `*.router.ts` のみ）：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});
```

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger、language、proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

| Express                           | aomex                                                       |
| --------------------------------- | ----------------------------------------------------------- |
| `Router({ mergeParams })`         | パスパラメータは**そのルート**の `params()` で宣言          |
| `router.route('/x').get().post()` | それぞれ `router.get` / `router.post`                       |
| `app.use('/v1', v1Router)`        | `new Router({ prefix: '/v1' })` または複数の prefix ファイル |
| 404 兜底ミドルウェア              | 未マッチはフレームワークが処理；業務の「リソースなし」は `ctx.throw(404)` |

メソッド級・ルート級 mount、ドキュメントフィールド、ルート無効化などは [HTTP ルート](/ja/web/router)。

## リクエストを読む：headers、IP、生の query

ミドルウェアやログを移すとき、フィールド名を合わせる：

| Express                       | aomex（よく使う）                                                             |
| ----------------------------- | ----------------------------------------------------------------------------- |
| `req.method` / `req.url`      | `ctx.request.method` / パス関連フィールド（型ヒントに従う）                   |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']`                                         |
| `req.ip`                      | `ctx.request.ip`（`proxyIP` に依存）                                          |
| `req.query`（未検証）         | 業務入力は `query()` 後の `ctx.query`；生の広い型は `ctx.request.query`       |
| `req.params`                  | `params()` 後の `ctx.params`                                                  |
| `req.body`                    | `body()` 後の `ctx.body`                                                      |

::: warning
`query()` / `body()` / `params()` を掛けていないとき、`ctx.request.*` を「検証済みの業務入力」にしない——型が広く、自動 400 にもならない。
:::

## 入力検証

Express 自体は検証しない。手書き、または Zod / celebrate / express-validator が多い：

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

aomex ではルールをルートの mount に掛ける。通過後に型が狭まり、失敗は自動 **400** で **action に入らない**：

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:14]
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

パスパラメータも先に検証する：

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:8]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

複数の一覧でページングを共有するなら `src/schemas/*.schema.ts` に抜き、`query(listQuerySchema)`。[クエリ文字列](/ja/web/query) · [リクエストボディ](/ja/web/body) · [パスパラメータ](/ja/web/params) · [バリデータ](/ja/validators/)。

ファイルアップロードは Express では multer が多い；aomex は [ファイルアップロード attach](/ja/web/attach)（`rule.file()`）。同じルートに multer を重ねない。

## ミドルウェア

Express は `(req, res, next)`；エラーはよく `next(err)`。aomex はオニオンモデル `(ctx, next)`：**必ず `await next()`**。業務拒否は `ctx.throw` / throw。`next(err)` に頼らない。

Express：

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex——ctx にフィールドを載せるときはジェネリクスで宣言し、後ろの action が補完できるようにする：

```typescript
import { middleware } from '@aomex/common';

export const withRequestId = middleware.web<{
  readonly requestId: string;
}>(async (ctx, next) => {
  // [!code focus:4]
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

サイト全体に掛ける（`routers` の前）：

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middlewares/request-id';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:3]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

一群のリソースにログインが要るときは [`@aomex/auth`](/ja/plugins/auth)（自作 JWT / 独自ヘッダ専用の Express ミドルウェアを続けて掛けない）：

```typescript
// src/middleware/auth.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false;
      },
    }),
  },
});
```

```typescript
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.js';

export const router = new Router({
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});
```

| どこに掛ける          | いつ                                            |
| --------------------- | ----------------------------------------------- |
| `WebApp.mount`        | CORS、アクセスログ、requestId、formatError      |
| `Router({ mount })`   | `/admin` 一群にログインが要る（上の例）         |
| 単一路ートの `mount`  | そのルート固有の body/query、または `auth.authorize(...)` |

層、`.skip`、型のマージは [ミドルウェア](/ja/core/middleware)。戦略は [認証](/ja/plugins/auth)。

::: warning
Express ミドルウェアをそのまま `mount: [expressCors()]` で aomex に入れない——署名は `req/res/next` で、Props マージもない。`middleware.web` に書き直すか、包み関数で `ctx.request` を読み `ctx.send` を呼ぶ。公式の CORS / Helmet / 圧縮などは対応する `@aomex/*` を入れる。
:::

## レスポンスとエラー

| Express                                    | aomex                                                          |
| ------------------------------------------ | -------------------------------------------------------------- |
| `res.json(data)`                           | `ctx.send(data)`（既定 200）                                   |
| `res.status(201).json(data)`               | `ctx.send(201, data)`                                          |
| `res.sendStatus(204)`                      | `ctx.send(204)`                                                |
| `res.type('html').send(html)`              | [レスポンスの制約](/ja/web/response) の能力に従う；状態と型を明示するのがよい |
| `res.redirect(302, '/x')`                  | `ctx.redirect('/x')`（状態省略時は既定 302）                   |
| `next(err)` / `res.status(404).json(...)`  | `ctx.throw(404, '未找到')`                                     |
| 中央 `app.use((err, req, res, next) => …)` | [formatError](/ja/web/errors)                                  |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

統一エラー JSON 封筒：`formatError` を `routers` の**外側・手前**に掛ける。成功体を制約して OpenAPI に書くなら [response()](/ja/web/response)。

## 非同期とエラー伝播

Express 4 では async の throw が未処理 rejection になりやすく、包み関数や `express-async-errors` が要ることが多い。aomex の action / ミドルウェアは Promise で伝播し、未捕捉はアプリのエラー処理へ入り `logger` に出る。

| 場面                   | 推奨                                           |
| ---------------------- | ---------------------------------------------- |
| リソースなし、権限不足 | `ctx.throw(404                                 | 403, '…')` |
| 検証失敗               | `query`/`body`/`params` に任せ、手書き 400 は不要 |
| プログラミング誤り、ドライバ例外 | Error を投げてよい。フレームワークが 5xx；スタックをクライアントに返さない |

## 静的ファイルと CORS

| Express                    | aomex                                |
| -------------------------- | ------------------------------------ |
| `express.static('public')` | [静的ファイル](/ja/plugins/serve-static) |
| `cors` パッケージ          | [CORS](/ja/plugins/cors)             |

どちらも `WebApp.mount`（または必要な Router）へ。`routers` との順に注意。

## Console と一緒に移す

Express プロジェクトには `scripts/migrate.js` や独立の `bin/` が多い。aomex では [Console コマンド](/ja/console/) にし、Web と **同じ** `services` / `schemas` を共有すると、検証とデータアクセスが二重にならない。定期実行は [Cron](/ja/plugins/cron)。

## 次のステップ

1. [Web アプリケーション入口](/ja/web/) — 必須項目、mount 順、シャットダウン、body 上限
2. [HTTP ルート](/ja/web/router) — prefix、メソッド級 mount、docs
3. [バリデータ](/ja/validators/) — `rule.*` で型を狭める
4. [サービス層](/ja/core/service) — DB 照会を action から出す
5. [認証](/ja/plugins/auth) — 自作 JWT ミドルウェアの代替
6. 他フレームワーク対照は [移行ガイド概要](/ja/migrate/)
