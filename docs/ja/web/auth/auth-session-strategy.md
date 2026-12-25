---
outline: deep
---

# Session ストラテジー

**Session**（セッション）はブラウザログインでよくあるやり方です。ログインが成功すると、サーバーはブラウザに Cookie を 1 枚送ります。その後のリクエストでは、ブラウザがこの Cookie を自動で付け、サーバーはそれで誰かを認めます。Cookie とは何か、どんな属性があるかは [MDN Set-Cookie](https://developer.mozilla.org/ja/docs/Web/HTTP/Headers/Set-Cookie) を見てください。

aomex では、Cookie には**不透明な `sessionId` の文字列だけ**を置きます。本当のユーザーデータは共有の [`Caching`](/ja/core/cache)（ローカルは memory、本番は Redis）に置きます。サーバーがキャッシュを消すと、このセッションはすぐ無効になります。JWT 全体を Cookie に入れるのとは別物です。

ブラウザは Cookie を自動で付けるので、クロスサイトのページがあなたのログイン状態を借りて書き込みリクエストを出すことがあります。これが CSRF です。SPA が API と別オリジンなら、[CORS](/ja/web/middleware/cors) を設定し、資格情報の送信を許す必要もあります。どれか欠けると、「ログインは成功したが次の遷移で 401」、または書き込み API が他人のページに悪用される、が起きます。純粋なスマホ App、オープンプラットフォームでは [Bearer](/ja/web/auth/auth-bearer-strategy) や [JWT](/ja/web/auth/auth-jwt-strategy) の方がよくあります。選び方は [認証](/ja/web/auth/) を見てください。

プロジェクトはすでに `pnpm start` できる前提です。以下からパッケージを入れ、ログインを書き、認証を載せると、本機でこうできます。curl でログインし Cookie を保存する → 続けて `/api/me` にアクセスして身分を見る → ログアウトしたあとまたアクセスすると **401**。そのあと必要ならクロスオリジンと CSRF を足します。

## ストラテジーとキャッシュを入れる

Session ストラテジーは `@aomex/auth` にあります。セッションを保存するにはキャッシュのパッケージも要ります。**プロジェクトのルート**で実行します：

```bash
pnpm add @aomex/auth @aomex/cache
```

クロスオリジンの Cookie のときは、さらに入れます：

```bash
pnpm add @aomex/cors @aomex/csrf
```

複数マシンでセッションを共有するときは Redis アダプタを入れます。[キャッシュ](/ja/core/cache) を見てください：

```bash
pnpm add @aomex/cache-redis-adapter
```

## 共有キャッシュを用意する

プロジェクトにまだ `src/services/cache.service.ts` が無ければ、新しく作ります。ローカルはメモリアダプタで足ります。プロセスを再起動するとセッションは消えるので、本機での試しにだけ向きます。

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

本番や複数インスタンスでは、Redis を載せた同じ `cache` に替えてから Session に渡します。そうしないと、ログインが A 機に当たり、次の遷移が B 機に当たり、「ログインしたばかりなのに 401」のようになります。組み合わせの根では `new` は一度だけ、各プラグインが共有し、ストラテジーごとにキャッシュを作らないでください。

## Cookie 内の sessionId をユーザーに替える

`src/auth.ts` を新しく作ります。`store` は必須で、上の `cache` を渡します。`cookie.maxAge` も必須で、単位は**秒**です。同時に、キャッシュ内のこのセッションの生存時間でもあります。下では `7 * 24 * 3600` と書くので、7 日です。

`onLoaded` は「ログイン時に保存したデータ」を業務の身分にまとめます。仮引数に保存の型を書いてください。ユーザーがすでに退会しているときは `false` を返し、結果は **401** です。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthSessionStrategy } from '@aomex/auth/session';
import { cache } from '@/services/cache.service';

type Stored = { userId: number };
type Loaded = { userId: number; email: string; role: number };

const demoUsers = new Map<number, Loaded>([
  [1, { userId: 1, email: 'ada@example.com', role: 1 }],
]);

