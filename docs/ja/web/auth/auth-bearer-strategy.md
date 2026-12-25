---
outline: deep
---

# Bearer ストラテジー

**Bearer** はよくある HTTP の資格情報の取り方です。クライアントはリクエストヘッダに `Authorization: Bearer <token>` と書き、サーバーは後ろの token を取り出し、「これはどのユーザーか」に替えます。仕様は [RFC 6750](https://datatracker.ietf.org/doc/html/rfc6750)。リクエストヘッダそのものの説明は [MDN Authorization](https://developer.mozilla.org/ja/docs/Web/HTTP/Headers/Authorization) を見てください。

aomex では、この token は**不透明**です。自身はユーザー情報を持たず、サーバーはキャッシュやデータベースで照会する必要があります。見つからない、ヘッダが無い、形式が違う、はどれも未ログインで、**401** を返します。トークン自身にクレームを持たせ、サーバーの DB 照会を減らしたいなら [JWT ストラテジー](/ja/web/auth/auth-jwt-strategy) を見てください。ただし JWT で特定の 1 枚をいつでも無効にするには、短い有効期限かブラックリストが普通は要ります。いくつかのストラテジーからどう選ぶかは [認証](/ja/web/auth/) を見てください。

プロジェクトはすでに `pnpm start` できる前提です。ルートの書き方は [API ルート](/ja/web/router) を見てください。以下からパッケージを入れ、ログインを書き、認証を載せると、本機でこうできます。ログインして token を取る → ヘッダを付けて `/api/me` にアクセスし、自分の身分 JSON を見る → ヘッダ無し、または token が無効なときは **401** を見る。

## 本体パッケージを入れる

Bearer は `@aomex/auth` に付いています。**プロジェクトのルート**で実行します：

```bash
pnpm add @aomex/auth
```

import はサブパスを使います：

```typescript
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';
```

## token をユーザーに替える

`src/auth.ts` を新しく作ります。ここではメモリの `Map` で「token → ユーザー」を模擬し、本機ですぐ通せるようにします。プロセスを再起動すると Map は空になります。公開時は Redis やデータベースに替えてください。[キャッシュ](/ja/core/cache) を見てください。

`onLoaded` は必須のコールバックです。ストラテジーがリクエストから token を取り出したあと、あなたが業務の身分に替えます。ユーザーが見つからないときは `false` を返し、フレームワークは **401** を返します。クライアントにはっきりした理由を伝えたいときは、`AuthError` を返すか投げます（やはり 401 ですが、あなたの文言が付きます）。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

type SessionUser = { userId: number; email: string; role: number };

/** デモ用：token → ユーザー。本番では Redis / データベースに替える */
export const sessions = new Map<string, SessionUser>();

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => { // [!code focus:7]
        const user = sessions.get(token);
        if (!user) {
          return false;
        }
        return user;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

`onAuthorize` はロールを制限するために使います。ここでは数字が大きいほど権限が高い、と約束します。`authorize('bearer', 10)` は少なくとも 10 が必要、という意味です。「ログインしていれば入れる」だけでロールを制限しないときは、`onAuthorize` 全体を書かなくてよいです。インスタンスメソッドとして書くときは、`this.getIdentity()` で `onLoaded` が返したオブジェクトを取り出します。

「先に権限の引数を受け、それから判定関数を返す」書き方もできます。二通りのうち一方だけ選び、型は書き方に従います：

```typescript
onAuthorize: (minRole: number) => {
  return (identity) => {
    return identity.role >= minRole;
  };
},
```

既定では `Authorization` ヘッダだけから読み、`Bearer`、空白、token の 2 段である必要があります。`Bearer` を書き忘れた、または途中に空白が多いと、どちらも 401 です。

## ログインで token を出し、プライベート API で検証する

`src/routers/account.router.ts` を新しく作ります。ログインルートには `authenticate` を載せないでください。まだ token が無い人が永遠に入れなくなります。

`signature('sha256', user.id)` はランダムな token を生成します。第 2 引数にユーザー id を置け、ドメインを分けるために使えます。JWT ではありません。発行したあと、token を自分の `sessions`（または Redis）に保存する必要があります。そうしないと次の `onLoaded` で見つかりません。

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth, sessions } from '@/auth';

/** デモアカウント。本番では庫を照会し、パスワードハッシュを検証する。平文パスワードをコードに書かない */
const demoUser = {
  id: 1,
  email: 'ada@example.com',
  password: 'secret',
  role: 1,
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:35]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, 'メールアドレスまたはパスワードが正しくありません');
    }

    const token = auth.strategy('bearer').signature('sha256', demoUser.id);
    sessions.set(token, {
      userId: demoUser.id,
      email: demoUser.email,
      role: demoUser.role,
    });
    ctx.send({ token });
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('bearer')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.bearer.data);
  },
});

