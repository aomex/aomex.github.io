---
outline: deep
---

# セキュリティヘッダ Helmet

別サイトがあなたのページを iframe に埋め込む、ブラウザが内容からファイル種別を勝手に推測する、遷移時にフル URL を第三者へ渡す。こうした振る舞いは、応答の**セキュリティヘッダ**でブラウザにどう扱うかを伝えます。無いと、クリックジャッキングや MIME スニッフィングが起きやすくなります。

[helmet](https://helmet.js.org/) は、これらのヘッダを書く専用のミドルウェアです。`@aomex/helmet` はそれを aomex の Web ミドルウェアに繋ぎ、オプションの形は上流の [`HelmetOptions`](https://helmetjs.github.io/) と同じです。Helmet は**クロスオリジンを扱いません**。クロスオリジンは別に [CORS](/ja/web/middleware/cors) を設定します。

起動できる HTTP サービスがまだ無いときは、先に [Web アプリの入口](/ja/web/) を見てください。mount はミドルウェアをアプリに載せることです。並び順は [ミドルウェア](/ja/core/middleware) を見てください。このページは `src/web.ts` を変えます。

## パッケージを入れる

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/helmet
```

`@aomex/helmet` はプロジェクトにすでにある `@aomex/web` と `@aomex/common` に依存します。入れたあと、`package.json` の `dependencies` に見えるはずです。

## 先に既定の一式を載せる

引数なしの `helmet()` は、上流の既定どおりブラウザ向けのセキュリティヘッダ一式を書きます。HTML、管理画面、ドキュメントサイトがあるときは、`WebApp` の `mount` に入れ、`routers('./src/routers')` の**前**に置きます。こうすると 404、検証失敗の応答にもセキュリティヘッダが付きます。

`src/web.ts` を開き、import を足し、`helmet()` を `mount` の先頭に載せます（もとの `logger` / `language` / `proxyIP` はそのまま）：

```typescript
// src/web.ts
import { helmet } from '@aomex/helmet';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    helmet(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

スキャフォールドは `pnpm start` で起動します。このスクリプトが無いときは、プロジェクトのルートで `node --import tsx/esm --watch src/web.ts` を実行します。

ブラウザの開発者ツール → Network を開き、このサイトの任意のリクエストをクリックし、**Response Headers** を見ます。既定の一式はだいたい次を付けます：

| 応答ヘッダ | 既定のだいたいの形 | 何を防ぐか |
| --- | --- | --- |
| `X-Content-Type-Options` | `nosniff` | ブラウザは宣言した型で解析し、MIME を勝手に推測しない |
| `X-Frame-Options` | `SAMEORIGIN` | 別サイトがあなたのページを iframe に埋め込めない |
| `Referrer-Policy` | `no-referrer` | 遷移時にフルの参照元 URL を相手へ渡さない |
| `Cross-Origin-Opener-Policy` | `same-origin` | 閲覧コンテキストを分離する |
| `Cross-Origin-Resource-Policy` | `same-origin` | 別オリジンがあなたのリソースを読むことを制限する |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | ブラウザは以後 HTTPS を優先する |
| `Content-Security-Policy` | 既定の `*-src` 指令一式 | ページがどのスクリプト、画像などを読み込めるかを制限する |
| `Origin-Agent-Cluster` | `?1` | オリジンごとに agent cluster を分離する |
| `X-DNS-Prefetch-Control` | `off` | DNS の事前解決を切る |
| `X-Download-Options` | `noopen` | 古い IE で、ダウンロード後に直接開かない |
| `X-Permitted-Cross-Domain-Policies` | `none` | Adobe のクロスドメイン方針ファイルを制限する |
| `X-XSS-Protection` | `0` | 時代遅れの XSS フィルタを切る |
| （取り除く）`X-Powered-By` | 応答にもう出ない | フレームワークの指紋を減らす |

既定では `Cross-Origin-Embedder-Policy` は**書きません**。必要なときに開きます。後述します。

純粋な JSON API で、前段のゲートウェイがすでにヘッダを付けているときは、Helmet を載せなくてよいです。H5 / 管理画面があるときは載せるのがおすすめです。

Helmet を `routers` の後ろに載せると、ルートに当たらない 404 にセキュリティヘッダが無いことがあります。ドキュメントサイトや HTML があるときは、Helmet を先頭に置く方が安定します。`helmet()` は普通の Web ミドルウェアを返し、`ctx` に業務フィールドは載せません。CORS と一緒に使うときは、両方を `routers` の前に置けば足ります。

## オプションの渡し方

`helmet()` の引数はどれも渡さなくてよいです。渡さないと、すべて上流の既定を使います。各項目は `false` で丸ごと切れます。オブジェクト型のオプションは `true`（その項目の既定で開く）またはオブジェクトで細かく調整できます。

変えて保存したあと、もう一度リクエストし、Network で対応する応答ヘッダを突き合わせます。

### contentSecurityPolicy

`Content-Security-Policy` を書き、ページがどのスクリプト、スタイル、画像、API を読み込めるかを制限します。フロントのページがあるとき、いちばんよく変える項目です。

引数なしの既定では、すでにかなり厳しい CSP が開いています。フロントが CDN からスクリプトを取る、または別ドメインの API を呼ぶときは、実際のリソース一覧に合わせて通します。Swagger / Redoc のようなドキュメントページはインラインスクリプトをよく使うので、ローカルで起動しないときは先に CSP を切れます。

いちばん簡単なのは、明示的に開くか、切るかです：

```typescript
helmet({
  contentSecurityPolicy: true,
});
```

CSP を切る：

```typescript
helmet({
  contentSecurityPolicy: false,
});
```

リソースに合わせて締めるときはオブジェクトを渡します。指令名はキャメル（`defaultSrc`）でもハイフン（`default-src`）でもよいです。引用符の中のキーワードは引用符付きにします。例えば `"'self'"`：

```typescript
helmet({
  contentSecurityPolicy: { // [!code focus:8]
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      scriptSrc: ["'self'", 'https://cdn.example.com'],
      connectSrc: ["'self'", 'https://api.example.com'],
    },
  },
});
```

オブジェクトにはほかにもあります：

| フィールド | 何をするか | 既定 |
| --- | --- | --- |
| `directives` | CSP に書く指令表 | 上流の既定とマージ |
| `useDefaults` | 先に上流の既定指令を使い、あなたの `directives` で上書きするか | `true` |
| `reportOnly` | `true` のときは `Content-Security-Policy-Report-Only` を送り、報告だけして遮断しない | `false` |

先に観察し、遮断しないときは `reportOnly` を開きます：

```typescript
helmet({
  contentSecurityPolicy: {
    reportOnly: true, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
    },
  },
});
```

上流の既定を使わず、指令一式を自分で書くとき：

```typescript
helmet({
  contentSecurityPolicy: {
    useDefaults: false, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
    },
  },
});
```

ある指令の値は関数にもでき、リクエストごとに動的に決めます：

```typescript
helmet({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: [
        "'self'",
        (req) => {
          return req.headers.host === 'localhost:3000'
            ? "'unsafe-inline'"
            : "'self'";
        },
      ],
    },
  },
});
```

CSP を厳しくテンプレートから写したのに、実際の CDN / スクリプトのドメインを通し忘れると、ページは真っ白になり、コンソールに CSP のエラーが並びます。本番で楽をするために CSP を切ると、インラインスクリプトの面が広がります。`useDefaults: false` なのに `directives` を書き忘れる（または必須の `defaultSrc` を落とす）と、作成時または最初のリクエスト時に投げます。

ローカルは摩擦を少なくし、公開後に締めるなら、環境で切り替えられます：

```typescript
const security =
  process.env.NODE_ENV === 'production'
    ? helmet()
    : helmet({ contentSecurityPolicy: false });

// mount: [security, routers('./src/routers')]
```

| 環境 | おすすめ |
| --- | --- |
| 本番（管理画面 / H5 あり） | 開き、CSP はフロントのリソース一覧に合わせる |
| 本番（JSON のみ、HTML なし） | 任意。ゲートウェイがすでにヘッダを付けているなら省略してよい |
| ローカル | ドキュメントサイト / Swagger は一時的に `contentSecurityPolicy: false` でもよい |

### crossOriginEmbedderPolicy

`Cross-Origin-Embedder-Policy` を書き、ページが埋め込むクロスオリジンのリソースが、読み込みを明示的に許すことを求めます。**既定ではこのヘッダを書きません。**

ページでクロスオリジン分離を開く、または第三者の iframe / クロスオリジン画像を埋め込むのに、相手が CORP / CORS を合わせていないときに、開くかどうか、どの段にするかを決めます。純粋な JSON API は普通は触りません。

既定の方針 `require-corp` を開く：

```typescript
helmet({
  crossOriginEmbedderPolicy: true,
});
```

細かく調整するときはオブジェクトを渡します。`policy` は `'require-corp'`、`'credentialless'`、`'unsafe-none'` を選べます：

```typescript
helmet({
  crossOriginEmbedderPolicy: {
    policy: 'credentialless', // [!code highlight]
  },
});
```

すでに `require-corp` を開き、管理画面が第三者コンポーネントを埋め込んでいると、コンソールにクロスオリジン埋め込みの失敗が出ます。分離が要らないのに `unsafe-none` にすると、自分から緩めることになります。

### crossOriginOpenerPolicy

`Cross-Origin-Opener-Policy` を書き、`window.opener` のようなウィンドウ間の参照を分離します。既定で開き、方針は `same-origin` です。

ログインがポップアップの OAuth を使う、またはページがクロスオリジンのウィンドウと互いに `postMessage` するときは、既定の `same-origin` がポップアップを切ることがあります：

```typescript
helmet({
  crossOriginOpenerPolicy: {
    policy: 'same-origin-allow-popups', // [!code highlight]
  },
});
```

`policy` は `'same-origin'`、`'noopener-allow-popups'`、`'unsafe-none'` にもできます。丸ごと切るときは `false`。OAuth のポップアップログイン後に主ウィンドウが結果を受け取れないのは、COOP が厳しすぎることが多いです。変えたあと Network で、ヘッダが書いた方針になったか確認します。

### crossOriginResourcePolicy

`Cross-Origin-Resource-Policy` を書き、別オリジンがあなたの応答を画像、スクリプトなどのリソースとして読めるかを制限します。既定で開き、方針は `same-origin` です。

静的リソースやフォントを別のサブドメイン / 協力先サイトに使わせるとき、既定では止めます。`'same-site'` または `'cross-origin'` に変えられます：

```typescript
helmet({
  crossOriginResourcePolicy: {
    policy: 'cross-origin', // [!code highlight]
  },
});
```

フロントのサイト `https://app.example.com` が `https://cdn.example.com` の画像を取るとき、CDN の応答が `same-origin` ならブラウザは拒否します。変えたあと、応答ヘッダが欲しい方針になっているかを見ます。丸ごと切るときは `false`。

### originAgentCluster

`Origin-Agent-Cluster: ?1` を書き、ブラウザにオリジンごと agent cluster を分離するよう求めます。既定で開きます。この項目にオブジェクトの細調は無く、`true` / `false` だけです（渡さないと開いているのと同じ）。

```typescript
helmet({
  originAgentCluster: false,
});
```

普通は既定のままで足ります。切ると、応答にこのヘッダは出なくなります。

### referrerPolicy

`Referrer-Policy` を書き、遷移や子リソースの読み込み時に、ブラウザがどれだけ参照元の情報を付けるかを制御します。既定で開き、方針は `no-referrer`（参照元を付けない）です。

協力先が統計のために参照元ドメインを見たいとき、既定は厳しすぎます。`'strict-origin-when-cross-origin'` などに変えられます：

```typescript
helmet({
  referrerPolicy: {
    policy: 'strict-origin-when-cross-origin', // [!code highlight]
  },
});
```

`policy` は配列にもでき、ブラウザが認識できる順にフォールバックします。例えば `['no-referrer', 'strict-origin']`。丸ごと切るときは `false`。

選べる token：`'no-referrer'`、`'no-referrer-when-downgrade'`、`'same-origin'`、`'origin'`、`'strict-origin'`、`'origin-when-cross-origin'`、`'strict-origin-when-cross-origin'`、`'unsafe-url'`。

`'unsafe-url'` と書くと、フル URL（クエリパラメータの token を含むことがある）を第三者へ渡します。統計に参照元が必要なときは、より厳しい origin 系の方針を優先します。

### strictTransportSecurity

`Strict-Transport-Security`（HSTS）を書き、ブラウザに伝えます。以後このサイトへは直接 HTTPS でアクセスしてください。既定で開きます。`maxAge` は `31536000` 秒（1 年）で、`includeSubDomains` が付きます。

サイトがまだサイト全体で HTTPS でない、またはサブドメインにまだ HTTP のサービスがあるとき、既定はユーザーを HTTPS に閉じ込め、サブドメインの HTTP は開けなくなります。このときは先に HSTS を切るか、`includeSubDomains` を切ります。

```typescript
helmet({
  strictTransportSecurity: false,
});
```

細かく調整するときはオブジェクトを渡します。**`maxAge` の単位は秒**で、ミリ秒でも `'1 hour'` のような時間文字列でもありません：

```typescript
helmet({
  strictTransportSecurity: {
    maxAge: 15552000, // [!code highlight]
    includeSubDomains: true,
    preload: false,
  },
});
```

| フィールド | 何をするか | 既定 |
| --- | --- | --- |
| `maxAge` | ブラウザが「HTTPS 必須」を覚える秒数。範囲は 0〜約 100 年 | `31536000` |
| `includeSubDomains` | サブドメインも HTTPS を強制するか | `true` |
| `preload` | ブラウザの HSTS プリロードリストへ入れると宣言するか | 書かなければ付けない |

古い名前 `hsts` と `strictTransportSecurity` は同じ項目で、どちらか一方だけ書けます。両方書くと作成時に投げます。

ローカルの `http://localhost` でデバッグするとき、HSTS ヘッダは普通ブラウザが無視するので、本機では効果が見えないことがあります。HTTPS のドメインでアクセスすると、ブラウザは覚えます。サイト全体がまだ HTTPS でないのに長い `maxAge` を開くと、HTTP へ戻すのがとても苦しくなります。フィールド名を `maxage` や `includeSubdomains` と書くと、直接投げます。

### xContentTypeOptions

`X-Content-Type-Options: nosniff` を書き、ブラウザが内容から MIME 種別を推測することを禁じます。既定で開きます。オブジェクトの細調はありません。古い名前は `noSniff` で、`xContentTypeOptions` とどちらか一方だけ書けます。

```typescript
helmet({
  xContentTypeOptions: false,
});
```

切ると、応答にこのヘッダは出なくなります。非常に特殊な互換の必要が無い限り、既定のままにします。

### xDnsPrefetchControl

`X-DNS-Prefetch-Control` を書き、ブラウザがページ内のドメインを事前に解決するかを制御します。既定で開き、値は `off`（事前解決を許さない）です。

ブラウザに第三者ドメインを先に解決させ、その後の遷移を速くしたいときは、`allow` を `true` にします。ヘッダは `on` になります：

```typescript
helmet({
  xDnsPrefetchControl: {
    allow: true, // [!code highlight]
  },
});
```

古い名前は `dnsPrefetchControl` で、どちらか一方だけ書けます。丸ごと切るときは `false` で、このときはこのヘッダを書きません。

### xDownloadOptions

`X-Download-Options: noopen` を書き、古い IE 向けです。ファイルをダウンロードしたあと、サイトのコンテキストで直接開かない。既定で開きます。オブジェクトの細調はありません。古い名前は `ieNoOpen` です。

```typescript
helmet({
  xDownloadOptions: false,
});
```

現代のブラウザはこのヘッダをほぼ無視します。既定のままにするコストは低いです。

### xFrameOptions

`X-Frame-Options` を書き、ページを iframe に埋め込めるかを制限します。既定で開き、`action` は `'sameorigin'`（同一オリジンのページだけが埋め込める）です。

埋め込みを完全に許さないときは `'deny'` に変えます。業務上、指定サイトに埋め込まれる必要があるときは、このヘッダだけでは足りず、CSP の `frame-ancestors` も合わせます。

```typescript
helmet({
  xFrameOptions: {
    action: 'deny', // [!code highlight]
  },
});
```

古い名前は `frameguard` で、どちらか一方だけ書けます。丸ごと切るときは `false`。管理画面が自分で iframe に同一オリジンのページを入れているのに `deny` と書くと、内側のページは空白になります。変えたあと、応答ヘッダが `DENY` か `SAMEORIGIN` かを見ます。

### xPermittedCrossDomainPolicies

`X-Permitted-Cross-Domain-Policies` を書き、Adobe Flash / PDF などがサイト上のクロスドメイン方針ファイルを読むことを制限します。既定で開き、`permittedPolicies` は `'none'` です。

```typescript
helmet({
  xPermittedCrossDomainPolicies: {
    permittedPolicies: 'none', // [!code highlight]
  },
});
```

`permittedPolicies` は `'master-only'`、`'by-content-type'`、`'all'` にもできます。古い名前は `permittedCrossDomainPolicies` です。現代のサイトで `'all'` が要ることはほぼありません。`'none'` のままで足ります。丸ごと切るときは `false`。

### xPoweredBy

応答から `X-Powered-By` を取り除き、「これは何のフレームワークか」の露出を減らします。既定で開きます（このヘッダを削除します）。オブジェクトの細調はありません。古い名前は `hidePoweredBy` です。

```typescript
helmet({
  xPoweredBy: false,
});
```

切ると、Helmet はこのヘッダを能動的には削除しなくなります。スタックがもともとこのヘッダを書かないなら、Network にもともと見えません。

### xXssProtection

`X-XSS-Protection: 0` を書き、ブラウザの時代遅れで、ときにかえって邪魔になる XSS フィルタを明示的に切ります。本当の XSS 防護は CSP と出力のエスケープに頼ります。既定で開きます。オブジェクトの細調はありません。古い名前は `xssFilter` です。

```typescript
helmet({
  xXssProtection: false,
});
```

既定のままで足ります。この項目だけで XSS を止められるとは思わないでください。

## CORS、ドキュメントサイトと一緒に載せる

クロスオリジンのフロントがあり、ドキュメント UI もあるとき、よくある順番は CORS → Helmet → ドキュメント UI → ルートです：

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { helmet } from '@aomex/helmet';
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors(),
    helmet({
      // ローカルのドキュメントページが CSP に止められたら先に切ってよい。公開後にリソース一覧に合わせて開く
      contentSecurityPolicy: process.env.NODE_ENV === 'production',
    }),
    swaggerUI({ openapi: './openapi.json' }),
    routers('./src/routers'),
  ],
});
```

ドキュメント UI のインストールと載せ方は [Swagger UI](/ja/openapi/swagger-ui)、[Redoc UI](/ja/openapi/redoc-ui) を見てください。Cookie ログインではさらに [CSRF](/ja/web/security/csrf) を載せます。

変えたあと、ブラウザでページのルートと JSON の API を開き、両方の Network でセキュリティヘッダが見えるはずです。ドキュメントページのスクリプトが起動しないときは、まずコンソールが CSP のエラーかを見てください。

クロスオリジンは [CORS](/ja/web/middleware/cors)、ミドルウェアの載せ位置は [ミドルウェア](/ja/core/middleware) を見てください。
