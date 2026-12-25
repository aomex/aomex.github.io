---
outline: deep
---

# CSRF 防護

ブラウザがあなたのサイトにアクセスするとき、そのサイトの Cookie を自動で付けます。ユーザーがすでにログインしていれば、ログイン Cookie も付きます。このとき攻撃者のページがブラウザにあなたの API へ POST させると、サーバーは「本人が操作している」と思い込むことがあります。これがクロスサイトリクエストフォージェリ（CSRF）です。

`@aomex/csrf` はダブルサブミット Cookie でこれを防ぎます。サーバーはフロントの JavaScript が**読める** Cookie（既定名 `csrfToken`）を発行します。フロントは書き込みリクエストを出すとき、同じ値をリクエストヘッダ（既定名 `x-csrf-token`）にも入れます。両方が一致したときだけ通します。攻撃者のページはあなたのサイトの Cookie を読めないので、正しいリクエストヘッダを組み立てられません。

[Session](/ja/web/auth/auth-session-strategy) とほぼいつも対で出ます。`Authorization: Bearer <token>` のようなリクエストヘッダだけを使い、Cookie のログイン状態に頼らないときは、普通は CSRF を載せる必要はありません。HTTP サービスがまだ起動していないときは、先に [Web アプリの入口](/ja/web/) を見てください。ブラウザのフロントと API が同じオリジンでないときは、先に [CORS](/ja/web/middleware/cors) を設定します。Cookie を載せるときは `credentials: true` とし、`origin` を明示します。

## パッケージを入れる

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/csrf
```

クロスオリジンで Cookie も載せるときは、一緒にインストールします：

```bash
pnpm add @aomex/cors @aomex/csrf
```

## routers の前に載せる

引数なしの `csrf()` で動きます：

- `GET` / `HEAD` / `OPTIONS` / `QUERY`：Cookie の発行または継続だけを担当し、リクエストヘッダは検証しません
- `POST` / `PUT` / `PATCH` / `DELETE` などの書き込みメソッド：Cookie とリクエストヘッダの一致を要求し、さもなければ **403**

CSRF を `src/web.ts` の `mount` に入れ、`routers('./src/routers')` の前に置きます：

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:5]
    cors({ origin: 'https://app.example.com', credentials: true }),
    csrf(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

同一サイト配置（前後が同じオリジン）では CORS を載せなくてもよいですが、CSRF は載せたままがおすすめです。ローカルでポートを分けてデバッグするときは、CORS の `origin` をフロントのアドレスに変えます。例えば `http://localhost:5173`。

起動後、任意の HTTP クライアントで GET を 1 回送ります（ブラウザのアドレスバーで開いてもよいです）：

```bash
curl -i http://localhost:3000/
```

成功時に見えるもの：

- 応答ヘッダに `Set-Cookie: csrfToken=...` があり、`HttpOnly` は無い（フロントのスクリプトが読めるように）
- 既定で `SameSite=Strict`、`Path=/` が付く
- この GET 自体は業務のステータス（例えば 200）を返し、CSRF ヘッダが無いから 403 にはなりません

続けて、リクエストヘッダ無しの POST を送ります：

```bash
curl -i -X POST http://localhost:3000/
```

**403** が見えるはずです。このリクエストにもともと正当な Cookie が無いとき、応答には新しく発行した `Set-Cookie` が付くことがあり、フロントが読んでから再試行しやすくします。言語が `ja-JP` のとき、403 の本文はだいたい「CSRF 検証に失敗しました」です。

必ず `routers` の前に載せます。検証失敗がエラー処理へ行くとき、CSRF が後ろにあると、発行したばかりの `Set-Cookie` がブラウザに届かず、フロントは token が欠けたままになります。

ミドルウェアは `ctx` に `csrfToken`（今の token 文字列）を載せます。後ろのミドルウェアと、同じリクエストのルート action で `ctx.csrfToken` を読めます。CSRF は Header と Cookie だけを読み、body は読まないので、ルートの `body()` とは干渉しません。

クロスオリジンでログイン Cookie も載せるときは、CORS は `credentials: true`、`origin` を明示し、`allowHeaders` で `x-csrf-token` を通す必要があります。漏れたときの様子は [CORS](/ja/web/middleware/cors) を見てください。

