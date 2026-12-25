---
outline: deep
---

# Egg から移行

Egg（および同類の規約型エンタープライズフレームワーク）はディレクトリ規約、`exports` Controller、`config.*.js`、フレームワーク拡張オブジェクトでアプリを組む。aomex へ移すとき：

| Egg                                | aomex                                             |
| ---------------------------------- | ------------------------------------------------- |
| フレームワークロード + 規約起動    | 明示的な `new WebApp` + `listen`                  |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts`（パスと action が同ファイル） |
| `config.middleware = ['a','b']`    | `WebApp.mount` / `Router.mount` 配列              |
| `ctx.service.user`                 | `import { services }` + `await services.user`     |
| `ctx.body = …`                     | `ctx.send`                                        |
| `app/schedule`                     | Console + [Cron](/ja/console/cron)                |
| Egg プラグインが `ctx` に能力を載せる | `@aomex/*` パッケージ、プロジェクトミドルウェア、または Service |

共通の心構えは [移行ガイド概要](/ja/migrate/)。まだ aomex プロジェクトがなければ先に [クイックインストール](/ja/starting/installation)。

## このページでやること

1. 規約起動と `config` ミドルウェア名簿を明示入口に換える
2. `router.js` + Controller を Router ファイルに収める
3. `ctx.service` を `combineServices` に換える
4. 検証と `ctx.body` を mount / `ctx.send` に揃える
5. プラグイン、定期タスク、マルチプロセスを対照する

## ディレクトリの対応

| Egg                        | aomex の推奨                                              |
| -------------------------- | ------------------------------------------------------- |
| `app.js` / フレームワーク起動 | `src/web.ts`、`src/cli.ts`                            |
| `config/config.default.js` | `WebApp` オプション + [環境変数](/ja/core/env) + `.env` |
| `app/router.js`            | 各 Router ファイル内のパス登録                          |
| `app/controller/**`        | `src/routers/**`                                        |
| `app/service/**`           | `src/services/**`                                       |
| `app/middleware/**`        | `src/middleware/**`、さらに mount へ                   |
| `app/extend/context.js`    | `middleware.web<{…}>` または declare module（グローバル拡張は慎重に） |
| `app/schedule/**`          | Console commander + [Cron](/ja/console/cron)            |
| `agent.js`                 | だいたい不要；バックグラウンドは Console / 独立プロセス |

## アプリケーション入口と設定

Egg はフレームワークが設定を読み、自分で `listen` することは少ない：

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

aomex は入口で明示的にアプリを作る：

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:10]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' }, // 生产按反代用 specify
  body: {
    payload: { maxSize: '1mb' },
  },
  mount: [withRequestId, routers('./src/routers')],
});

app.listen(Number(process.env.PORT) || 3000);
```

| Egg config                           | aomex                                              |
| ------------------------------------ | -------------------------------------------------- |
| `exports.middleware`                 | `mount` 配列順（手前ほど外側）                     |
| `exports.proxy`                      | `proxyIP`                                          |
| `bodyParser.jsonLimit`               | `body.payload.maxSize`                             |
| `exports.security.csrf`              | [CSRF](/ja/web/security/csrf) など、必要に応じて mount へ |
| `exports.cors`                       | [CORS](/ja/web/middleware/cors)                           |
| `config.local.js` / `config.prod.js` | `.env` + コードで env を読む；[環境変数](/ja/core/env) |

フィールド全体は [Web アプリケーション入口](/ja/web/)。

## ルート：router + Controller → Router ファイル

Egg でありがちな形：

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
    ctx.throw(404, '用户不存在');
  }
  ctx.body = user;
};

exports.create = async (ctx) => {
  const user = await ctx.service.user.create(ctx.request.body);
  ctx.status = 201;
  ctx.body = user;
};
```

aomex はパスと処理を同じファイルに書き、「router.js → controller」対応表を持たない：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:12]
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
      return ctx.throw(404, '用户不存在');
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

`routers('./src/routers')` がファイル発見を担い、Egg の controller ディレクトリ自動ロードに相当する。[HTTP ルート](/ja/web/router)。

::: warning
Egg では `ctx.body` への代入で出る；aomex では必ず `ctx.send`。`ctx.body = …` だけでは旧習どおりには動かない。
:::

## ミドルウェア配列 → mount

Egg：

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

// config/config.default.js 里还可配 match / ignore
exports.requestId = {
  enable: true,
};
```

aomex：順は `mount` に書く；特定 URL 群だけに効かせるものはグローバルに入れない：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

new WebApp({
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

`/admin` だけログインが要るときは [`@aomex/auth`](/ja/web/auth/)。Egg の `auth` ミドルウェア名をそのまま mount に持ち込まない：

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

requestId、監査など非ログイン系は続けて `middleware.web`——[ミドルウェア](/ja/core/middleware)。戦略は [認証](/ja/web/auth/)。

Egg の `match` / `ignore` は：公開 / 私有 Router の分割、またはミドルウェア `.skip((ctx) => …)`（skip は Props 型を変えない点に注意）。

## ctx.service → サービス層

Egg の service は `app/service` に置き、実行時に `ctx.service` へ載る：

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

aomex：

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  protected override async onInit(): Promise<void> {
    // 预热连接…
  }

  async list(page: number) {
    return [{ id: 1, name: 'Ada', page }];
  }

  async find(id: number) {
    return { id, name: 'Ada' };
  }

  async create(input: { username: string }) {
    return { id: 1, ...input };
  }
}
```

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  {
    user: () => import('@/services/user.service'),
  },
  // { eager: ['user'] },
);
```

ctx 上の魔法 `service` プロパティはない——明示的に `import { services }`。ライフサイクルと eager は [サービス層](/ja/core/service)。

## 入力検証

Egg では controller で手書き、または egg-validate：

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

aomex ではルールを mount に置き、失敗は自動 422：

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

複数箇所で共有するなら `src/schemas/*.schema.ts`。[バリデータ](/ja/validators/)。

## レスポンスとエラー

| Egg                             | aomex                         |
| ------------------------------- | ----------------------------- |
| `ctx.body = data`               | `ctx.send(data)`              |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)`         |
| `ctx.throw(404)`                | `ctx.throw(404, '…')`         |
| `ctx.redirect`                  | `ctx.redirect`                |
| 統一エラーミドルウェア          | [formatError](/ja/web/errors) |

## プラグイン、拡張、定期タスク

| Egg                               | aomex                                               |
| --------------------------------- | --------------------------------------------------- |
| プラグイン `exports.xxx` が `ctx`/`app` へ | `@aomex/*`、プロジェクト middleware、または Service |
| `app/extend/helper.js`            | 普通のユーティリティを `import`；ctx に載せる必要はない |
| `app/extend/context.js`           | 優先してミドルウェア Props；グローバル declare は本当にサイト全体フィールドがあるときだけ |
| `app/schedule`                    | [Cron](/ja/console/cron) を Console に掛ける        |
| `egg-scripts` / クラスタ          | [マルチプロセスとスケールアウト](/ja/advanced/cluster) |

コマンドと HTTP は同じ `services` 袋を共有できる——移行スクリプトやキャッシュ掃除は [Console コマンド](/ja/console/) に向く。

## 次のステップ

1. [クイックインストール](/ja/starting/installation) — 規約ディレクトリの代わりにスキャフォールド
2. [Web アプリケーション入口](/ja/web/) — config ファイル名簿の代わりに明示設定
3. [HTTP ルート](/ja/web/router) — router.js + controller の代替
4. [サービス層](/ja/core/service) — `ctx.service` の代替
5. [ミドルウェア](/ja/core/middleware) — middleware 名簿と match/ignore の代替
6. [移行ガイド概要](/ja/migrate/)
