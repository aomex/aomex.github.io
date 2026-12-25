---
outline: deep
---

# クロスオリジン CORS

フロントのページが `http://localhost:5173` で動き、API が `http://localhost:3000` にあるとします。`curl` では JSON が取れるのに、ブラウザのページスクリプトは読めません。コンソールによく出るのは `blocked by CORS policy` です。原因はブラウザの同一オリジン方針です。スクリプトは既定で**自分のオリジン**（プロトコル、ホスト、ポートがすべて同じ）が返した内容しか読めません。

[CORS](https://developer.mozilla.org/ja/docs/Web/HTTP/Guides/CORS)（Cross-Origin Resource Sharing、クロスオリジンリソース共有）は、サーバーが一組の `Access-Control-*` 応答ヘッダでブラウザに伝える仕組みです。このオリジンはこの応答を読んでよい。POST や独自ヘッダ付きのような「単純でない」リクエストでは、ブラウザは先に **プリフライト**（OPTIONS）を送り、このメソッドとこれらのリクエストヘッダを使ってよいか尋ねます。

`@aomex/cors` の `cors()` がこれらのヘッダを書き、プリフライトを処理します。先に [Web アプリ](/ja/web/) が起動できることを確認します。[API ルート](/ja/web/router) が無くてもクロスオリジンヘッダは書けますが、見えるのは 404 だけです。

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/cors
```

## ルートの前に載せ、curl で応答ヘッダを見る

`mount` はミドルウェアやルートを順番にアプリへ載せることです。`cors()` は `routers(...)` の**前**に置きます。成功応答、404、検証失敗の 422 にも CORS ヘッダが付きます。ルートの後ろに載せると、業務はすでにエラーで終わっており、プリフライトやエラー本文にヘッダが欠けることがあり、フロントには「クロスオリジン失敗」だけが見えて、本当の 422 が隠れます。

`src/web.ts` を開き、元の `logger` / `language` / `proxyIP` はそのまま、import と `mount` だけ変えます：

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

ローカルで前後が別ポートで、**リクエストに Cookie を載せない**とき、引数なしの `cors()` はリクエストヘッダの `Origin` を `Access-Control-Allow-Origin` に書き戻すので、普通は足ります。業務はこれまでどおり `ctx.send` します。

スキャフォールドは `pnpm start` を使います。このスクリプトが無いときは、プロジェクトのルートで実行します：

```bash
node --import tsx/esm --watch src/web.ts
```

別の端末を開き、ブラウザが Origin を付けたつもりで：

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

成功時、応答ヘッダにだいたい次が見えます：

```http
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
```

ブラウザでフロントのページを開き、この API を呼ぶと、Network のそのリクエストにも `Access-Control-Allow-Origin` があるはずです。

もう一度プリフライトを模擬します：

```bash
curl -i -X OPTIONS \
  -H 'Origin: http://localhost:5173' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

成功時のステータスは **204** で、`Access-Control-Allow-Origin` と `Access-Control-Allow-Methods` が付きます。`Access-Control-Request-Method` の無い OPTIONS はプリフライト**ではありません**。下へ進み、たいてい 404 になります。

ブラウザがクロスオリジンを報告したら、まず `cors()` が `routers('./src/routers')` の前に書いてあるかを確認します。載せ順の一般規則は [ミドルウェア](/ja/core/middleware) を見てください。

リクエストに `Origin` が無いとき（端末でアドレスを直接開く、サーバー同士の呼び出し）、ミドルウェアは `Access-Control-Allow-Origin` を**書きません**。`Origin: null`（サンドボックス iframe など）には CORS を一切与えません。引数なしの `cors()` は、どのウェブページでもあなたの応答を読めるという意味です。本機での結合はできますが、**本番ではホワイトリストに変えてください**。

## Cookie ログインでは、許可するオリジンを明示する

`credentials` は、今回のクロスオリジンでブラウザに資格情報（Cookie、`Authorization` ヘッダ、クライアント証明書）を載せてよいかを表します。既定は `false`。フロントの `fetch` は `credentials: 'include'`（または XHR の `withCredentials`）と書き、両方が開いて初めて Cookie が載ります。

フロントと API が**別オリジン**で、[Session](/ja/web/auth/auth-session-strategy) のような Cookie ログインを使うときは `true` にします。token を `Authorization` ヘッダにだけ置き、Cookie に頼らないときは、普通は既定のままで足ります。

`credentials: true` を開いたあとは、`origin` を設定するか `allowLocalhost` を開く必要があります。そうしないとアプリは起動しません。引数なしの書き戻しにも頼れず、`origin: '*'` とも書けません。仕様もブラウザも「任意のオリジン + 資格情報」を受け付けません。

`src/web.ts` の `cors()` を次に置き換えます：

```typescript
// src/web.ts の mount の中
cors(), // [!code --]
cors({ // [!code ++]
  origin: 'https://app.example.com', // [!code ++]
  credentials: true, // [!code ++]
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code ++]
  exposeHeaders: ['X-Request-Id'], // [!code ++]
}), // [!code ++]
```

```bash
curl -i -H 'Origin: https://app.example.com' http://localhost:3000/users
```

成功時、`Access-Control-Allow-Origin: https://app.example.com` に加え、`Access-Control-Allow-Credentials: true` もあります。名簿外の Origin（例えば `https://evil.example`）ではこの 2 つはどちらも出ず、ページのスクリプトは body を読めません。

`credentials` は関数にもできます。`true` を返すときも、許可するオリジンがすでに設定されている必要があります。漏れると**リクエスト段階**で投げます：

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: (ctx) => { // [!code highlight]
    return ctx.request.pathname.startsWith('/api/');
  },
}),
```

Session では [CSRF](/ja/web/security/csrf) も載せ、フロントの `fetch` が `credentials: 'include'` を使うようにします。CORS の資格情報だけ開き、CSRF を載せないと、別サイトがブラウザ内のログイン Cookie を借りて書き込みリクエストを出せることがあります。`allowHeaders`、`exposeHeaders` の使い方は、後の「プリフライトでどのメソッド、どのリクエストヘッダを許すか」を見てください。

## どのフロントを許すか：`origin`

`origin` は応答ヘッダ `Access-Control-Allow-Origin` に何を書くか、つまり**どのページのオリジンがあなたの API を読めるか**を決めます。

| 書き方 | 設定しない、またはこう書くとどうなるか | いつ使うか |
| --- | --- | --- |
| `origin` も書かず、`allowLocalhost` も開かない | 資格情報がオフのとき、リクエストの `Origin` を書き戻す | 本機の結合、Cookie を載せない公開 API |
| 文字列、具体的なオリジン 1 つ | このオリジンだけ通る | 本番のフロントドメインが 1 つだけ |
| 文字列の配列 | 名簿にあるオリジンだけ通る | App と管理画面でドメインが違う |
| `*` 付きのパターン | 後述のワイルドカード規則で照合 | 複数環境のサブドメインが親ドメインを共有 |
| 関数 | リクエストから許可オリジンを計算 | 名簿がデータベースにある、またはパスで分けたい |
| `'*'` | `Access-Control-Allow-Origin: *` を固定で書く | 完全公開で、資格情報を**開かない**読み取り専用 API |
| `''` | CORS を明示的に閉じる | ある環境でクロスオリジンを切りたい |

`*` が無いとき、項目はブラウザが送った Origin と**文字列全体が一致**している必要があります。プロトコル、ホスト、ポートが揃っていること。パスは付けず、末尾の `/` も付けません。`HTTPS://App.Example.com` や `https://app.example.com:443` と書くと、`https://app.example.com` と一致せず、通りません。

