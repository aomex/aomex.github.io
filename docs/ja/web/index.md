---
outline: deep
---

# Web アプリのエントリ

HTTP サービスは `src/web.ts` から起動します。`new WebApp({ ... })` し、サイト全体の必須項目を埋め、ルートを載せます。ブラウザやほかのクライアントがポートに届くと、リクエストはあなたが書いた API に入ります。

このページは**サイト全体の設定**を扱います。一本の API で `send` / `throw` / `redirect` する書き方は [レスポンスの制約](/ja/web/response) を見てください。ファイルで URL を分けるのは [API ルート](/ja/web/router) です。

手元に Node が入っている必要があります。まだプロジェクトがないときは、先に [クイックインストール](/ja/starting/installation) でスキャフォールドから作ります。中に `src/web.ts`、`src/services/logger.service.ts`、`src/routers/` が揃っています。パスの別名 `@/` は `src/` を指します。別名がないときは、`@/` を相対パスに替えてください。例: `./services/logger.service.js`。データベースやキャッシュの置き方は [サービス層](/ja/core/service) を見てください。このページの demo はメモリ上のデータだけを使います。

自分でプロジェクトを作るときは、**プロジェクトのルート**で実行します。

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

`@aomex/web` は `WebApp` とルートを提供し、`@aomex/logger` はログを提供します。開発時は `tsx` で TypeScript を直接動かします。

## /hello を動かす

先に 3000 番ポートを待ち、`/hello` を一本載せます。

まだ logger がないときは、`src/services/logger.service.ts` を新しく作ります。

```typescript
// src/services/logger.service.ts
import { Logger, ConsoleTransport } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport() }],
});
```

続けて `src/routers/hello.router.ts` を新しく作ります。ファイル名は `*.router.ts` にし、`router` という名前のインスタンスをエクスポートします。そうしないと、あとの `routers('./src/routers')` が拾えません。

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

それからエントリ `src/web.ts` を書きます。`logger`、`language`、`proxyIP` は必ず書き、どれか一つ欠けるとコンパイラがエラーを出します。`mount` は省略できますが、外向けに API を出すときはルートを載せる必要があります。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({ // [!code focus:6]
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000, () => {
  console.log('HTTP サービスを起動しました');
});

declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

`declare module` はそのまま貼ってください。TypeScript に、グローバルなミドルウェアがリクエストのコンテキスト（以下 ctx）へ付けたフィールドを見せるためです。いまは独自フィールドを載せていないので、書いてもエラーにはなりません。書き忘れると、あとで ctx にフィールドを付けたとき、実行時には値があるのに、型にはありません。

スキャフォールドのプロジェクトは `pnpm start` を使います。このページどおりゼロから組んだ場合は、プロジェクトのルートで実行します。

```bash
node --import tsx/esm --watch src/web.ts
```

ターミナルに「HTTP サービスを起動しました」が出るはずです。ブラウザで [http://localhost:3000/hello](http://localhost:3000/hello) を開くと、次が見えるはずです。

```json
{ "ok": true }
```

存在しないパス（たとえば `/no-such`）にアクセスすると **404** とプレーンテキストになります。まだこのルートがないためです。

`logger` / `language` / `proxyIP` を書き忘れると、型チェックが通りません。`app.listen(3000)` を忘れると、プロセスには App オブジェクトがあるだけで、ブラウザからは届きません。`mount` に `routers('./src/routers')` を書いていない、またはルートファイルが `*.router.ts` でない、`export const router` がないと、プロセスは上がっても、どのパスも 404 です。

下のフィールドはどれも `new WebApp({ ... })` の中に書きます。ルートは「このパスが何をするか」だけを受け持ち、これらは「サイト全体がどう動くか」です。

## logger

`logger` は一つのログインスタンスです。検証失敗、受け止めなかった例外、あなた自身の `logger.info(...)` は、既定ではここに出ます。業務コードは直接 `import { logger } from '@/services/logger.service'` します。`ctx.logger` と同じもので、ctx しか取れないミドルウェア向けです。

毎回 `new WebApp` するときに渡す必要があります。渡さないと型チェックが通りません。

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});
```

ログをコンソールにするかファイルにするか、レベルをどう絞るかは [ログ](/ja/core/logger) を見てください。キャッシュは [キャッシュ](/ja/core/cache) です。

`undefined` を渡す、または一時的に別の logger を `new` すると、エントリと業務が別々にログを出し、調査のときに同じリクエストへ揃えにくくなります。

## language

`language` は **body() / query() の検証失敗、フレームワークに付いている案内**をどの言語にするかを決めます。司るのはフレームワークの文言で、フロントのコンポーネントライブラリの locale でも、あなた自身の業務の用語でもありません。業務の多言語は [上級: 業務の国際化](/ja/advanced/i18n) を見てください。Console は一つの言語に固定できます。[Console アプリのエントリ](/ja/console/#language) を見てください。

言語コードはハイフンで書きます。`ja-JP`、`en-US`。`zh_CN` とは書かないでください。`zh_CN`、`zh-cn` のような書き方は、規範のコードに揃います。

| 欲しい効果 | `mode` | さらに必ず書くもの |
| --- | --- | --- |
| サイト全体を一つの言語に固定 | `'fixed'` | `language`: 言語コード |
| リクエストヘッダで切り替える | `'dynamic'` | `fallback`: 合わないときの控えの言語。`header` は省略可 |

### サイト全体を一つの言語に固定する: `mode: 'fixed'`

社内の管理画面、一つの言語だけを扱うときはこれです。`language` は必ず書き、`header` / `fallback` は書かないでください。

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'fixed', // [!code highlight]
    language: 'ja-JP',
  },
  proxyIP: { mode: 'detect' },
});
```

