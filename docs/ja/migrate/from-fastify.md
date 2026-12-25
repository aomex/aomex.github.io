---
outline: deep
---

# Fastify から移行

Fastify はプラグイン包み、JSON Schema 検証、フックのライフサイクルを重視する。aomex へ移すとき：

| Fastify                            | aomex                                               |
| ---------------------------------- | --------------------------------------------------- |
| `fastify.get` / `route`            | `Router` + `action` + `ctx.send`                    |
| ルートの `schema.querystring` / `body` | mount の `query()` / `body()` + `rule`          |
| `preHandler` / `onRequest`         | 同層または外側の `mount` ミドルウェア               |
| `fastify-plugin` + `decorate`      | `middleware.web<{…}>` または [サービス層](/ja/core/service) |
| `setErrorHandler`                  | [formatError](/ja/web/errors)                       |
| `register` プラグイン木            | `WebApp.mount` の順 + ルートディレクトリ            |

共通の心構えは [移行ガイド概要](/ja/migrate/)。まだ aomex プロジェクトがなければ先に [クイックインストール](/ja/starting/installation)。

## このページでやること

1. `Fastify()` + `listen` の代わりに `WebApp` で起動する
2. schema 付きルートを `rule` + mount にする
3. `preHandler` と三層 mount を対照する
4. プラグインの decorate をミドルウェアまたは services へ
5. `reply.send` / エラー処理と OpenAPI を揃える

## アプリケーション入口

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

aomex：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:8]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify                   | aomex                                                           |
| ------------------------- | --------------------------------------------------------------- |
| 組み込み `logger: true`   | 必須の [`Logger`](/ja/core/logger) インスタンス（スキャフォールドが生成） |
| `trustProxy`              | `proxyIP`（本番は `specify`）                                   |
| `register(plugin)`        | `mount` 内のミドルウェア / `routers`；業務プラグインはパッケージまたはローカル middleware |
| register オプションの `prefix` | `Router({ prefix })`                                         |
| `close` フック            | アプリシャットダウン + Service `onDestroy`                      |

[Web アプリケーション入口](/ja/web/)。

## ルート登録

Fastify は関数形と `route` オブジェクトの両方：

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

aomex——**戻り値は自動でレスポンスボディにならない**。`ctx.send` が要る；schema は mount へ：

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