```typescript
cors({
  origin: 'https://app.example.com',
}),
```

ヒットしたときに書き戻すのは**リクエストの Origin** です。ヒットしないときは CORS ヘッダを書かず、リクエストはルートへ入ります。ブラウザ側ではクロスオリジン失敗として現れます。

App と管理画面でドメインを分けるとき：

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

`https://app.example.com.evil.com` のように「後ろに一段足した」オリジンはヒットしないはずです。空配列 `origin: []` は、どの業務オリジンも通らないという意味です。同時に `allowLocalhost` を開いていれば、本機のオリジンだけ通ります。

名簿をリクエストごとに計算するときは関数を使います。具体的なオリジンを返せば許可、`undefined` は今回 CORS を使わない、`''` は明示的に閉じる、です。関数は `async` でもよいです。

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
}),
```

資格情報を開いているとき、「誰でもリクエストの Origin をそのまま返す」はやめてください。戻り値は規範どおりの Origin である必要があります。`HTTPS://app.example.com` のような書き方では CORS を与えません。

## サブドメインのワイルドカード、`*` の固定、明示的に閉じる

複数のフロントが親ドメインを共有するとき、文字列や配列に `*` を書けます。`*` は**単独で一段を占める**必要があります（左右が `.`、`/`、`:`、または文字列の端）。そして**ドットを含まない**一段の文字だけにマッチします。

