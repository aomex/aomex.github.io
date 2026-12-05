---
outline: deep
---

# Koa から移行

Koa のオニオンミドルウェアと `ctx` は aomex にいちばん近い：すでに `await next()` に慣れている。移すときの要点は「新しい ctx を学び直す」ことではなく——

- レスポンスは `ctx.send`。もう `ctx.body = …` しない
- 検証はルート mount へ。action 内で `Number(ctx.query.page)` しない
- ctx にフィールドを載せるときは `middleware.web<{ … }>` ジェネリクスを書き、型が action へ流れるようにする
- `routers('./src/routers')` でファイル単位にルートを掛け、手書きの `app.use(router.routes())` 一覧をやめる

共通の心構えは [移行ガイド概要](/ja/migrate/)。まだ aomex プロジェクトがなければ先に [クイックインストール](/ja/starting/installation)。

## このページでやること

1. `new Koa()` を必須項目付きの `WebApp` に換える
2. `@koa/router` を aomex `Router` + ディレクトリ走査へ
3. ミドルウェアの掛け層と Props 型を対照する
4. 手書き parse を `query` / `body` / `params` に換える
5. `ctx.throw` / レスポンス書き方を揃え、グローバルエラー封筒を扱う

## アプリケーション入口

Koa：

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

aomex：

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' }, // 本地；生产常用 mode: 'specify'
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Koa                           | aomex                                 | 説明                                                                         |
| ----------------------------- | ------------------------------------- | ---------------------------------------------------------------------------- |
| `app.proxy = true`            | `proxyIP`                             | `detect` はローカル向き；本番はリバースプロキシ段数に合わせ `specify` + `header` + `hops` |
| `koa-bodyparser` / `koa-body` | ルートの [body()](/ja/web/body)       | エンドポイントごとに宣言；サイト全体上限は `body.payload.maxSize`            |
| `app.on('error', …)`          | `app.on('error')` + 既定で `logger` へ | 対外エラー JSON は [formatError](/ja/web/errors)。error イベントだけで body を書き換えない |
| SIGTERM を自分で管理          | アプリのシャットダウン連鎖            | [Web アプリケーション入口](/ja/web/)                                         |

`language` が決めるのは検証失敗など**フレームワーク文言**であり、業務 i18n ではない——業務語彙は [アプリケーション i18n](/ja/advanced/i18n)。

## ルート登録

`@koa/router`：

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

aomex——ファイルごとに `Router` を export。レスポンスは必ず `ctx.send`：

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