## フロントはどう付けるか

先に任意の GET を送る（またはページを開く）と、ブラウザが `csrfToken` Cookie を受け取ります。続けて `document.cookie`（または cookie 用の道具）で値を読みます。書き込みリクエストにヘッダ `x-csrf-token` を付け、値は Cookie と同じにします。ログイン Cookie にも頼るなら `credentials: 'include'` を足します。

下のコードはブラウザ側です。`src/web.ts` には貼らないでください：

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  if (!row) {
    return undefined;
  }
  return row.slice('csrfToken='.length);
}

await fetch('/api/orders', {
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ sku: 'A1' }),
});
```

成功時、POST は業務の結果（例えば 200）を返します。Cookie 名やリクエストヘッダ名を変えたなら、フロントが読む名前も一緒に変えます。

「ブラウザにまだ Cookie が無い」API へ最初から POST すると 403 になりますが、応答にはたいてい新しい Cookie がすでに付いています。フロントが読んでからもう一度送れば足ります。403 のとき token をページに出してユーザーに見せないでください。

## cookie

CSRF Cookie の名前と属性を設定します。ダブルサブミットはフロントのスクリプトがこの Cookie を読めることを要求するので、`httpOnly` は強制的に `false` になり、型にもこのフィールドは見えません。

渡さないとき、名前は `csrfToken` です。ほかの属性はフレームワークの `setCookie` の既定に従います：`path: '/'`、`sameSite` は Strict。HTTPS リクエストでは `Secure` が付きます。`maxAge` を渡さないとセッション Cookie で、ブラウザのタブを閉じたあと捨てるかどうかはブラウザが決めます。

先に名前を変え、すでに `XSRF-TOKEN` を使っているフロントに合わせます：

```typescript
csrf({
  cookie: { name: 'XSRF-TOKEN' },
  headerName: 'x-xsrf-token',
});
```

変えたあと、GET の `Set-Cookie` 名は `XSRF-TOKEN` になるはずです。フロントの読み取りとリクエストヘッダも新しい名前に変えないと、書き込みリクエストは 403 になります。

Cookie オブジェクトには次のフィールドも設定できます（どれも渡さなくてよいです）：

| フィールド | 何をするか | いつ変えるか |
| --- | --- | --- |
| `name` | Cookie 名 | フロントの約束が `csrfToken` でないとき |
| `sameSite` | クロスサイトでこの Cookie を付けるか | クロスサイトのフロントでは `'lax'` によく変える。`'none'` は同時に `secure: true` が必須 |
| `path` | Cookie がどのパスに効くか | API が `/api` の下だけなら `'/api'` と書ける |
| `domain` | Cookie がどのドメインに効くか | サブドメインで共有するときだけ書く。例えば `'.example.com'` |
| `maxAge` | 生存秒数 | ブラウザを閉じたあとも残したいとき |
| `expires` | 期限の `Date` | `maxAge` と同じことを表すので、普通は片方だけ書く |
| `secure` | HTTPS のときだけ送るか | 本番 HTTPS では既定のままか、明示的に `true` がおすすめ |
| `partitioned` | パーティション Cookie（CHIPS） | クロスサイト埋め込みでブラウザが対応しているときに検討 |
| `priority` | `'low'` / `'medium'` / `'high'` | 変えることはほとんど無い |

SameSite、パス、有効期限を業務 Cookie に揃えます：

```typescript
csrf({
  cookie: {
    name: 'csrfToken',
    sameSite: 'lax', // [!code highlight]
    path: '/',
    maxAge: 86400,
    secure: true,
  },
});
```

`maxAge: 86400` は 86400 秒（1 日）です。変えたあと `curl -i` で `Set-Cookie` に `SameSite=Lax`、`Max-Age=86400` が出て、`HttpOnly` がまだ無いかを見ます。

フロントが `https://app.example.com`、API が `https://api.example.com` のとき、既定の `SameSite=Strict` のままだと、ブラウザはクロスサイトリクエストに CSRF Cookie を付けず、書き込みは 403 になることがあります。`path` を `/api` にしたのにフロントのページが `/` にあると、スクリプトが Cookie を読めないことがあります。`sameSite: 'none'` なのに `secure` を開いていないと、ブラウザはこの Cookie を捨てます。