`language: 'en-US'` に変えると、同じ検証失敗の案内が英語になります。

### リクエストヘッダで切り替える: `mode: 'dynamic'`

複数のクライアントに公開する API ではこれです。`fallback` は必ず書きます。`header` を書かないときの既定は `accept-language` を読みます。

| `header` | このヘッダの読み方 | いつ使うか |
| --- | --- | --- |
| `'accept-language'`（既定） | ブラウザが好みの順に並べた言語リスト | ブラウザ、標準的な HTTP クライアント |
| `'x-language'` などの独自ヘッダ | カンマ区切りの言語コード | App 側が決めた言語ヘッダ |

ブラウザの言語に合わせる:

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic', // [!code highlight]
    header: 'accept-language',
    fallback: 'ja-JP', // [!code highlight]
  },
  proxyIP: { mode: 'detect' },
});
```

独自ヘッダ:

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic',
    header: 'x-language', // [!code highlight]
    fallback: 'ja-JP',
  },
  proxyIP: { mode: 'detect' },
});
```

自分で確かめるときは、先にわざと検証が失敗するリクエストを送ります（ルートに query を載せる必要があります。[クエリ文字列](/ja/web/query) を見てください）。例:

```bash
curl -H 'Accept-Language: en-US' 'http://localhost:3000/users?page=0'
```

`page` が `min(1)` を宣言していれば、英語の検証文が見えます。このリクエストヘッダを外すと、`fallback` の中国語に戻ります。

::: warning
言語は `new WebApp` で設定してください。ずっと後ろのミドルウェアまで待って言語を変えると、前の body() / query() が、その時点の言語でエラーを出していることがあります。
:::

`dynamic` なのに `fallback` を書かないと、型チェックが通りません。言語コードを規範のコードに合わない形で書くと、クライアントが見るのはやはり控えの言語です。

## proxyIP

`proxyIP` は `ctx.request.ip` にどのアドレスを入れるかを決めます。レート制限、リスク管理、監査はこのフィールドを読むので、設定を誤ると人を取り違えます。

| 欲しい効果 | `mode` | さらに必ず書くもの |
| --- | --- | --- |
| 手元、テスト。先に動かす | `'detect'` | なし |
| 本番。自分たちのリバースプロキシだけ信じる | `'specify'` | `header`、`hops` |

### 手元で先に動かす: `mode: 'detect'`

手元で `tsx` を動かす、または単体テストのときはこれです。フレームワークはよくあるプロキシヘッダ（`X-Forwarded-For`、`X-Real-IP`、`CF-Connecting-IP` など）を見ます。どれもなければ、直接つながったアドレスを使います。

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
公開の本番では `detect` を長く使わないでください。クライアントが自分でこれらのヘッダを付けられるので、レート制限と監査が人を取り違えます。公開したら `specify` に変え、自分たちのリバースプロキシが書いたヘッダだけを信じてください。
:::

