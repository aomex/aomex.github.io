---
outline: deep
---

# Hono から移行

Hono のチェーンルートと `Context`（`c.json` / `c.req`）は軽い。aomex へ移すとき：

| Hono                             | aomex                                            |
| -------------------------------- | ------------------------------------------------ |
| `new Hono()` + アダプタ `serve`  | `new WebApp` + `listen`（Node プロセス）         |
| `app.get(path, handler)`         | `Router` + `action`                              |
| `c.json` / `c.text`              | `ctx.send`                                       |
| `c.req.query` / `param` / `json` | mount の `query` / `params` / `body` → `ctx.*`   |
| `c.set` / `c.get`                | `middleware.web<{ … }>` で ctx フィールドに載せる |
| `app.route('/api', sub)`         | 複数の `Router({ prefix })` またはディレクトリ内の複数ファイル |
| Zod validator ミドルウェア       | `rule` + `query()` / `body()`                    |

::: warning
aomex は **Node.js** 向け（スキャフォールドは Node `>=26.13.0`）。Cloudflare Workers、Deno Deploy、Bun.serve のエッジ一式ではない。Hono アプリがエッジ上なら、移すことは**ランタイムとデプロイモデルの変更**でもある——先にインフラを確認してからルートを移す。
:::

共通の心構えは [移行ガイド概要](/ja/migrate/)。まだ aomex プロジェクトがなければ先に [クイックインストール](/ja/starting/installation)。

## このページでやること

1. ランタイムが Node であることを確認し、`WebApp` で起動する
2. チェーンの `app.get` を `src/routers` に収める
3. `c.req.query` の手書きと Zod ミドルウェアをバリデータに換える
4. `c.set` の変数スロットを Props ジェネリクスにする
5. レスポンス / エラーを揃え、JSX・RPC がコア経路にないことを説明する

## アプリケーション入口

Hono を Node で動かすときによくある形：

```typescript
import { Hono } from 'hono';
import { serve } from '@hono/node-server';

const app = new Hono();
app.get('/health', (c) => {
  return c.json({ ok: true });
});

serve({ fetch: app.fetch, port: 3000 });
```

エッジでは `export default app` もありうる。aomex はプロセス内 listen：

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

| Hono                     | aomex                            |
| ------------------------ | -------------------------------- |
| `app.fetch` をランタイムへ | `app.listen(port)`             |
| logger 強制なし          | 必須の [`Logger`](/ja/core/logger) |
| ミドルウェア `app.use('*', …)` | `WebApp.mount`               |
| 信頼プロキシ（ランタイム次第） | `proxyIP`                    |

[Web アプリケーション入口](/ja/web/)。

## ルート：チェーン → Router ファイル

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

aomex はファイル単位に分け、パスと body は mount へ：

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

router.get('/:id', {
  // [!code focus:8]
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

| Hono                            | aomex                                            |
| ------------------------------- | ------------------------------------------------ |
| `.basePath('/api')`             | `Router({ prefix: '/api/…' })` または外側で統一 prefix |
| `app.route('/users', usersApp)` | 独立 Router ファイル + それぞれの prefix         |
| チェーン `.get().post()` 同一 path | それぞれ `router.get` / `router.post`          |
| handler の `return c.json`      | `ctx.send`（データだけ `return` しない）         |

[HTTP ルート](/ja/web/router)。

## ミドルウェアと変数スロット

Hono：

```typescript
app.use('*', async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  await next();
});

app.get('/debug', (c) => {
  return c.json({ requestId: c.get('requestId') });
});
```

aomex はフィールド名 + ジェネリクス（文字列キーの `get/set` ではない）：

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

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

new WebApp({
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

```typescript
router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

グローバル mount が ctx を拡張したら、入口で `declare module '@aomex/web'` も書く——[Web アプリケーション入口](/ja/web/)。ミドルウェア専門ページ：[ミドルウェア](/ja/core/middleware)。

`app.use('/admin/*', authMiddleware)` は `Router({ prefix: '/admin', mount: […] })` へ。長い path パターンより保守しやすい。

## 入力検証

Hono では手書き、または `@hono/zod-validator` が多い：

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

aomex：

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

// [!code focus:11]
router.get('/', {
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

| Hono                         | aomex                                         |
| ---------------------------- | --------------------------------------------- |
| `c.req.query('page')`        | `query({ page: rule… })` → `ctx.query.page`   |
| `c.req.param('id')`          | `params({ id: rule… })` → `ctx.params.id`     |
| `await c.req.json()`         | `body({ … })` → `ctx.body`（フレームワークが解析 + 検証） |
| `zValidator('json', schema)` | `body(schema)` / `body({ … })`                |

[クエリ文字列](/ja/web/query) · [リクエストボディ](/ja/web/body) · [バリデータ](/ja/validators/)。

## レスポンスとエラー

| Hono                | aomex                              |
| ------------------- | ---------------------------------- |
| `c.json(data)`      | `ctx.send(data)`                   |
| `c.json(data, 201)` | `ctx.send(201, data)`              |
| `c.body(null, 204)` | `ctx.send(204)`                    |
| `c.text('…', 404)`  | `ctx.throw(404, '…')`              |
| `c.notFound()`      | `ctx.throw(404, '…')` または未マッチルート |
| `c.redirect('/x')`  | `ctx.redirect('/x')`               |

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

統一エラー JSON は [エラー形式](/ja/web/errors)。

## 認証、CORS、レート制限

ログイン検証は [`@aomex/auth`](/ja/web/auth/)。Hono 自作の bearer / `c.set('user')` をそのまま mount に持ち込まない：

```typescript
// src/middleware/auth.md.ts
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
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});
```

その他のよく使う能力：

- [CORS](/ja/web/middleware/cors)
- [レート制限](/ja/web/security/rate-limit)

Hono 専用ミドルウェア関数をそのまま aomex の `mount` に入れない——Context の型が違う。

## サービス層

Hono ではモジュール先頭でクライアントを作るか、簡単な DI を使うことが多い。aomex では [サービス層](/ja/core/service) に収め、Console / Cron と共有する：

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

## JSX / RPC / クライアント

| Hono の能力       | aomex では                                                           |
| ----------------- | -------------------------------------------------------------------- |
| JSX で HTML       | コア経路ではない；API は JSON + 独立フロント                         |
| `hc` RPC クライアント | OpenAPI からクライアント生成、または手書き fetch；[OpenAPI を生成](/ja/openapi/) |
| エッジ Streams 特化 | Node と aomex SSE などの能力で別途見積もる；[SSE](/ja/web/sse)     |

まず JSON API を移し終え、ページ層を別ランタイムに残すかはあとで決める。

## 次のステップ

1. [Web アプリケーション入口](/ja/web/) — Node プロセスの起動
2. [HTTP ルート](/ja/web/router) — チェーン `app.get` の代替
3. [バリデータ](/ja/validators/) — 手書き / Zod ミドルウェアの代替
4. [ミドルウェア](/ja/core/middleware) — Props で `c.set` を代替
5. [サービス層](/ja/core/service) — 再利用可能な業務
6. [移行ガイド概要](/ja/migrate/)