privateRouter.delete('/posts/:id', {
  mount: [auth.authorize('bearer', 10)],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

`src/web.ts` ですでに `routers('./src/routers')` でルートディレクトリを載せていることを確認します。スキャフォールドは `*.router.ts` を自動で走査するので、2 つの Router はどちらも効きます。

認証が通ると、`ctx.auth.bearer` の形は `{ token, data }` です。`token` はリクエストの原文、`data` は `onLoaded` が返したオブジェクトです。業務でユーザー情報を読むときは `ctx.auth.bearer.data` を使い、`ctx.auth.bearer` 全体をユーザーだと思わないでください。

`/posts/:id` は `role >= 10` を要求します。デモアカウントの `role` は 1 なので、この本は **403** になります。わざとそうして、「ログイン済みだが権限不足」を見せるためです。

`/posts/:id` には `authorize` だけを載せています。前の Router ですでに `authenticate('bearer')` が走っていることに依存します。`authorize` だけ載せ、先に認証しないと、実行時は面倒を見てくれません。

## curl でログインと失敗を通す

プロジェクトのルートで起動します：

```bash
pnpm start
```

端末には、サービスが `3000` ポートで待ち受けているのが見えるはずです（`PORT` を変えたなら、下のアドレスも一緒に変えます）。

先にログインし、返ってきた token を控えます：

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

成功時はだいたい次のとおりです：

```json
{ "token": "長い十六進の文字列" }
```

メールまたはパスワードが違うときは **401** で、本文はだいたい `メールアドレスまたはパスワードが正しくありません` です。[エラー形式](/ja/web/errors) を載せていないとき、本文はプレーンテキスト。載せていると、設定した JSON になります。

続けて token を付けて自分の資料にアクセスします（`<token>` を前の手順の値に替える）：

```bash
curl -s http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>"
```

成功時はだいたい次のとおりです：

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

下の失敗はそれぞれ一度試し、あとで症状から切り分けやすくします：

```bash
# ヘッダ無し → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# token だけ書き、Bearer が無い → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H "Authorization: <token>"

# ログイン済みだが role が足りない → 403
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE http://localhost:3000/api/posts/1 \
  -H "Authorization: Bearer <token>"
```

`formatError` を載せていないとき、401 の本文はよく `Unauthorized`、403 はよく `Forbidden` です。第 1 手順で 404 になったら、先にルートファイルが走査されたか、接頭辞を `/api` と書いたかを確認します。

## token は query や Cookie からも取れる

既定では `Authorization: Bearer <token>` だけを認め、これが本番の第一選択です。埋め込みページ、ファイルダウンロード、SSE は、このヘッダを独自に付けられないことがあります。そのときは配列の順で query / cookie / body を足します。ストラテジーは左から試し、1 つヒットしたら止まります。

query と body はアクセスログ、Referer、プロキシの記録に入りやすいので、避けられるなら避けます。cookie の案は自分で HttpOnly / Secure を付け、書き込み操作ではやはり [CSRF](/ja/web/security/csrf) を考えます。

`src/auth.ts` でストラテジーに `tokenLoaders` を足します：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [ // [!code focus:4]
    { type: 'header', key: 'authorization' },
    { type: 'query', key: 'access_token' },
  ],
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

`Authorization` を付けられないが、ブラウザは Cookie を書けるとき：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'cookie', key: 'access_token' }], // [!code highlight]
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

ごく少数の古いクライアントは、token を JSON 本文のあるフィールドに置きます。アプリは既定で JSON を解析するので、`type: 'body'` で読めます。フィールド名は `key` と一致させます：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'body', key: 'access_token' }],
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

`type: 'header'` は `Bearer <token>` の 2 段だけを認め、生の token を `authorization` に設定しないでください。生の鍵は [API Key ストラテジー](/ja/web/auth/auth-api-key-strategy) を使います。

## ログアウト時にこの票を消す

Bearer の無効化は、「サーバーがこの token をもう見つけられない」ことです。デモではログアウトルートを足せます。`ctx.auth.bearer.token` から今の token を取り、Map（または Redis）から消します。そのあと同じ token で `/me` にアクセスすると 401 になります。

```typescript
privateRouter.post('/logout', {
  action: async (ctx) => {
    sessions.delete(ctx.auth.bearer.token); // [!code highlight]
    ctx.send(204, null);
  },
});
```

`onLoaded` が `false` を返すのは未ログインを意味します。普通の業務例外で代用しないでください。500 になりやすく、クライアントはサービスが落ちたと思い込みます。自己完結の JWT は [JWT ストラテジー](/ja/web/auth/auth-jwt-strategy) を使い、JWT の文字列を不透明な Bearer として `Map` で探さないでください。

OpenAPI を生成するときは、`auth.authenticate('bearer')` を載せた同じ `WebApp` を `generateOpenapi({ app })` に渡し、ドキュメントに Bearer のセキュリティ方案が出るようにします。[OpenAPI を生成する](/ja/openapi/) を見てください。

ブラウザの管理画面は、セッションを HttpOnly Cookie に置くことがよりよくあります。[Session ストラテジー](/ja/web/auth/auth-session-strategy) を見てください。