### 本番で厳密に取る: `mode: 'specify'`

`header` と `hops` を同時に書く必要があります。

`header` のよく使う値:

| `header` | よくある出どころ |
| --- | --- |
| `x-forwarded-for` | Nginx / Caddy が追加する（いちばん多い） |
| `x-real-ip` | リバースプロキシが上書きして書く（例: `proxy_set_header X-Real-IP $remote_addr`） |
| `cf-connecting-ip` | Cloudflare のオレンジクラウドが通すクライアント IP |
| `forwarded` / `true-client-ip` / `fastly-client-ip` など | ほかの CDN / プラットフォームの取り決め |

リバースプロキシが独自に決めたヘッダ名も書けます。

`hops` は「前にリバースプロキシが何層あるか」で、実際の配置と一致させます。

| `hops` | 意味 |
| --- | --- |
| `0` | プロキシヘッダを見ない。`ctx.request.ip` は直接つながったアドレス。Node の前にまだリバースプロキシがあると、読むのはたいていプロキシ自身の IP |
| `1` | 一層の Nginx / Caddy が `X-Forwarded-For` を追加した |
| `2` | たとえば CDN と自分たちの Nginx の二層がどちらも追加した |

一層の Nginx が Node へプロキシするとき:

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: {
    mode: 'specify',
    header: 'x-forwarded-for', // [!code highlight]
    hops: 1, // [!code highlight]
  },
});
```

トラフィックが Cloudflare のオレンジクラウドだけを通り、Node が直接 `CF-Connecting-IP` を見るとき:

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: {
    mode: 'specify',
    header: 'cf-connecting-ip', // [!code highlight]
    hops: 1,
  },
});
```

配置ごとの対照:

| あなたの配置 | どう設定するか |
| --- | --- |
| 手元の直接接続 / 開発機 | `detect`、または `specify` で `hops: 0` |
| 一層の Nginx → Node | `specify` + `x-forwarded-for`、`hops: 1` |
| CDN + 自分たちの Nginx | `x-forwarded-for`。`hops` は実際の層数にする（よく `2`） |
| Cloudflare のオレンジクラウドだけ | `specify` + `cf-connecting-ip`、`hops: 1` |

自分で確かめる: ルートの action で `ctx.send({ ip: ctx.request.ip })` すると、手元では `127.0.0.1` や `::1` のようなアドレスが見えるはずです。

`hops` を一層少なく書くと、一つ前の hop の内部アドレスを読むことがあります。一層多く書くと、クライアントが自分で偽装した部分を読むことがあります。ログインの遠隔地通知や、IP ごとのレート制限がずれます。

## mount

`mount` はサイト全体のミドルウェア一覧です。各リクエストは配列を**前から後ろへ**進みます。前のものが先にリクエストを受け取ります。ミドルウェアが `await next()` のあとにもコードを持っていれば、その部分は後ろの処理が終わってから実行されます。

一覧の各項目は一つのミドルウェアです。たとえば自分で書いた `middleware.web(...)`、[formatError](/ja/web/errors)、および `routers('./src/routers')` が拾った API。**順番には意味があります。** 認証、アクセスログは普通前に置き、`routers(...)` は後ろ寄りに置きます。

あるグループの URL だけに効く処理は、[Router](/ja/web/router) か一本のルートの mount に置き、全部を WebApp に詰め込まないでください。

`mount` を書かないのは空の一覧と同じです。プロセスは上がりますが、ルートは一つもなく、ブラウザは 404 だけを受け取ります。

既存のエントリに「所要時間を一行ログする」層を足します。`src/web.ts` を次のように変えます。

```typescript
// src/web.ts
import { middleware } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    middleware.web(async (ctx, next) => { // [!code ++]
      const start = Date.now(); // [!code ++]
      await next(); // [!code ++]
      const cost = Date.now() - start; // [!code ++]
      const { method, url } = ctx.request; // [!code ++]
      logger.info(`${method} ${url} ${cost}ms`); // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000, () => {
  console.log('HTTP サービスを起動しました');
});
```

もう一度 `/hello` にアクセスすると、ターミナルに `GET /hello 2ms` のような一行が増えるはずです。