## headerName

サーバーが、フロントが送った token をどのリクエストヘッダから読むか。既定は `x-csrf-token`。大文字小文字は区別しないので、`X-CSRF-Token` と書いてもよいです。

フロントやゲートウェイがすでに `x-xsrf-token` と約束しているなら、同じ名前に変えます。CORS の `allowHeaders` でもこのヘッダを通します。

```typescript
csrf({
  headerName: 'x-xsrf-token',
});
```

サーバーがヘッダ名を変えたのに、フロントがまだ `x-csrf-token` を送ると、書き込みリクエストはすべて 403 になります。CSRF だけ変えて CORS の `allowHeaders` を直し忘れると、ブラウザのプリフライトが失敗し、クロスオリジンが壊れたように見えます。

## ignoreMethods

「Cookie の発行 / 継続だけ行い、リクエストヘッダは検証しない」HTTP メソッドの一覧です。既定は `GET`、`HEAD`、`OPTIONS`、`QUERY`。大文字小文字は区別しません。

ほとんどのサイトは既定のままです。「PUT も安全なメソッドとして扱う」または「GET にもヘッダを要求する」と明確にしたいときにだけ、既定リストを丸ごと上書きします。渡したら既定値は重ねません。

PUT も検証から外す（Cookie は発行します）：

```typescript
csrf({
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT'],
});
```

GET にも Cookie とヘッダの一致を要求する（テストや特殊なゲートウェイ）。空配列はすべてのメソッドを検証するという意味です：

```typescript
csrf({
  ignoreMethods: [],
});
```

このとき最初の GET にヘッダが無ければ 403 になりますが、応答には新しく発行した Cookie がやはり付きます。

webhook を通すために `POST` を `ignoreMethods` に入れると、サイト全体の書き込み操作が CSRF を防がなくなります。個別のパスを通すときは下の `ignore` を使います。`ignoreMethods: ['GET']` を渡したのに `HEAD` / `OPTIONS` を忘れると、プリフライトや HEAD が突然 403 になることがあります。

## ignore

今回のリクエストで検証を飛ばすかを決めます。`true` を返すと飛ばします。Cookie の発行または継続はやはり行います。同期関数でも、Promise を返してもよいです。渡さないときは誰も飛ばしません（安全なメソッドはやはり `ignoreMethods` が扱います）。

第三者の決済コールバック、ロードバランサの死活監視にはブラウザ Cookie が無く、ダブルサブミットを通すべきではありません。パスでこれらの入口を飛ばし、CSRF をグローバルに切らないでください。

```typescript
csrf({
  ignore: (ctx) => { // [!code focus:6]
    if (ctx.request.pathname.startsWith('/webhooks/')) {
      return true;
    }
    return ctx.request.pathname === '/health';
  },
});
```

飛ばしたあと、`/webhooks/pay` へ CSRF ヘッダ無しの POST を送ると、403 ではなく業務の結果が返るはずです。`/api/orders` へ同じ POST を送ると、やはり 403 のはずです。

`ignore` を広げすぎる（例えば POST ならどれも `true` を返す）と、防護は形だけになります。パス判定は `pathname` を使い、クエリ文字列が付く可能性のあるフル URL は使わないでください。そうしないと `/health?from=lb` が一致せず、死活監視が 403 になることがあります。

## ルートで今の token を読む

CSRF を載せたあと、ルートの action で `ctx.csrfToken` を読めます。普通はフロントが Cookie から読めば足ります。サーバーレンダリングのページがあるなら、token をフォームの隠しフィールドに入れてもよいです：

```typescript
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/csrf-token', {
  action: async (ctx) => {
    ctx.send({ csrfToken: ctx.csrfToken }); // [!code highlight]
  },
});
```

先に `/csrf-token` を GET すると、応答 JSON の値と Cookie の値は同じはずです。書き込みリクエストはやはり Cookie とヘッダが同時に一致する必要があり、この読み取り専用 API はダブルサブミットの代わりにはなりません。

Cookie ログインの全経路は [Session ストラテジー](/ja/web/auth/auth-session-strategy) を見てください。セキュリティヘッダは [Helmet](/ja/web/security/helmet) を見てください。
