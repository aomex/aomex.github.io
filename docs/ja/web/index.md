---
outline: deep
---

# Web アプリケーション入口

HTTP サービスを起動する：`new WebApp` で必須項目を埋め、`routers('./src/routers')` でルートを掛ける。このページでは**アプリレベルの設定**だけ——各フィールドとオブジェクト内サブプロパティの役割、いつ変えるか、誤設定の影響。ルート内の `send` / `throw` / `redirect` は [レスポンスの制約](/ja/web/response) を参照。

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')], // [!code highlight]
});

app.listen(3000, () => {
  console.log('HTTP サービスが起動しました');
});

declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

`new WebApp({ ... })` で **logger、language、proxyIP** のいずれかを欠くとコンパイラがエラーになる。`mount`、`shutdown`、`body`、`envelope` は任意——未指定ならフレームワーク既定または空キュー。業務サービスは [サービス層](/ja/core/service)。

::: warning
グローバル `mount` で `middleware.web` が `ctx` にフィールドを載せたのに、上の `declare module` を書いていないと、実行時には値があるのに型にない——業務で `as` が増える。
:::

```bash
node --import tsx/esm --watch src/web.ts
```

ブラウザで [http://localhost:3000](http://localhost:3000) を開く。起動コマンドは `package.json` の scripts に書き、チームで `pnpm start` に揃えるとよい。

以下のフィールドはすべて `new WebApp({ ... })` で触る。ルートは「このパスで何をするか」、ここは「サイト全体をどう回すか」。

## logger

`logger` は [`Logger`](/ja/core/logger) インスタンス（`new Logger({ transports })`）。業務は `import { logger } from '@/services/logger.service'`；`ctx.logger` は**同一参照**で、サードパーティミドルウェアと app 内ミドルウェア向け。

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
});
```

初回ログで遅延接続。App 終了時は内部ライフサイクルで自動破棄。捕まえられない例外も**既定**でこの logger に出る（ログのためだけに [app.on('error')](#apponerror) を購読する必要は通常ない）。キャッシュは [`Caching`](/ja/core/cache)。

## language

**`body()` / `query()` 検証失敗とフレームワーク組み込みメッセージ**の言語を決める。フレームワーク側の文言であり、フロントの Ant Design / Day.js の locale や業務用語ではない——業務多言語は [上級：業務 i18n](/ja/advanced/i18n)。

オブジェクトのサブプロパティ：

| サブプロパティ | 出現                 | 役割                                                             |
| -------------- | -------------------- | ---------------------------------------------------------------- |
| `mode`         | 必須                 | `'fixed'` サイト全体一言語；`'dynamic'` リクエストヘッダーで協議 |
| `language`     | `fixed` のみ         | 固定言語コード（例 `zh-CN`）                                     |
| `header`       | `dynamic` のみ、任意 | 読むヘッダー；既定 `accept-language`                             |
| `fallback`     | `dynamic` のみ、必須 | ヘッダー欠落・未認識時のフォールバック言語コード                 |

言語コードはハイフン：`zh-CN`、`en-US`（`zh_CN` は不可）。`zh_CN`、`zh-cn` などの別名は正規コードに正規化される。

### mode: 'fixed'

イントラ管理、単一言語 SaaS——リクエストヘッダーを読まない。このとき `language` は必須。`header` / `fallback` は書かない。

```typescript
language: {
  mode: 'fixed', // [!code highlight]
  language: 'zh-CN',
},
```

### mode: 'dynamic'

公開マルチクライアント API でリクエストごとに協議。このとき `fallback` は必須；`header` は省略可（既定 `accept-language`）。

`header` は読むヘッダーと解析方法を決める：

| `header`                    | 解析方法                    | いつ使うか                 |
| --------------------------- | --------------------------- | -------------------------- |
| `'accept-language'`（既定） | RFC の `q` でソート         | ブラウザ、標準クライアント |
| `'x-language'` などカスタム | カンマ区切り、通常 `q` 無視 | アプリ独自の言語ヘッダー   |

Accept-Language：

```typescript
language: {
  mode: 'dynamic', // [!code highlight]
  header: 'accept-language',
  fallback: 'zh-CN', // [!code highlight]
},
```

カスタムヘッダー：

```typescript
language: {
  mode: 'dynamic',
  header: 'x-language', // [!code highlight]
  fallback: 'zh-CN',
},
```

自前確認：

```bash
curl -H 'Accept-Language: en-US' http://localhost:3000/users
```

::: warning
遅いミドルウェアで言語を変えない——その前に `body()` / `query()` が既定語で既にエラーを返しているかもしれない。フレームワーク文言は `WebApp.language` に任せる。Console 側は文字列固定のみ、[Console アプリ入口](/ja/console/#language) 参照。
:::

## proxyIP

`ctx.request.ip` を埋める。レート制限、リスク管理、監査はこのフィールドを読む——誤設定は対象者を取り違える。

| サブプロパティ | 出現                 | 役割                                                                                |
| -------------- | -------------------- | ----------------------------------------------------------------------------------- |
| `mode`         | 必須                 | `'detect'` 一般的なプロキシヘッダーを探す；`'specify'` 指定ヘッダーと段数で厳密取得 |
| `header`       | `specify` のみ、必須 | 読むプロキシ IP ヘッダー                                                            |
| `hops`         | `specify` のみ、必須 | 手前のリバースプロキシ段数（ヘッダー内のどの区切りを取るか）                        |

### mode: 'detect'

ローカル `tsx`、単体テスト——手前に反代があるか不明なとき、まず通す。フレームワークは `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP` などを探す——**クライアント偽造可能**で、ローカル／テスト向け。

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
公開本番で `detect` を長期使わない。クライアントが一般的なプロキシヘッダーを偽造でき、レート制限と監査が人を取り違える。本番は `specify` で自社リバースプロキシが書いたヘッダーだけ信頼する。
:::

### mode: 'specify'

公開本番はこちら。`header` と `hops` を両方書く。

`header` のよくある値：

| `header`                                               | 典型ソース                                                   |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| `x-forwarded-for`                                      | Nginx / Caddy が追記（最多）                                 |
| `x-real-ip`                                            | 反代が上書き（例 `proxy_set_header X-Real-IP $remote_addr`） |
| `cf-connecting-ip`                                     | Cloudflare 橙クラウドが渡す実クライアント IP                 |
| `forwarded` / `true-client-ip` / `fastly-client-ip` 等 | その他 CDN／プラットフォームの約定                           |

自社反代のカスタムヘッダー名でもよい。

`hops` は手前のリバースプロキシ段数で、実トポロジと一致させる：

| `hops` | 意味                                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------------------- |
| `0`    | プロキシヘッダーを無視、`request.ip` = `socket.remoteAddress`（直結；反代経由なら多くはプロキシ自身の IP） |
| `1`    | 1 段 Nginx / Caddy が `X-Forwarded-For` を追記                                                             |
| `2`    | CDN + 自社 Nginx の 2 段がともに追記                                                                       |

プロキシヘッダー**右端**から n 区切りを切り出し、その中の最左の合法 IP を取る——左側のクライアント偽造を防ぐ。`hops` 誤りは前跳び内網アドレスや CDN ノードを読み、ログイン異常検知などのリスク管理が狂う。

```typescript
proxyIP: {
  mode: 'specify', // [!code highlight]
  header: 'x-forwarded-for', // [!code highlight]
  hops: 1, // [!code highlight]
},
```

トポロジ対照：

| トポロジ                                 | 設定例                                           |
| ---------------------------------------- | ------------------------------------------------ |
| Node が公開網直結／開発機直結            | `detect`、または `specify` で `hops: 0`          |
| 1 段 Nginx → Node                        | `specify` + `x-forwarded-for`、`hops: 1`         |
| CDN + 自社 Nginx                         | `x-forwarded-for`、`hops: 2`（実段数に合わせる） |
| トラフィックが Cloudflare 橙クラウドのみ | `specify` + `cf-connecting-ip`、`hops: 1`        |

```typescript
proxyIP: {
  mode: 'specify',
  header: 'cf-connecting-ip', // [!code highlight]
  hops: 1,
},
```

## mount

`mount` はサイト全体のミドルウェアキュー。各リクエストが配列順に入る（オニオンモデル、`await next()` の前後で処理）。CORS、サイト全体認証、アクセスログ、`routers('./src/routers')` でスキャンした API はここに掛ける。

配列の各要素はミドルウェア token：`middleware.web(...)`、`formatError(...)`、`routers(...)` など。**順序が意味を持つ**——手前が先に入り、後から出る。通常、認証／ログを前、`routers(...)` を後ろへ。

特定 URL グループだけのロジックは [Router](/ja/web/router) または単一ルートの mount へ。WebApp に全部詰めない。

```typescript
import { middleware } from '@aomex/common';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:9]
    middleware.web(async (ctx, next) => {
      // [!code highlight]
      const start = Date.now();
      await next();
      const cost = Date.now() - start;
      const { method, url } = ctx.request;
      logger.info(`${method} ${url} ${cost}ms`);
    }),
    routers('./src/routers'),
  ],
});
```

グローバルミドルウェアが `ctx` にフィールドを載せた（例 `ctx.tenant`）ら、入口ファイルで `declare module '@aomex/web' { namespace WebApp { interface Props ... } }` を書き、業務の型が見えるようにする。ルートに [response()](/ja/web/response) があると `ctx.send` / `ctx.throw` の body 形状は宣言に沿って狭まる。

`mount` 未指定は空キュー——プロセスは起動するがルートがなく、ブラウザはフレームワーク既定の未マッチ動作に当たる。

## shutdown

プロセスが `SIGTERM` / `SIGINT`（`docker stop`、Ctrl+C、K8s ローリングなど）を受けると、WebApp は**グレースフルシャットダウン**：`onShutdown` フックと `server.close()` を並行実行 → タイムアウトで強制切断 → 登録済み `combineServices` 袋と `registerLifecycle` を破棄 → **`exit` イベント**を発火。リソース解放が済めばプロセスは自然終了する；[app.on('exit')](#apponexit) で `process.exit` を強制するのは**できるだけ避ける**——ハングはまだ終わっていないロジックがあるサイン。

| サブプロパティ | 必須 | 役割                                                         | 既定             |
| -------------- | ---- | ------------------------------------------------------------ | ---------------- |
| `timeout`      | 任意 | 進行中リクエスト終了の上限；期限で強制 `closeAllConnections` | `5000`（ミリ秒） |

`timeout` は**ミリ秒の数値のみ**（例 `10_000`）。`'10s'` は書かない。ローカル開発ではめったに変更しない。本番でアップロード、ロングポーリング、遅いクエリがあるなら最悪のリクエスト時間に合わせて延ばす。

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
});
```

