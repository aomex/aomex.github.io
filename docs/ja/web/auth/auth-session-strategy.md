---
outline: deep
---

# Session 戦略

ブラウザのログイン状態は **HttpOnly Cookie** に載せる。Cookie には不透明な `sessionId` だけ、ユーザーデータは共有の [`Caching`](/ja/core/cache)（memory / Redis）に置く。SPA がクロスオリジンなら [CORS](/ja/web/middleware/cors)（Cookie 付き）と [CSRF](/ja/web/security/csrf)（クロスサイト書き込み対策）を同時に整える——どちらか欠けるとログイン状態が届かないか、第三者サイトに悪用されやすい。

「同一オリジンまたは信頼できるフロント + サーバーがいつでもセッションを無効化」向き。純モバイル / マシン呼び出しでは [Bearer](/ja/web/auth/auth-bearer-strategy) や [JWT](/ja/web/auth/auth-jwt-strategy) が一般的。

## インストール

Session 戦略は `@aomex/auth` 本体に含まれる。セッション保存には `@aomex/cache`（本番は Redis アダプタ）。クロスオリジン Cookie では CORS / CSRF も。

```bash
pnpm add @aomex/auth @aomex/cache
# クロスオリジン Cookie：pnpm add @aomex/cors @aomex/csrf
# 複数インスタンスでセッション共有：pnpm add @aomex/cache-redis-adapter
```

```typescript
import { AuthSessionStrategy } from '@aomex/auth/session';
```

## 先に CORS と CSRF を載せる

クロスオリジンフロントが Cookie を載せるにはブラウザが要求する：

1. リクエストに `credentials: 'include'`（または XHR の `withCredentials`）
2. 応答に `Access-Control-Allow-Credentials: true`、`Access-Control-Allow-Origin` は**具体ドメイン**（`*` 不可）
3. 書き込みに CSRF ヘッダ。無いと他ページが Cookie を借りて POST できる

`credentials: true` のとき **`origin` を明示必須**。引数なし `cors()` の既定反射は使えない——起動時に throw。CSRF は二重送信 Cookie：読める Cookie `csrfToken` とリクエストヘッダ `x-csrf-token` が一致すると通す。

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:8]
    cors({
      origin: 'https://app.example.com',
      credentials: true,
      allowHeaders: ['Content-Type', 'x-csrf-token'],
    }),
    csrf(),
    routers('./src/routers'),
  ],
});
```

::: tip
ローカルでポートを分けてデバッグするときは `origin` を `http://localhost:5173`（フロント URL）に。`*` は使わない。同一オリジンデプロイ（前後端同 origin）なら `cors()` は省略できるが、CSRF は載せることを推奨。
:::

載せ順：cors → csrf → routers。両方 routers の**前**。エラー応答にも CORS / 直前に発行した CSRF Cookie が付く。

フロントのデータ変更リクエストの典型：

```typescript
const csrfToken = document.cookie
  .split('; ')
  .find((row) => row.startsWith('csrfToken='))
  ?.split('=')[1];

await fetch('https://api.example.com/api/posts', {
  method: 'POST',
  credentials: 'include', // [!code highlight]
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': csrfToken!, // [!code highlight]
  },
  body: JSON.stringify({ title: 'hi' }),
});
```

GET など安全メソッドは既定で CSRF を検証しない。初回アクセスで先に `csrfToken` Cookie（`HttpOnly=false`、JS 可読）が発行される。細則は [CSRF](/ja/web/security/csrf)。

## store、cookie、onLoaded

`cookie.maxAge`（秒）は必須。キャッシュ TTL も同じ。`onLoaded` が cache に保存した Stored を業務上の身元に畳む。ユーザーが無効なら `false` → **401**。