あるグローバルなミドルウェアが ctx にフィールドを付けたとき（たとえば `ctx.tenant`）、エントリファイルの `declare module '@aomex/web'` は残し、`WebApp.Infer<typeof app>` は**この** `app` を指していなければなりません。ルートが [response()](/ja/web/response) を載せていると、`ctx.send` / `ctx.throw` の形は宣言に合わせて絞られます。

`routers(...)` を認証の前に書くと、後ろの認証は、すでにマッチしたルートに届かないことがあります。ミドルウェアが `await next()` を忘れると、リクエストはこの層で止まり、ブラウザは回り続けるか、業務の結果を得られません。詳細は [ミドルウェア](/ja/core/middleware) を見てください。

## shutdown

プロセスが `SIGTERM` / `SIGINT`（`docker stop`、Ctrl+C、オーケストレーションのローリング更新）を受け取ると、WebApp は先に、処理中のリクエストができるだけ終わるのを待ち、それからポートを閉じます。この区間を優雅なシャットダウンと呼びます。

| 子プロパティ | 必須 | 何をするか | 既定 |
| --- | --- | --- | --- |
| `timeout` | いいえ | 進行中のリクエストが終わるのを待つ上限。単位は**ミリ秒**。期限が来ると、まだ終わっていない接続を強制切断する | `5000`（5 秒） |