シャットダウン中は新規リクエスト不可——ロードバランサは先にインスタンスを外してからシグナルを送る。WebSocket 使用時、`WebsocketApp.attach` がシャットダウンフックを登録し `server.close` と並行で接続を drain——自分でシグナルを二重に束ねる必要はない。

## body

アップロード API や大きな JSON の webhook を開く前に、既定で足りるか確認。足りなければアプリレベルで厳しく／緩くする。**サイト全体**のリクエストボディ解析上限で、ルートの [body()](/ja/web/body) 検証とは別レイヤー。

| サブプロパティ | 役割                                                                   |
| -------------- | ---------------------------------------------------------------------- |
| `payload`      | 非ファイルボディ（JSON / urlencoded / text）の制限；全体メモリ読み込み |
| `formData`     | `multipart/form-data` アップロード制限                                 |

両方とも任意；未指定なら下表既定。

### payload

対象 Content-Type：`application/json`、`application/*+json`、`application/csp-report`、`application/x-www-form-urlencoded`、`text/*`。

| サブプロパティ | 役割                                                | 既定    | 超過         |
| -------------- | --------------------------------------------------- | ------- | ------------ |
| `maxSize`      | パッケージ全体上限；数値はバイト、または `'2mb'` 等 | `'2mb'` | HTTP **413** |