```typescript
import { Auth } from '@aomex/auth';
import { AuthSessionStrategy } from '@aomex/auth/session';
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';

const cache = new Caching(new CacheMemoryAdapter());

const auth = new Auth({
  strategies: {
    session: new AuthSessionStrategy({
      store: cache, // [!code highlight]
      cookie: {
        maxAge: 7 * 24 * 3600,
        // 本番クロスサイトフロントではよく：sameSite: 'none', secure: true
      },
      onLoaded: async (data: { userId: number }) => {
        const user = await findActiveUser(data.userId);
        return user ?? false;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

本番や複数インスタンスでは Redis 等の外部アダプタを載せた同じ `Caching` に換える。[キャッシュ](/ja/core/cache) を参照。

Cookie の既定名は **`sessionId`**。`setCookie` 既定は `httpOnly: true`、`sameSite: 'strict'`。クロスサイトフロント（別ドメインの SPA）では `'none'` と `secure` にし、`name` / `path` / `domain` をフロントが読めるドメインに揃える：

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: {
    // [!code focus:7]
    maxAge: 7 * 24 * 3600,
    name: 'sid',
    path: '/',
    domain: '.example.com',
    sameSite: 'none',
    secure: true,
  },
  onLoaded: async (data: { userId: number }) => {
    const user = await findActiveUser(data.userId);
    return user ?? false;
  },
});
```

アクティブユーザーがすぐ落ちないように **`sliding`** を ON。認証成功のたびキャッシュ TTL 延長と Cookie 再書き込み。複数業務が同じ Redis を共有しキー衝突を避けるとき **`generateCacheKey`** でプレフィックス変更（既定 `auth:session:${sessionId}`）：

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { maxAge: 7 * 24 * 3600 },
  sliding: true, // [!code highlight]
  generateCacheKey: (sessionId) => {
    return `shop:session:${sessionId}`;
  },
  onLoaded: async (data: { userId: number }) => {
    const user = await findActiveUser(data.userId);
    return user ?? false;
  },
});
```

`authorize(ロール)` が要るときは `onAuthorize`（前の完全な戦略例を参照）。

## ログイン、認可、ログアウト

ログインルートに **`authenticate` を載せない**。`strategy.login(ctx, stored)` でキャッシュ書き込みと Cookie 設定（新 `sessionId` を発行。既存 Cookie があれば書き込み成功後に旧セッション削除）。保護 API は `authenticate('session')`、`ctx.auth.session` を読む。

```typescript
const session = auth.strategy('session');

export const publicRouter = new Router({ prefix: '/api' });

// [!code focus:12]
publicRouter.post('/login', {
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const user = await verifyPassword(ctx.body);
    if (!user) {
      return ctx.throw(401, 'invalid credentials');
    }

    await session.login(ctx, { userId: user.id }); // [!code highlight]
    ctx.send({ ok: true });
  },
});

publicRouter.post('/logout', {
  action: async (ctx) => {
    await session.logout(ctx);
    ctx.send(204, null);
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('session')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.session.data); // [!code highlight]
  },
});
```

認証成功後：

```typescript
ctx.auth.session; // { sessionId: string; data: Loaded }
```

`data` は `onLoaded` の戻り値。`logout` はキャッシュ削除と Cookie クリア。`touch` は延長のみでストレージ内容は変えない。権限昇格や機微操作後に id をローテーションするとき `regenerateSessionId(ctx)`（新しい Stored を渡すことも可）。

::: warning
クロスオリジンではフロントが必ず `credentials: 'include'`。無いとブラウザは `sessionId` Cookie を送らず、「ログイン成功したのにすぐ 401」に見える。
:::

## Bearer / JWT との選び方

|            | Session                         | Bearer / JWT                         |
| ---------- | ------------------------------- | ------------------------------------ |
| 資格情報の置き場 | HttpOnly Cookie                 | ヘッダ / ローカルストレージ                        |
| クロスオリジン       | CORS credentials + しばしば CSRF | 一般に `Authorization` のみ             |
| 失効       | キャッシュ削除で足りる                      | Bearer はセッション削除；JWT は短 TTL / ブラックリスト |
| 典型クライアント | ブラウザ SPA / 管理台             | App、オープン API、サービス間                |

同一オリジンの管理台は Session 優先。オープン API は Bearer または JWT。総合入口は [認証](/ja/web/auth/)。

## 関連

- [クロスオリジン CORS](/ja/web/middleware/cors)
- [CSRF](/ja/web/security/csrf)
- [認証](/ja/web/auth/)
- [キャッシュ](/ja/core/cache)
- [Bearer 戦略](/ja/web/auth/auth-bearer-strategy)