export const auth = new Auth({
  strategies: {
    session: new AuthSessionStrategy({ // [!code focus:13]
      store: cache,
      cookie: {
        maxAge: 7 * 24 * 3600,
      },
      onLoaded: async (data: Stored) => {
        const user = demoUsers.get(data.userId);
        return user ?? false;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

Cookie の既定名は **`sessionId`** です。`setCookie` は既定で `httpOnly: true`（フロントの JS は読めず、XSS でセッションを盗まれるリスクを下げる）、`sameSite` は Strict です。ログインだけ求め、ロールは制限しないときは、`onAuthorize` を書かなくてよいです。

## ログイン、自分を見る、ログアウト

`src/routers/account.router.ts` を新しく作ります。ログインもログアウトも `authenticate` を載せないでください。ログイン時はまだセッションが無く、ログアウト時はセッションがすでに壊れていても Cookie を消せるべきです。

ログインが成功したら `auth.strategy('session').login(ctx, stored)` を呼びます。キャッシュへ書き、`Set-Cookie` します。保存する形は `onLoaded` の仮引数と一致する必要があり、ここでは `{ userId }` です。

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth } from '@/auth';

const demoUser = {
  id: 1,
  email: 'ada@example.com',
  password: 'secret',
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:30]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, 'メールアドレスまたはパスワードが正しくありません');
    }

    await auth.strategy('session').login(ctx, { userId: demoUser.id });
    ctx.send({ ok: true });
  },
});

publicRouter.post('/logout', {
  action: async (ctx) => {
    await auth.strategy('session').logout(ctx);
    ctx.send(204, null);
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('session')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.session.data);
  },
});
```

認証が成功すると、`ctx.auth.session` は `{ sessionId, data }` です。`data` は `onLoaded` の戻り値なので、上の `/me` はメールとロールも一緒に送ります。`sessionId` をトークンとしてフロントへ返さないでください。

ログイン時のリクエストがすでに古い Cookie を持っている場合、新しいセッションの書き込みが成功したあと古いセッションを消し、古い id が使い続けられないようにします。

## curl で Cookie を保存してからアクセスする

先に、アプリが**まだ**グローバルで `csrf()` を載せていないことを確認します。スキャフォールドがすでに載せていると、POST ログインは 403 になります。先に次の節「ブラウザのクロスオリジン」で CSRF ヘッダを付けるか、いったん `src/web.ts` の mount から csrf を外して curl を試します。

```bash
pnpm start
```

Cookie ジャーでログインします（`-c` はサーバーが送った Cookie をファイルへ保存します）：

```bash
curl -s -c /tmp/aomex-session.txt -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

成功時の本文は `{ "ok": true }` です。`/tmp/aomex-session.txt` を開くと、名前が `sessionId` の Cookie が見えるはずです。続けて `-b` でそれを付けてアクセスします：

```bash
curl -s -b /tmp/aomex-session.txt http://localhost:3000/api/me
```

成功時はだいたい次のとおりです：

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

Cookie 無しで `/me` にアクセスすると **401** です：

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me
```

ログアウトしたあとまたアクセスしても、401 のはずです：

```bash
curl -s -b /tmp/aomex-session.txt -c /tmp/aomex-session.txt \
  -X POST http://localhost:3000/api/logout
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/aomex-session.txt \
  http://localhost:3000/api/me
```

[エラー形式](/ja/web/errors) を載せていないとき、401 の本文はよく `Unauthorized` です。メールまたはパスワードが違うとき、ログイン API も 401 で、本文はだいたい `メールアドレスまたはパスワードが正しくありません` です。

## ブラウザがクロスオリジンのときは CORS と CSRF を載せる

フロントのページと API が同じ origin でないとき（例えばページが `http://localhost:5173`、API が `http://localhost:3000`）、次を同時に満たします：

1. フロントのリクエストは `credentials: 'include'`（または XHR の `withCredentials`）と書く
2. サーバーの CORS は `credentials: true` を開き、`origin` は**具体的なフロントのアドレス**と書き、`*` にはできない
3. 書き込み操作は CSRF ヘッダを付ける。さもなければ他人のサイトもあなたの Cookie を借りて POST できる

`credentials: true` のときは `origin` を明示する必要があります（本機なら `allowLocalhost: true` も可）。引数なし `cors()` の既定の反射にはもう頼れず、起動時またはリクエスト段階で投げます。CSRF はダブルサブミットです。ブラウザが読める Cookie `csrfToken` は、リクエストヘッダ `x-csrf-token` と一致する必要があります。細則は [CSRF](/ja/web/security/csrf) を見てください。