```typescript
body: {
  payload: {
    maxSize: '1mb', // [!code highlight]
  },
},
```

::: tip
公開 webhook や大 JSON の前に既定クォータを確認：全体が先にメモリへ入り、超過は **413** で **422** 検証失敗とは別。ルートだけ変え、アプリレベル `body.payload` を触らないと足りないことが多い。
:::

### formData

multipart アップロードを管轄。ルートの `body()` でファイルフィールドを宣言すると、こことの上限の**より厳しい方**が効く。アップロード詳細は [ファイルアップロード](/ja/web/attach)。

| サブプロパティ | 役割                                        | 既定                        |
| -------------- | ------------------------------------------- | --------------------------- |
| `maxFileSize`  | 単一ファイル上限（バイト数または `'20mb'`） | `50mb`（`52428800` バイト） |
| `maxFiles`     | 1 リクエストあたりのファイル数上限          | `10`                        |
| `maxFields`    | テキスト＋ファイルフィールド合計上限        | `100`                       |

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: {
    // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb', // [!code highlight]
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

## envelope

**成功と失敗を同じ JSON 外殻**にし、外側 HTTP を **200** 固定（実ステータスは body 内）するなら `new WebApp` で `envelope`。ルートでは従来どおり `send` / `throw`、書き出し前にラップ。

| サブプロパティ | 必須 | 役割                                                                             |
| -------------- | ---- | -------------------------------------------------------------------------------- |
| `content`      | 必須 | ラップ構造の宣言ツリー：組み込みスロット／`envelope.slot` で最終 JSON 形状を組む |
| `description`  | 任意 | OpenAPI に書く説明文                                                             |

`content` の葉は組み込みスロットか `envelope.slot` のみ、通常オブジェクトのネストも可。直接 `rule.string()` を入れない——実行時の値の出所がない。

| 組み込みスロット      | 実行時の意味                                                |
| --------------------- | ----------------------------------------------------------- |
| `envelope.success`    | 元ステータスが `< 400` か                                   |
| `envelope.payload`    | ラップ前のレスポンス body                                   |
| `envelope.statusCode` | ラップ前の HTTP ステータス（書き出し後の外側は 200 のまま） |

フィールド名を `data`、`result`、`payload` のどれにするかは任意——組み込みスロットをどのキーに載せるかで決まる。よく [formatError](/ja/web/errors) と併用。特定ステータスだけ素の応答は `response({ skipEnvelope: true })`。完全ルール（カスタム slot、リダイレクト／204／SSE 等の自動スキップ）は [レスポンスのエンベロープ](/ja/web/envelope)。

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  envelope: {
    // [!code focus:9]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
    description:
      '統一業務外殻：success は成否、statusCode はアプリ層ステータス、data はペイロード',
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

`envelope` を設定すると、フレームワークがグローバルミドルウェアの最外層にラップ処理を自動挿入する（OpenAPI 生成も 200 外殻に揃う）。自分で mount を二重に書く必要はない。

## listen、http、https

`listen` が HTTP をポートにバインドする。呼ばないとプロセス内に App だけ残り外部から届かない。`app.listen(port)` は `app.http({}).listen(port)` と同等で平文 HTTP。

`http(options)` / `https(options)` は Node の `http.Server` / `https.Server` を作る（まだ listen しない）。`options` は Node ネイティブと同じ。フレームワークが独自の `IncomingMessage` / `ServerResponse` を注入する——この 2 つは上書きしない。

よく触る項目：

| メソッド | よく変えるオプション             | 役割                                                            |
| -------- | -------------------------------- | --------------------------------------------------------------- |
| `http`   | `keepAliveTimeout` 等            | キープアライブ、タイムアウト（ミリ秒、Node ドキュメントと同義） |
| `https`  | `key`、`cert`（または `pfx` 等） | TLS 秘密鍵と証明書；欠けると HTTPS は起動しない                 |

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

同一プロセスで WebSocket を掛ける、または `Server` オプションを自分で制御するときは、先に `app.http({})` で server を取り、そのあと `listen`（[WebSocket アプリ入口](/ja/websocket/)）。

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({
    key: fs.readFileSync(path.resolve('ca', 'cert.key')), // [!code highlight]
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

本番では Nginx / Caddy が TLS を終端し Node HTTP にリバースプロキシすることが多い——`proxyIP` も合わせる。

`http()` / `https()` を複数回呼ぶと複数 Server が作られ、同一のシグナルシャットダウンを共有する。最後の Server を閉じたときに登録済み services / lifecycle が破棄される。マルチプロセス拡張は `pm2-runtime` / `clusterListen` / replicas の**三択**、[マルチプロセスとスケール](/ja/advanced/cluster)。

## app.on('error')

action／ミドルウェアで捕まえられない例外は、フレームワークが `emit('error', err, ctx)` し、**既定**で `expose` に応じて `logger.error` するかどうかを決める（`expose: true` の公開 4xx は汚いログを出さない）。日常の観測は渡した [logger](/ja/core/logger) とその出口（コンソール、ファイル、SentryTransport など）で足りる——報告のためだけに再度 `error` を購読する**必要はない**。

コールバックの 2 引数：

| 引数  | 意味                                                            |
| ----- | --------------------------------------------------------------- |
| `err` | 未処理の `HttpError`（`statusCode`、`expose`、`code` 等を含む） |
| `ctx` | 現在のリクエストコンテキスト（path、headers などを取得できる）  |

いつ購読するか：ログとは**無関係**なサイド効果（パス別のメトリクス、サーキットブレーカーのカウントなど）が必要なとき。大半の入口では書かなくてよい；本当に聴くときもコールバック内で「エラーログ」を手書きせず、レスポンス body も変えない。

::: warning
**ここでレスポンス body を変えない**——タイミングが遅く、既に書き出した応答と衝突しやすい。サイト全体の統一 JSON エラー形状は [formatError](/ja/web/errors)；成功失敗とも同じ外殻・外側 200 固定は [レスポンスのエンベロープ](/ja/web/envelope)。
:::

## app.on('exit')

シャットダウン完了後、フレームワークは `emit('exit', code)` するが、代わりに `process.exit` は**しない**。イベントループが空になれば（接続、タイマー、`onDestroy` / `registerLifecycle` が片付いたあと）プロセスは**自分で終了する**——それが正常な経路。

それでもリスナーを書いた場合は、「終了コードどおりにプロセスを強制終了する」と明確に決めた少数の場面に限る。コールバックに業務クリーンアップを積まない——クリーンアップは Service の `onDestroy` / `registerLifecycle` に置く。

```typescript
app.on('exit', (code) => {
  // code：正常終了は 0；onShutdown またはサービス破棄失敗は 1
  process.exit(code);
});
```

[clusterListen](/ja/advanced/cluster#clusterlisten) を使うときの各 worker の終了規約はそのページを参照。

::: warning
**できるだけ** `exit` を聴いてから `process.exit` で強引に締めない。Ctrl+C / `SIGTERM` のあとプロセスがハングするなら、まだ正常終了していないロジックやハンドルがある（閉じ忘れた DB / Redis、消していない `setInterval`、サービスの `onDestroy` が終わっていないなど）。先にライフサイクルを調べ、`process.exit` で覆い隠さない。
:::

## 次のステップ

- [HTTP ルート](/ja/web/router)：ファイル単位の URL と HTTP 動詞；action で `send` / `throw` / `redirect`
- [レスポンスの制約](/ja/web/response)：ステータスと body 形状を宣言し型と OpenAPI を狭める
- [query](/ja/web/query) / [params](/ja/web/params) / [body](/ja/web/body)：入力検証の三つ
- [サーバープッシュ SSE](/ja/web/sse)：`ctx.sse` / stream / 再接続
- [エラー形式](/ja/web/errors)：`ctx.throw` 後の JSON エラー体
- [レスポンスのエンベロープ](/ja/web/envelope)：統一 JSON 外殻、外側 HTTP 200
- [マルチプロセスとスケール](/ja/advanced/cluster)：`pm2-runtime` / `clusterListen` / replicas の三択