- `*.example.com` は `https://app.example.com` も `http://bar.example.com:8080` も通せます。
- 主ドメイン `https://example.com` は**通せません**。`https://a.b.example.com` も**通せません**。2 段通すなら `*.*.example.com` と書きます。
- パターンに `://` が**無い**：ホスト名だけ比較します。パターンに `://` が**ある**：プロトコルとポートも揃っている必要があります。
- `*example.com`、`ex*mple.com` のように貼り付いた書き方は永遠にヒットしません。
- `origin: ['*']` は「すべて許可」**ではなく**、永遠にヒットしません。`*` を固定するなら文字列 `origin: '*'` を使い、資格情報は開けません。

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  credentials: true,
}),
```

ワイルドカード文字列だけでもよいです：

```typescript
cors({
  origin: '*.example.com',
  credentials: true,
}),
```

フロントが `https://example.com` で、あなたが `*.example.com` だけ書いたとき、プリフライトは失敗します。`curl` に実際の Origin を付け、許可ヘッダがあるかを見てください。

完全公開で Cookie を載せない読み取り専用 API は `origin: '*'` にできます。このときはリクエストに Origin が無くても構いません。`credentials` を開いたうえで `*` を書くと、作成時に投げます。ある環境でクロスオリジンを完全に切るときは `origin: ''` と書きます。同時に `allowLocalhost` を開いていても、本機の Origin は通りません。

```typescript
cors({
  origin: '*',
}),
```

```typescript
cors({
  origin: '',
}),
```

## 本機での開発：`allowLocalhost`

本番ドメインは `origin` に書き、本機のフロントは `http://localhost:5173` です。`allowLocalhost` を開くと、ホストが `localhost`、`*.localhost`、`127.0.0.1` または `::1` で、プロトコルが `http:` または `https:` のときに通し、ポートは任意です。既定は `false`。

この項目だけ開き、`origin` を書かないときは本機だけを通し、任意の外部サイトは書き戻しません。本番の `origin` の代わりにはなりません。本番では必ず切ってください：

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
}),
```

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

`Access-Control-Allow-Origin: http://localhost:5173` が見えるはずです。`https://evil.com` を付けるとこの行はありません。`origin: ''`、または関数が空文字を返すときは、本機スイッチも効きません。

## プリフライトでどのメソッド、どのリクエストヘッダを許すか

### `allowMethods`

プリフライトは、これから使うメソッドを許すか尋ねます。`allowMethods` は `Access-Control-Allow-Methods` に書きます。既定は `GET,HEAD,QUERY,PUT,POST,DELETE,PATCH`。配列でもカンマ区切りの文字列でもよいです。`allowMethods: undefined` と書くと、プリフライト応答にこのヘッダは**付きません**。