`timeout` は数字だけを書きます。たとえば `10_000` は 10 秒で、`'10s'` とは書かないでください。ローカル開発ではほとんど変えません。本番でアップロード、ロングポーリング、遅い問い合わせがあるなら、いちばん悪い一本の所要時間に合わせて大きくします。

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
  mount: [routers('./src/routers')],
});
```

シャットダウン中は新しいリクエストが入りません。ロードバランサは、先にこのインスタンスを外してから停止信号を送るべきです。WebSocket を載せていると、[WebSocket アプリのエントリ](/ja/websocket/) の `attach` が接続を一緒に空けるので、別の信号をもう一組結ぶ必要はありません。マルチプロセスの拡張は `pm2-runtime` / `clusterListen` / オーケストレーションのレプリカの **どれか一つ** で、[マルチプロセスとスケール](/ja/advanced/cluster) を見てください。

`timeout` が短すぎると、遅いリクエストが切られます。`'10s'` を文字列として渡すと、型が合いません。シャットダウン後もプロセスが終わらないなら、接続、タイマー、サービスがまだ閉じ切れていません。先に [サービス層](/ja/core/service) の解放を調べ、最初から `process.exit` しないでください。

## シャットダウン前に余分な接続を先に空ける: `onShutdown`

`app.onShutdown(フック)` は、「シャットダウンを始めたら先にやり切る」後始末を登録します。たとえば新しい WebSocket の握手を先に止める。HTTP サービスの終了と一緒に進みます。戻り値は登録を取り消す関数です。

同じプロセスに余分な長い接続を自分で載せ、ポートを閉じる前に相手へ知らせる必要があるときだけ書きます。普通の HTTP だけなら書かなくて構いません。ここでデータベースや Redis を閉じないでください。それらはリクエストがすべて終わったあと、サービスの解放処理が扱うべきです。[サービス層](/ja/core/service) を見てください。下の `drainMyLongConnections` を自分の排水関数に置き換えてください。

```typescript
const stopExtra = app.onShutdown(async () => {
  await drainMyLongConnections();
});
```

フックの中でデータベースを先に切ると、まだ処理中の HTTP リクエストが急に失敗します。

## body

アップロードの API、または大きな JSON を開く webhook の前に、既定の上限で足りるかを見てください。ここで制限するのは**サイト全体**のリクエストボディの大きさで、ルート上の [body()](/ja/web/body)「フィールドがどんな形か」とは別の層です。包みが大きすぎると、フィールド検証に入る前に拒否されます。

| 子プロパティ | 何をするか |
| --- | --- |
| `payload` | JSON、フォームのキーと値、プレーンテキストのような、ファイルではない本文。全体をメモリに読む |
| `formData` | `multipart/form-data` のアップロード |

どちらも省略できます。書かないときは下の既定値です。

### payload

対象の Content-Type: `application/json`、`application/*+json`、`application/csp-report`、`application/x-www-form-urlencoded`、`text/*`。

| 子プロパティ | 何をするか | 既定 | 超えたとき |
| --- | --- | --- | --- |
| `maxSize` | 全体のサイズ上限。数字はバイト、`'2mb'` とも書ける | `'2mb'` | HTTP **413** |

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: {
      maxSize: '1mb', // [!code highlight]
    },
  },
  mount: [routers('./src/routers')],
});
```

フィールド検証の失敗は **422**、包みが大きすぎるときは **413** です。ルートだけ変え、アプリ側の `body.payload` を変えないと、大きすぎる JSON は解析の段階でまだ拒否されることがあり、逆に既定の 2mb を大きくしすぎることもあります。

### formData

multipart のアップロードを受け持ちます。ルートの body() がファイルフィールドを宣言していると、ここの上限と**より厳しい方**を取ります。アップロードの書き方は [ファイルアップロード](/ja/web/attach) を見てください。

| 子プロパティ | 何をするか | 既定 |
| --- | --- | --- |
| `maxFileSize` | 単一ファイルのサイズ上限（バイト数または `'20mb'`） | `50mb`（`52428800` バイト） |
| `maxFiles` | 一回のリクエストで許すファイル数の上限 | `10` |
| `maxFields` | テキストフィールド + ファイルフィールドの合計個数の上限 | `100` |

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb',
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

アバターの API がフィールドに `maxSize('2mb')` を書き、アプリ側の `maxFileSize` がまだ 50mb なら、より厳しい 2mb が正です。逆に、フィールドが 20mb を許し、アプリ側が 10mb しか出さないと、10mb を超えると **413** です。

## envelope

チームが**成功と失敗で同じ JSON の外側**を使い、外側の HTTP を **200** に固定する（本当のステータスコードは body に書く）なら、`new WebApp` に `envelope` を設定します。ルートでは普段どおり `send` / `throw` し、フレームワークがクライアントに応答を渡す前に外側を付けます。自分で `mount` にもう一層入れる必要はありません。

| 子プロパティ | 必須 | 何をするか |
| --- | --- | --- |
| `content` | はい | 外側の形。組み込みスロットか `envelope.slot` で最終的な JSON を組み立てる |
| `description` | いいえ | OpenAPI に書く説明文 |

`content` の葉は組み込みスロットか `envelope.slot` だけで、普通のオブジェクトを入れ子にすることもできます。`rule.string()` を直接入れないでください。その書き方には実行時の値の出どころがありません。

| 組み込みスロット | 実行時は何か |
| --- | --- |
| `envelope.success` | 元のステータスコードが 400 未満か |
| `envelope.payload` | 包む前の応答 body |
| `envelope.statusCode` | 包む前の HTTP ステータスコード（書き出したあとも外側は 200） |

フィールド名を `data`、`result`、`payload` のどれにするかはあなたが決めます。組み込みスロットをどのキーに載せるかだけです。よく [formatError](/ja/web/errors) と一緒に使います。個別の状態をそのまま書き出したいときは `response({ skipEnvelope: true })` を使います。独自スロット、どの応答が包まれないかは [レスポンスのエンベロープ](/ja/web/envelope) を見てください。

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:9]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
    description:
      '共通の業務用の外側: success が成否、statusCode がアプリ層のステータス、data がペイロード',
  },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});
```

設定したあと `/hello` にアクセスすると、HTTP はまだ 200 で、body は次のような形です。

```json
{ "success": true, "statusCode": 200, "data": { "ok": true } }
```

`envelope` だけ設定して `formatError` を設定しないと、失敗の応答も外側に入りますが、`data` にはよくプレーンテキストが入り、期待する `{ code, message }` にはなりません。クライアントがまだ HTTP ステータスコードだけを見ていると、業務上の失敗も成功とみなします。

## listen、http、https

`listen` が初めてサービスをポートに結びます。呼ばないと、外からは届きません。`app.listen(3000)` は平文の HTTP で、先に `app.http({})` してから `listen` するのと同じです。

`http(options)` / `https(options)` は、まだ待ち受けを始めていない Node のサービスオブジェクトを作ります。`options` は Node のドキュメントと同じで、たとえばキープアライブのタイムアウトです。フレームワークが自分のリクエスト / レスポンスの型を埋めるので、これら二項目は変えないでください。変えるべきでもありません。

| メソッド | よく変えるもの | 何をするか |
| --- | --- | --- |
| `http` | `keepAliveTimeout`、`headersTimeout` など | 接続のキープアライブ、リクエストヘッダを待つタイムアウト。単位はミリ秒。意味は [Node HTTP](https://nodejs.org/api/http.html) と同じ |
| `https` | `key`、`cert`（または `pfx` など） | TLS の秘密鍵と証明書。欠けると HTTPS は上がらない |

手元の開発では `app.listen(3000)` で足ります。前に Nginx のキープアライブがあるときは、Node のキープアライブをリバースプロキシより少し大きくするのがよくあります。

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

同じプロセスに WebSocket を載せる、または Server を自分で持ってから `listen` するときは、先に `app.http({})` します。[WebSocket アプリのエントリ](/ja/websocket/) を見てください。

本番でよくあるのは、Nginx / Caddy が TLS を終え、Node の HTTP へリバースプロキシすることです。このときは必ず [proxyIP](#proxyip) を `specify` にしてください。Node が直接外に HTTPS を出すときだけ、エントリで証明書を読みます。

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({ // [!code focus:4]
    key: fs.readFileSync(path.resolve('ca', 'cert.key')),
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

証明書のパスや権限が違うと、最初のリクエストまで待たず、プロセスの起動時にエラーになります。

`http()` / `https()` を何度も呼んで複数のポートを持てます。それらは同じ信号によるシャットダウンを共有します。マルチプロセスの拡張をここと重ねて使わないでください。[マルチプロセスとスケール](/ja/advanced/cluster) を見てください。

## app.on('error') {#apponerror}

API やミドルウェアで受け止めなかったエラーは、フレームワークが `error` イベントを出します。既定では、詳細をクライアントに見せるべきでないエラー（よくあるのは、公開してよいと印していない 5xx）は、あなたが渡した [logger](/ja/core/logger) に出ます。普段はコンソールかファイルを見ればよく、報告のために `error` をもう一度聞く必要は**ありません**。

コールバックは二つの引数です。

| 引数 | 意味 |
| --- | --- |
| `err` | 今回受け止めなかったエラー。`statusCode`、`message`、`code` などを持つ |
| `ctx` | いまのリクエスト。パス、リクエストヘッダなどを取れる |

**ログとは関係ない**横の処理をするときだけ聞きます。たとえばパスごとのカウント。ほとんどのエントリは書かなくて構いません。本当に聞くときは、コールバックの中でエラーログをもう一式手書きしないでください。応答ボディも変えないでください。

```typescript
app.on('error', (err, ctx) => {
  metrics.increment('http_error', {
    path: ctx.request.pathname,
    status: String(err.statusCode),
  });
});
```

`metrics.increment` は自分のカウント関数に置き換えてください。

::: warning
`app.on('error')` の中で応答ボディを変えないでください。この時点では、応答はすでに書き始めていることが多いです。サイト全体で揃えた JSON のエラーの形は [formatError](/ja/web/errors) です。成功も失敗も同じ外側、外側を 200 に固定するときは [レスポンスのエンベロープ](/ja/web/envelope) です。
:::

## app.on('exit')

シャットダウンが終わると、フレームワークは `exit` イベントを出します。引数は `code` です。きれいに終われば `0`、シャットダウンのフックやサービスの解放が失敗すれば `1` です。フレームワークは代わりに `process.exit` を呼びません。接続、タイマー、サービスの解放がすべて収まり、イベントループが空になれば、プロセスは自分で終わります。

それでも聞くなら、「終了コードどおりにプロセスを終わらせる」ことがはっきりしている少数の場面だけです。コールバックに業務の後始末を詰め込まないでください。後始末は Service の解放処理に置きます。

```typescript
app.on('exit', (code) => {
  process.exit(code);
});
```

[clusterListen](/ja/advanced/cluster#clusterlisten) を使っているときの、各ワーカープロセスの終わり方はそのページを見てください。

::: warning
できるだけ、`exit` を聞いてから `process.exit` で強制的に締めないでください。Ctrl+C や `SIGTERM` のあとプロセスが残るなら、まだ終わっていない処理やハンドルがあります（閉じ忘れたデータベース / Redis、消していない `setInterval` など）。先にこれらの解放手順を調べてください。
:::

API をファイルに分け、GET / POST をどう登録するかは、続けて [API ルート](/ja/web/router) を見てください。