router.get('/:id', {
  // [!code focus:8]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

アプリへ掛ける：

```typescript
mount: [routers('./src/routers')],
```

| `@koa/router`                                     | aomex                                    |
| ------------------------------------------------- | ---------------------------------------- |
| `prefix` オプション                               | `Router({ prefix })`                     |
| `router.use(middleware)`                          | `Router({ mount: [...] })`               |
| 単一 `router.get(path, mw1, mw2, handler)`        | オブジェクト形：`mount: [mw1, mw2]` + `action` |
| `allowedMethods()`                                | 未許可メソッドはフレームワークが処理；別層は不要 |
| 複数ルート `app.use(a.routes()); app.use(b.routes())` | ディレクトリ走査、または `routers([a, b])` |

詳細は [HTTP ルート](/ja/web/router)。

## ミドルウェア：よく似ているが、型は宣言する

署名はやはり `(ctx, next)`。`await next()` を忘れない。Koa とのいちばんのエンジニアリング差は **Props ジェネリクス**——代入だけでジェネリクスを書かないと、実行時にフィールドがあっても TypeScript は存在しないとみなす。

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

掛け層と Koa の対照：

| Koa                             | aomex                           |
| ------------------------------- | ------------------------------- |
| `app.use(...)`                  | `WebApp.mount`                  |
| `router.use(...)`               | `Router({ mount: [...] })`      |
| `router.get(path, mw, handler)` | そのルートオブジェクトの `mount` + `action` |

サイト全体の例：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middlewares/request-id';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(),
    withRequestId,
    routers('./src/routers'),
  ],
});
```

グローバル mount が ctx にフィールドを載せたら、入口で `declare module '@aomex/web'` も書き、サイト全体の型に見えるようにする——[Web アプリケーション入口](/ja/web/) の注意。ミドルウェア専門ページ：[ミドルウェア](/ja/core/middleware)。

::: tip
「header を読む・ログを書く・`ctx.body` を代入しない」Koa ミドルウェアなら、移すときはだいたい：フィールド名（`ctx.request.headers`）+ `middleware.web` として export、で足りる。本当に手間なのは action に散らばった検証を `rule` に収めること。
:::

## 入力検証：action 内で parse しない

Koa でありがちな書き方：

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

mount 上のバリデータへ：

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:12]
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

このとき `ctx.query.page` は number；`default(1)` で欠落時も型上は必須 number。`query()` を掛けていないときは広い `ctx.request.query` しかなく、信頼できる入力にしない。

| ニーズ      | ドキュメント                      |
| ----------- | --------------------------------- |
| クエリ文字列 | [クエリ文字列](/ja/web/query)    |
| JSON / フォーム | [リクエストボディ](/ja/web/body) |
| `:id`       | [パスパラメータ](/ja/web/params)  |
| アップロード | [ファイルアップロード](/ja/web/attach) |
| フィールド表の再利用 | [schema](/ja/validators/schema) |

## レスポンスとエラー

| Koa                                 | aomex                                       |
| ----------------------------------- | ------------------------------------------- |
| `ctx.body = data`                   | `ctx.send(data)`                            |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)`                       |
| `ctx.status = 204`                  | `ctx.send(204)`                             |
| `ctx.throw(404, 'msg')`             | `ctx.throw(404, 'msg')`（そのまま）         |
| `ctx.redirect('/x')`                | `ctx.redirect('/x')`                        |
| `ctx.set('X-Foo', '1')`             | レスポンス API / ミドルウェアでヘッダ設定（型ヒントに従う） |
| `app.on('error')` で JSON を組む    | 優先して [formatError](/ja/web/errors)      |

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

::: warning
`ctx.body = …` だけでは aomex では Koa の習慣どおりに**出ない**。`ctx.send` / `ctx.throw` / `ctx.redirect` に統一して、型と OpenAPI が付いてくる。
:::

成功体の形をドキュメントに載せるなら [response()](/ja/web/response)；サイト全体で `{ code, data }` に包むなら [envelope](/ja/web/envelope)。

## 状態・セッション・認証

Koa の `koa-session` や自作 JWT ミドルウェアは [`@aomex/auth`](/ja/plugins/auth)（Bearer / Session / JWT / API Key）へ。手書きトークン検証を `app.use` し続けない：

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

CORS、圧縮、Helmet、レート制限などは対応する `@aomex/*`。掛け方は Koa の `app.use(cors())` に似るが、インスタンスは aomex パッケージから——任意の `npm` Koa ミドルウェアではない。

## サービス層

Koa ではデータアクセスがルートファイルや `ctx.state` に直書きされがち。aomex では `Service` + `combineServices` に収め、Console / Cron からも `await services.user.find` できるようにする：

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    // [!code focus:3]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

[サービス層](/ja/core/service) を参照。

## 次のステップ

1. [Web アプリケーション入口](/ja/web/) — logger / language / proxyIP / シャットダウン
2. [HTTP ルート](/ja/web/router) — メソッド級・ルート級 mount
3. [バリデータ](/ja/validators/) — 手書き parse の代替
4. [ミドルウェア](/ja/core/middleware) — Props、skip、dependsOn
5. [サービス層](/ja/core/service) — Web / Console 共有
6. [移行ガイド概要](/ja/migrate/)
