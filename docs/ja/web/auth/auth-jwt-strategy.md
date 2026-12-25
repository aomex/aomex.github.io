---
outline: deep
---

# JWT ストラテジー

**JWT**（JSON Web Token）は、点で 3 段に分かれたテキストです。真ん中の段はクレーム（payload）で、例えばユーザー id、ロール。最後の段は署名です。サーバーが鍵で署名を検証したあと、これらのクレームが改ざんされていないと信じられます。仕様は [RFC 7519](https://datatracker.ietf.org/doc/html/rfc7519)。入門の説明は [jwt.io Introduction](https://jwt.io/introduction) を見てください。リクエストはやはりよく `Authorization: Bearer <token>` に置き、ヘッダの形式は [MDN Authorization](https://developer.mozilla.org/ja/docs/Web/HTTP/Headers/Authorization) を見てください。

[Bearer ストラテジー](/ja/web/auth/auth-bearer-strategy) と違う点：JWT は**自己完結**で、サーバーは署名検証が通ったあと、毎回 Redis でセッションを探す必要はありません。代償として、すでに出した票は、期限まで既定で有効なままです。特定の 1 枚をすぐ無効にするには、短い有効期限、リフレッシュトークン、または自分でブラックリストを持つ必要があります。payload は誰でも解いて読めるので、パスワードは入れないでください。サーバーがいつでも任意のセッションを消したいなら、Bearer + セッション保存の方が普通は楽です。選び方の対照は [認証](/ja/web/auth/) を見てください。

プロジェクトはすでに `pnpm start` できる前提です。以下からパッケージを入れ、ログインを書き、認証を載せると、本機でこうできます。ログインして JWT を取る → ヘッダを付けて `/api/me` にアクセスし、身分 JSON を見る → ヘッダ無し、署名が違う、または期限切れのときは **401** を見る。

## JWT パッケージを入れ、鍵を用意する

JWT ストラテジーは独立パッケージにあり、本体の `@aomex/auth` も必要です。**プロジェクトのルート**で実行します：

```bash
pnpm add @aomex/auth @aomex/auth-jwt-strategy
```

対称鍵（同じ `secret` で発行も検証もする）はモノリスのサービスに向きます。プロジェクトルートの `.env` に、十分長いランダム文字列を 1 行書きます。例えば：

```bash
JWT_SECRET=少なくとも32文字のランダム文字列に替える
```

スキャフォールドの起動スクリプトは `.env` を読みます。本番の鍵をリポジトリへコミットしないでください。

## 署名検証のあと、身分を ctx.auth.jwt に置く

`src/auth.ts` を新しく作ります。`onVerified` は署名検証が成功したあとに呼ばれます。ここで庫を照会し、ユーザーがまだいるか、封じられていないかを確認できます。通らなければ `false` を返します（**401**）。返したオブジェクトはそのまま `ctx.auth.jwt` に入ります。JWT には `{ token, data }` の一段が**無く**、Bearer とは違います。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

export const auth = new Auth({
  strategies: {
    jwt: new AuthJwtStrategy({
      secret: process.env.JWT_SECRET ?? 'dev-only-change-me',
      onVerified: (payload: { sub: string; roles?: string[] }) => { // [!code focus:6]
        return {
          userId: String(payload.sub),
          roles: payload.roles ?? [],
        };
      },
      onAuthorize(level: number) {
        const identity = this.getIdentity();
        return identity.roles.includes('admin') || level <= 1;
      },
    }),
  },
});
```

`process.env.JWT_SECRET ?? 'dev-only-change-me'` は、ローカルで先に通すための便宜です。公開時は本当の環境変数に替える必要があります。そうしないと誰でもトークンを偽造できます。

`onAuthorize` の書き方は Bearer と同じです。インスタンスメソッドでは `this.getIdentity()` を使うか、「先に引数を受け、それから判定関数を返す」と書きます。ここでの約束はこうです。`authorize('jwt', 1)` は普通のログインユーザーで足りる。管理者を求めるときはより大きい `level` を渡し、身分に `admin` ロールが必要です。「JWT が検証できれば通す」だけなら、`onAuthorize` は書かなくてよいです。

`onVerified` の仮引数に payload の型を書いてください（上の `{ sub: string; roles?: string[] }`）。こうすると発行と読み取りで TypeScript が揃います。

## ログインで発行し、プライベート API で票を検証する

`src/routers/account.router.ts` を新しく作ります。ログインルートには `authenticate` を載せないでください。発行は `auth.strategy('jwt').signature(payload, { expiresIn: '7d' })` を使います。第 2 引数は jsonwebtoken の発行オプションで、`expiresIn` は秒数、または `'7d'`、`'2h'` のような文字列です。期限を書かない票はずっと有効なので、本番ではそうしないでください。

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth } from '@/auth';

const demoUser = {
  id: '1',
  email: 'ada@example.com',
  password: 'secret',
  roles: ['user'],
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:27]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, 'メールアドレスまたはパスワードが正しくありません');
    }

    const token = auth.strategy('jwt').signature(
      { sub: demoUser.id, roles: demoUser.roles },
      { expiresIn: '7d' },
    );
    ctx.send({ token });
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('jwt')],
});

privateRouter.get('/me', {
  mount: [auth.authorize('jwt', 1)],
  action: async (ctx) => {
    ctx.send({ userId: ctx.auth.jwt.userId, roles: ctx.auth.jwt.roles });
  },
});
```

`src/web.ts` がすでに `routers('./src/routers')` していることを確認します。

成功後、身分を読むときは `ctx.auth.jwt.userId` を使い、`ctx.auth.jwt.data.userId` とは書かないでください。Bearer から移ると、ここでパスを取り違えやすいです。

| ストラテジー | `ctx.auth[名前]` は何か |
| --- | --- |
| Bearer | `{ token, data }`。ユーザーは `data` の中 |
| JWT | `onVerified` の戻り値そのもの |

JWT の payload は Base64 だけで、暗号化ではありません。ブラウザやログでも解けます。識別子とロールだけを置き、パスワードや身分証番号は入れないでください。

## curl で成功と 401 を見る

```bash
pnpm start
```

ログイン：

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

成功時は `{ "token": "3 段の JWT" }` を返します。真ん中の段を [jwt.io](https://jwt.io) にコピーすると `sub`、`roles`、`exp` が見え、payload が暗号化されていないことも直感的に分かります。

票を付けてアクセス：

```bash
curl -s http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>"
```

成功時はだいたい `{ "userId": "1", "roles": ["user"] }` です。

続けて失敗を試します：

```bash
# ヘッダ無し → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# token の最後の 1 文字を適当に変える → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>x"
```

[エラー形式](/ja/web/errors) を載せていないとき、401 の本文はよく `Unauthorized` です。`onVerified` で `false` を返したとき（例えばユーザーがすでに退会した）も 401 です。ログイン API でメールまたはパスワードが違うときも 401 で、本文はだいたい `メールアドレスまたはパスワードが正しくありません` です。

## アルゴリズムと audience を固定する

本番ではアルゴリズムを固定し、必要に応じて `audience` / `issuer` を照合するのがおすすめです。想定外のアルゴリズムや、他人向けの票を受けないためです。`verifyOptions` は発行時と一致する必要があります。`signature` に `audience: 'api'` と書いたなら、ここにも同じ値を書きます。さもなければ一律 401 です。

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' }, // [!code highlight]
  onVerified: (payload: { sub: string; jti?: string; roles?: string[] }) => {
    if (payload.jti && isRevoked(payload.jti)) {
      return false;
    }
    return {
      userId: String(payload.sub),
      roles: payload.roles ?? [],
    };
  },
});
```

対応する発行にも同じ `audience` を付け、ブラックリストが必要なときは各票に `jwtid` を与えます：

```typescript
auth.strategy('jwt').signature(
  { sub: demoUser.id, roles: demoUser.roles },
  { expiresIn: '7d', audience: 'api', jwtid: crypto.randomUUID() },
);
```

`isRevoked` は自分で実装します（メモリの Set または Redis）。ブラックリストのキーは `jti` がおすすめです。ログアウトやパスワード変更時にその id を記録し、期限を付け、集合が無限に増えないようにします。

署名検証が突然すべて 401 になったら、先にサーバー時刻が大きくずれていないかを見ます。期限の判定は本機の時計に依存します。

## Cookie や query から票を取る

既定ではやはり `Authorization` の Bearer から取ります。SPA が JWT を Cookie に置く、またはデバッグで query に置くときは、`tokenLoaders` を足します（左から試し、ヒットしたら使う）。規則は Bearer と同じです。header は 2 段である必要があり、query はログに入りやすいです。

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' },
  tokenLoaders: [ // [!code focus:4]
    { type: 'header', key: 'authorization' },
    { type: 'cookie', key: 'access_token' },
  ],
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

Cookie 案の書き込み操作は、やはり [CSRF](/ja/web/security/csrf) を考えます。ブラウザのログイン状態で、Cookie に不透明なセッション id だけを置きたいなら [Session ストラテジー](/ja/web/auth/auth-session-strategy) を使います。

## 非対称鍵、および古い鍵の輪番

複数サービスで票を検証し、発行側が秘密鍵を単独で保管するときは、`publicKey` + `privateKey` に変え、`secret` はもう書きません。発行も検証も同じアルゴリズムを指定します。例えば `RS256`。

```typescript
import { readFileSync } from 'node:fs';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

const jwt = new AuthJwtStrategy({ // [!code focus:8]
  publicKey: readFileSync('public.pem'),
  privateKey: readFileSync('private.pem'),
  verifyOptions: { algorithms: ['RS256'] },
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});

const token = jwt.signature(
  { sub: '1' },
  { expiresIn: '7d', algorithm: 'RS256' },
);
```

`secret` や公開鍵を替えたあと、古い票は既定ですべて 401 になります。まだ期限切れでない古い票に移行期間を与えたいなら、古い鍵を `legacySecretOrPublicKey` に入れます（配列で、順に試す）：

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  legacySecretOrPublicKey: [process.env.JWT_SECRET_OLD!], // [!code highlight]
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

移行期間が終わったら古い鍵の設定を消すと、古い票は無効になります。アルゴリズムと輪番は、このページで先に設定し終えます。資格情報の取り方が特殊で、既存の JWT ストラテジーが合わないときだけ、[カスタム認証ストラテジー](/ja/advanced/auth-strategy) を見てください。

OpenAPI を生成するときは同じ `WebApp` を渡し、ドキュメントに JWT Bearer の方案が出ます。[OpenAPI を生成する](/ja/openapi/) を見てください。
