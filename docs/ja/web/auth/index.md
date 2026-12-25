---
outline: deep
---

# 認証

API がリクエストを受け取ったとき、先に二つのことをはっきりさせることが多いです。**認証**は「このリクエストは誰が出したか」を確かめること、**認可**は「この人はこの操作をしてよいか」を確かめることです。未ログイン、または資格情報が無効なときは、だいたい **401**（ログインへ）を返します。人は分かったがロールや権限が足りないときは、だいたい **403**（アカウントを替える、または管理者に頼む）を返します。

`@aomex/auth` はよくある資格情報の取り方を、同じ `Auth` インスタンスにまとめます。ルートに `authenticate`（身分の検証）と `authorize`（権限の制限）を載せ、業務では `ctx.auth` で、すでに認めた身分を読みます。このページは、クライアントの種類ごとにどの一式を使うかを選ぶ手助けをします。選んだら対応するページを開き、インストールから curl やブラウザでの確認まで進めます。プロジェクトがまだ `pnpm start` できないときは、先に [クイックインストール](/ja/starting/installation) を見てください。ルートの書き方、アプリへの載せ方は [API ルート](/ja/web/router) を見てください。

## クライアントに合わせて一式を選ぶ

クライアントによって「資格情報をどこに置くか」が違います。まず自分のクライアントに当てはめ、それから専用ページを開きます：

| クライアントの形 | どの一式 | 資格情報はよくどこに置くか | サーバーがさらにやること |
| --- | --- | --- | --- |
| スマホ App、前後分離の SPA、サーバー自身がランダムな token を発行 | [Bearer](/ja/web/auth/auth-bearer-strategy) | リクエストヘッダ `Authorization: Bearer <token>` | サーバーが token → ユーザーを保存し、いつでも無効にできる |
| ブラウザの管理画面、同一サイトまたは信頼できるフロント。Cookie が自動で付くことを望む | [Session](/ja/web/auth/auth-session-strategy) | HttpOnly Cookie 内の `sessionId` | ユーザーデータはキャッシュにあり、ログアウトで消す |
| オープンプラットフォーム、協力先のスクリプト、マシン同士 | [API Key](/ja/web/auth/auth-api-key-strategy) | リクエストヘッダ `x-api-key`（生の鍵） | 1 本の鍵が 1 つのアプリ身分に対応 |
| ゲートウェイやサービス自身が署名を検証し、DB 照会を減らしたい | [JWT](/ja/web/auth/auth-jwt-strategy) | 同じくよく `Authorization: Bearer <jwt>` | トークン自身がクレームを持ち、失効には別の手当てが要る |
| ユーザーが「Google / GitHub でログイン」を押す | [OAuth2 クライアント](/ja/web/auth/oauth2-client) | 相手の認可ページへ飛び、コールバック後に上のどれかを自分で発行 | このパッケージは Auth ストラテジー**ではない** |

同じプロジェクトで複数を同時に登録できます。例えばユーザー API は Bearer、オープンプラットフォームは API Key。このとき `Auth` 内のストラテジー名は `authenticate('bearer')` と揃え、別の Router 接頭辞に分け、一群の API が二種類の資格情報を混ぜないようにします。

第三者ログインは、相手からこの人を認めるだけです。コールバックが成功したあと、やはり自分で Bearer / JWT を発行するか、Session の `login` を呼びます。その後の業務 API は `authenticate` を使い続けます。登録、パスワード再設定に使う SMS やメールの確認コードは、ログインストラテジーそのものではありません。[ワンタイム確認コードチャレンジ](/ja/web/security/otp-challenge) を見てください。

## 各ストラテジーのパッケージ

選んだストラテジーに合わせて、**プロジェクトのルート**で実行します。専用ページでもう一度、完全なコマンドを書きます。