`src/web.ts` を開き、CORS、CSRF を `routers` の**前**に載せます：

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors({
      origin: 'http://localhost:5173',
      credentials: true,
      allowHeaders: ['Content-Type', 'x-csrf-token'],
    }),
    csrf(),
    routers('./src/routers'),
  ],
});
```

ローカルでポートを分けるときは、`origin` を自分のフロントのアドレスに替えます。前後がすでに同一サイト（同じ origin）なら CORS は載せなくてよいですが、CSRF は載せたままがおすすめです。載せ方が逆（csrf が routers の後ろ）だと、エラー応答に発行したばかりの Cookie が付かず、フロントは token が欠けたままになります。

フロントは先に GET を送り、`csrfToken` を読み、書き込みリクエストに付けます：

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  return row?.slice('csrfToken='.length);
}

await fetch('http://localhost:3000/api/login', {
  method: 'POST',
  credentials: 'include', // [!code highlight]
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ email: 'ada@example.com', password: 'secret' }),
});
```

GET などの安全なメソッドは、既定で CSRF を検証しません。`csrf()` を載せたあと、curl で POST するときも、先に GET して Cookie を取り、同じ値を `x-csrf-token` に入れます。さもなければ **403** です。

クロスオリジンではフロントが必ず `credentials: 'include'` にします。さもなければブラウザは `sessionId` を付けず、「ログイン API は 200、直後の `/me` は 401」のように見えます。

## Cookie 名、ドメイン、SameSite

クロスサイトのフロント（ページと API のサイトが違う）では、`sameSite` を `'none'` にし、`secure: true` を開きます（HTTPS だけ）。同時に `name` / `path` / `domain` を、フロントが Cookie を付けられるドメインに揃えます。ローカルの `http://localhost` では `none` + `secure` を開かないでください。ブラウザが Cookie を直接捨てることがあります。

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { // [!code focus:8]
    maxAge: 7 * 24 * 3600,
    name: 'sid',
    path: '/',
    domain: '.example.com',
    sameSite: 'none',
    secure: true,
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

Cookie 名を変えたあと、OpenAPI 内の session 方案も追従します。ログアウトで Cookie を消すときは、設定した `path` / `domain` が付くので、ログインとログアウトは同じ属性を使います。

## スライド延長、キャッシュキー、id の入れ替え

ユーザーが操作し続けているのに突然切断されるときは、**`sliding`** を開きます。認証が成功するたびに、キャッシュの TTL と Cookie の期限を計算し直します。既定は `false` で、ログイン時刻から固定の `maxAge` 秒後に無効になります。

複数の業務が 1 つの Redis を共有し、キーの衝突が怖いときは、**`generateCacheKey`** で接頭辞を替えます。設定しないとき、既定のキーは `auth:session:` に `sessionId` を足したものです。

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { maxAge: 7 * 24 * 3600 },
  sliding: true, // [!code highlight]
  generateCacheKey: (sessionId) => {
    return `shop:session:${sessionId}`;
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

延長だけしたい、保存内容は変えないときは、既存のセッションに対して `touch(ctx)` を呼びます。有効なセッションが無いときは `false` を返します。

ログインのあと権限が変わったとき（例えば二次検証を終えたばかり）は、新しい `sessionId` に替え、古い id が他人に使い続けられないようにします。`regenerateSessionId(ctx)` を呼びます。新しい Stored も渡せ、id を替えると同時に保存を更新できます。有効なセッションが無いときは `false` を返します。

```typescript
privateRouter.post('/elevate', {
  action: async (ctx) => {
    const nextId = await auth.strategy('session').regenerateSessionId(ctx); // [!code highlight]
    if (!nextId) {
      return ctx.throw(401);
    }
    ctx.send({ ok: true });
  },
});
```

## Session と Bearer / JWT の役割分担

|  | Session | Bearer / JWT |
| --- | --- | --- |
| 資格情報をどこに置くか | HttpOnly Cookie | ヘッダ、またはフロントが自分で保存 |
| クロスオリジン | CORS の credentials が要る。書き込みはよく CSRF も要る | 普通は `Authorization` だけ |
| 無効化 | キャッシュを消せばよい | Bearer はセッションを消す。JWT は短い期限かブラックリスト |
| 典型的なクライアント | ブラウザの管理画面 | App、オープンプラットフォーム、サービス同士 |

同一サイトの管理画面は Session を優先します。公開 API は Bearer または JWT を優先します。