router.post('/', {
  // [!code focus:12]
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

| Fastify                            | aomex                               |
| ---------------------------------- | ----------------------------------- |
| `return data` / `reply.send(data)` | `ctx.send(data)`                    |
| `reply.code(201).send(data)`       | `ctx.send(201, data)`               |
| `method: ['GET','HEAD']`           | それぞれ登録、またはフレームワークが支えるメソッド API |
| ルートを包む plugin                | 一つの `src/routers/*.router.ts` ファイル |

[HTTP ルート](/ja/web/router)。

## JSON Schema → バリデータ

Fastify は AJV + JSON Schema で、型は別途 TypeScript インターフェースを書くことが多い。aomex の `rule` は**同時に**実行時検証と型推論を担い、OpenAPI にも乗る。

クエリ文字列の対照：

```typescript
// Fastify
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

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

// [!code focus:13]
router.get('/', {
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

| JSON Schema                       | aomex `rule`                                           |
| --------------------------------- | ------------------------------------------------------ |
| `type: 'integer'`                 | `rule.int()`                                           |
| `type: 'number'`                  | `rule.number()`                                        |
| `type: 'string', format: 'email'` | `rule.email()`                                         |
| `minLength` / `maxLength`         | `.length({ min, max })` など                           |
| `minimum` / `maximum`             | `.min` / `.max`                                        |
| `default`                         | `.default(…)`                                          |
| 任意プロパティ                    | `.optional()`                                          |
| `type: 'object', properties`      | `rule.object({ … })` または `schema({ … })`            |
| `type: 'array'`                   | `rule.array(…)`；ルート級配列ボディは [リクエストボディ](/ja/web/body) |
| `oneOf` / `anyOf`                 | `rule.oneOf` / `rule.anyOf`                            |

再利用フィールド表は `src/schemas/*.schema.ts`。[バリデータ](/ja/validators/) · [schema](/ja/validators/schema)。

パスパラメータ：

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Fastify の `schema.response` は [response()](/ja/web/response) へ：`ctx.send` を制約し OpenAPI に書く。実際の送信の代わりにはならない。

## フック → mount

| Fastify フック                 | aomex でのやり方                                  |
| ------------------------------ | ------------------------------------------------- |
| `onRequest`                    | `WebApp.mount` または Router mount の手前のミドルウェア |
| `preParsing` / `preValidation` | だいたい `body()`/`query()` で足りる；さらに分けることは少ない |
| `preHandler`（認証、ユーザー代入） | ルート / Router の `mount`                      |
| `preSerialization` / `onSend`  | `await next()` のあと、または envelope            |
| `onResponse`                   | アクセスログなど；[アクセスログ](/ja/web/middleware/access-log) |
| `onError` / `setErrorHandler`  | [formatError](/ja/web/errors)                     |

`preHandler` でログイン検証するときは [`@aomex/auth`](/ja/web/auth/)。`authorization` / 独自ロールヘッダを手書きで読まない：

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false; // false → 401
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
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});
```

戦略と `authorize` は [認証](/ja/web/auth/) · [Bearer ストラテジー](/ja/web/auth/auth-bearer-strategy)。

## プラグインと decorate

Fastify：

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

aomex でよくある二つの落とし先：

1. **リクエスト関連フィールド** → `middleware.web<{ … }>` で ctx に載せる（ログイン状態は前節の `@aomex/auth`。手書きで二重にしない）
2. **プロセス級クライアント**（DB、Redis）→ [サービス層](/ja/core/service) または `registerLifecycle`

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

`fastify-plugin` で包んだ再利用能力：プロジェクト内 `src/middleware` か独立 npm にし、ミドルウェア工場を export して `mount` で呼ぶ——Fastify の `register` 形を残す必要はない。

## レスポンスとエラー

| Fastify                     | aomex                                       |
| --------------------------- | ------------------------------------------- |
| `return data`               | `ctx.send(data)`                            |
| `reply.send(data)`          | `ctx.send(data)`                            |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')`                       |
| `reply.redirect('/x')`      | `ctx.redirect('/x')`                        |
| `setErrorHandler`           | `formatError`                               |
| 検証エラーの既定形          | フレームワーク 422；対外封筒は formatError / language |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';
import { services } from '@/services';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

## 静的ファイル、レート制限、圧縮

| Fastify エコシステム  | aomex                                |
| --------------------- | ------------------------------------ |
| `@fastify/static`     | [静的ファイル](/ja/web/middleware/serve-static) |
| `@fastify/cors`       | [CORS](/ja/web/middleware/cors)             |
| `@fastify/rate-limit` | [レート制限](/ja/web/security/rate-limit) |
| `@fastify/compress`   | [Compress](/ja/web/middleware/compress)     |
| `@fastify/swagger`    | [OpenAPI を生成](/ja/openapi/) + UI パッケージ |

`WebApp.mount` に掛けるとき順に注意：CORS / ログは手前、`routers` は後ろ。

## 次のステップ

1. [バリデータ](/ja/validators/) — JSON Schema の二重保守の代替
2. [HTTP ルート](/ja/web/router) — `route` / プラグイン内ルートの代替
3. [ミドルウェア](/ja/core/middleware) — preHandler チェーンの代替
4. [サービス層](/ja/core/service) — decorate したプロセス級クライアントの代替
5. [OpenAPI を生成](/ja/openapi/) — rule / response から導出
6. [移行ガイド概要](/ja/migrate/)