```bash
pnpm add @aomex/auth
# JWT は別に：
# pnpm add @aomex/auth-jwt-strategy
# Session にはキャッシュも必要（クロスオリジンの Cookie なら CORS / CSRF も）：
# pnpm add @aomex/cache
# pnpm add @aomex/cors @aomex/csrf
# 第三者の認可コードログイン：
# pnpm add @aomex/oauth2-client @aomex/cache
```

`@aomex/auth` にはすでに Bearer、Session、API Key の 3 つが入っており、サブパスから import します：`@aomex/auth/bearer`、`@aomex/auth/session`、`@aomex/auth/api-key`。JWT は別パッケージ `@aomex/auth-jwt-strategy` です。

## ストラテジーを登録し、ルートに載せる

`Auth` はストラテジーの登録先です。各ストラテジーを `strategies` に入れ、キー名があとで使う名前になります。`authenticate('bearer')` はミドルウェアを返します。**mount はミドルウェアやルートをアプリに載せること**です。身分を検証したあと、`ctx.auth.bearer` にデータが入ります。

ログイン API そのものには `authenticate` を載せないでください。このときユーザーにはまだ資格情報が無く、載せると永遠に 401 になります。ログインが成功したら、action で `auth.strategy('名前')` からストラテジーのインスタンスを取り、token を発行するか、Session の `login` を呼びます。

一群の API がすべて先にログイン必須なら、`authenticate` を Router に載せます：

```typescript
const router = new Router({
  prefix: '/api',
  mount: [auth.authenticate('bearer')],
});
```

ある 1 本がさらに高いロールを求めるときは、`authorize` も載せます。第 2 引数の型は、そのストラテジーに書いた `onAuthorize` から来ます（数字でも権限コードでもよい）。`onAuthorize` を書かずに `authorize` を載せると **403** になります。

同じルートで先にログインし、それから権限を制限するときは、チェーンで書き、ミドルウェアを 1 回少なく載せられます：

```typescript
router.post('/admin/reboot', {
  mount: [auth.authenticate('bearer').authorize(99)], // [!code highlight]
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

`authorize` だけ載せ、先に `authenticate` するのを忘れると、実行時は型のように面倒を見てくれません。身分はまだ `ctx.auth` に書かれておらず、権限検査は合いません。上のチェーンを優先するか、先に `authenticate`、それから `authorize` します。

上の 2 つは載せ方の示しです。貼って使えるログイン、認証、curl での確認は、各専用ページにあります。

## 公開 API は別に置く

| どこに載せるか | 向いている場面 |
| --- | --- |
| `Router.mount` | この一群の API がすべてログイン必須 |
| 1 本のルートの `mount` | 一部だけ公開、またはより厳しい認可。公開 API と同じファイルに書くとき |
| `WebApp.mount` | ほぼサイト全体がログイン必須。ヘルスチェックは認証無しの Router を別に開く |

公開 API を、すでに認証済みの Router へ無理に入れないでください。`authenticate` の無い Router を別に置く方が、あちこち skip するより保守しやすいです。繰り返し出る `authorize(...)` は定数にできます。ヘルスチェックが認証を通したくないときは、ミドルウェアに `.skip` を付けることもできます。[ミドルウェア](/ja/core/middleware) を見てください。

未ログインは **401**、ログイン済みだが権限不足は **403**。同じ意味に混ぜないでください。[OpenAPI](/ja/openapi/) を生成するときは、本番と同じ `WebApp` を `generateOpenapi({ app })` に渡し、ドキュメントの security が実際の載せ方と揃うようにします。`authenticate` を載せた操作には自動で **401** が付き、さらに `authorize` を載せると **403** が足されます。外側に [エラー形式](/ja/web/errors) があるなら、エラーの形はグローバルなエンベロープに揃います。無ければ標準のステータス文言を使います。ルートですでに同じステータスの `response()` を手書きしているなら、上書きしません。

プロトコルが特殊で、既存のストラテジーが合わないときは、[カスタム認証ストラテジー](/ja/advanced/auth-strategy) を見てください。Cookie セッションは Session をそのまま使い、自分で一式を書き直さないでください。