```typescript
cors({
  origin: ['https://app.example.com', 'https://admin.example.com'],
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

ここで効くのはブラウザのプリフライトだけです。プリフライトが DELETE を許したからといって、認証を載せていない削除 API が安全になるわけではありません。普通は既定のままで足ります。メソッド一覧を明示したくないときだけ `undefined` と書きます：

```typescript
cors({
  origin: 'https://app.example.com',
  allowMethods: undefined,
}),
```

### `allowHeaders`

プリフライトは、どのリクエストヘッダを載せるかも尋ねます。`allowHeaders` は `Access-Control-Allow-Headers` に書きます。設定しないときは、ブラウザのプリフライトの `Access-Control-Request-Headers` をそのまま書き戻します。Session + CSRF では、たいてい `Content-Type` と `x-csrf-token` を通します。Bearer ならさらに `Authorization` を足します。

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: x-csrf-token' \
  http://localhost:3000/users
```

`x-csrf-token` を書き忘れると、ブラウザのプリフライトが失敗し、本当の POST が出ず、CSRF かログインが壊れたように見えます。

### `exposeHeaders`

ブラウザは既定で、ページのスクリプトに少数の安全な応答ヘッダしか読ませません。API が `X-Request-Id` を返しても、フロントの `response.headers.get('X-Request-Id')` は既定で `null` です。サーバーが `Access-Control-Expose-Headers` を書いた場合を除きます。既定では設定しません。説明は [MDN：Access-Control-Expose-Headers](https://developer.mozilla.org/ja/docs/Web/HTTP/Reference/Headers/Access-Control-Expose-Headers) を見てください。

```typescript
cors({
  origin: 'https://app.example.com',
  exposeHeaders: ['X-Request-Id', 'Content-Encoding'],
}),
```

Origin 付きの GET 応答にこのヘッダが見えます。Network では独自ヘッダが見えるのに、フロントのコードが読めないのは、この項目を漏れたときです。

### `maxAge`

プリフライトが成功したあと、ブラウザは許可したメソッドとヘッダをしばらくキャッシュできます。`maxAge` は `Access-Control-Max-Age` に対応し、単位は**秒**です。`'3600'` とも書けます。既定は `3600`。プリフライト応答にだけ出ます。ローカルで設定を変えたのに古い結果のまま動くときは、一時的に `-1` にしてよいです。本番では 1 日 `86400` まで伸ばせます。許可ヘッダやメソッドを変えたあと、すでにキャッシュしたブラウザは期限が切れるまで新しい規則を見ません。

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
}),
```

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
}),
```

OPTIONS で `Access-Control-Max-Age` を見ます。ローカルで `allowHeaders` を変えたのに効かないときは、まず `maxAge` を `-1` にするか、ブラウザのキャッシュを消してから試します。

## クロスオリジン分離と社内ネットワークへのアクセス

普通の JSON API、普通の管理画面では、下の 2 項目は開きません。

`secureContext` は `SharedArrayBuffer` が必要なページにクロスオリジン分離ヘッダを付けます：`Cross-Origin-Opener-Policy: same-origin` と `Cross-Origin-Embedder-Policy: require-corp`。既定は `false`。誤って開くと、クロスオリジンの画像やスクリプトが適当な CORP ヘッダを持たないとき読み込みに失敗します。[SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer) を見てください。

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true, // [!code highlight]
}),
```

`privateNetworkAccess` は Chrome の [Private Network Access](https://wicg.github.io/private-network-access/) を扱います。公開ページがユーザーの社内 API にアクセスするとき、プリフライトに `Access-Control-Request-Private-Network` が付きます。開くと `Access-Control-Allow-Private-Network: true` を返します。既定は `false`。

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  privateNetworkAccess: true, // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Private-Network: true' \
  http://localhost:3000/users
```

開いたあと、プリフライトにその許可ヘッダがあるはずです。普通の GET には付きません。ブラウザからこの API を呼ぶオリジンは**すべて** `origin` に書いてください。ドキュメントサイトと管理画面も含みます。ローカルの Session では本番ドメインを `origin` に書き、`allowLocalhost` を開きます。本番では本機スイッチを切ります。セキュリティ応答ヘッダは [Helmet](/ja/web/security/helmet) を見てください。
