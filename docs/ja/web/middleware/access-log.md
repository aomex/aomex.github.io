---
outline: deep
---

# アクセスログ

API を公開したあと、知りたいのはだいたい次のことです。どの IP がどのパスを叩いたか、どんなステータスが返ったか、何ミリ秒かかったか。この「HTTP リクエスト 1 本につき 1 行」の記録をアクセスログと呼びます。Nginx の [`access_log`](https://nginx.org/en/docs/http/ngx_http_log_module.html) が同じ仕事をします。前段にリバースプロキシが無いとき、またはログに Node に入って初めて取れるフィールド（ユーザー id、テナント）を載せたいときに、アプリ側のミドルウェアを使います。

`@aomex/access-log` の `httpAccessLog()` は、各 HTTP リクエストが終わったあとに 1 行書きます。このページは HTTP だけを扱います。すでに動く [Web アプリ](/ja/web/) があり、`src/web.ts` に `logger` があり、パスを突き合わせるルートが少なくとも 1 本ある前提です。本番で前段にすでに Nginx / ゲートウェイがあるなら、エッジのアクセスログを優先します。

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/access-log
```

ファイルに書くときは、プロジェクトにすでにある `@aomex/logger` も使います（スキャフォールドはたいてい入れ済みです）。`import { FileTransport } from '@aomex/logger'` がパッケージを見つけられないときは、`pnpm add @aomex/logger` を実行します。

## ルートの前に載せ、端末に 1 行増えるはず

`httpAccessLog()` を `routers` の**前**に置きます。以降の処理（404、検証 422 を含む）が終わったあとに、その 1 行が書かれます。後ろすぎると、早く抜けたリクエストが記録されず、処理時間も見たい「サイト全体」と合いません。

```typescript
// src/web.ts
import { httpAccessLog } from '@aomex/access-log';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    httpAccessLog(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

何も設定しないとき、ログは**今のプロセスのコンソール**に出ます。1 行の順番は IP、メソッド、パス、ステータス、処理時間、応答サイズです。プロジェクトのルートで `pnpm start` したあと、実在するルートを叩きます：

```bash
curl -s http://localhost:3000/users
```

`src/web.ts` を動かしている端末に、だいたい次のような行が出るはずです：

```text
::ffff:127.0.0.1 GET /users 200 12ms 48b
```

数字は変わります。ステータスの色も違います。2xx は緑寄り、4xx は黄寄り、5xx は赤寄りです。パスは端末では灰色になることがあります。ファイルや収集ではプレーンテキストとして扱います。

わざと存在しないパスを叩いても、やはり 1 行増え、ステータスは 404 のはずです。端末がまったく動かないときは、まずミドルウェアが `routers` の後ろに載っていないか、ログを切っていないか（後述の `disabled`）を見てください。

`routers` の**後ろ**に載せると、多くのリクエストはすでに終わっていて、アクセスログのミドルウェアまで回らず、端末はパッケージを入れていないように静かです。

アクセスログは流量と処理時間を見るのに向いています。注文や権限変更の**唯一の監査**にはしないでください。そうした操作は業務ログや監査テーブルにも書く必要があります。[ログ](/ja/core/logger) を見てください。

## 1 行に何のフィールドを載せるか：`format`

`format` はその 1 行のテンプレートです。既定は次と同等です：

```text
[ip] [method] [url] [statusCode] [duration] [contentLength]
```

角括弧の中の名前は、今のリクエストの実値に置き換わります。括弧や名前を手書きで間違えないよう、`HttpAccessLogToken` で組み立ててください。

| Token | ログに書く内容 |
| --- | --- |
| `HttpAccessLogToken.ip` | クライアント IP |
| `HttpAccessLogToken.method` | HTTP メソッド。例：`GET` |
| `HttpAccessLogToken.url` | パス（クエリ文字列を含む） |
| `HttpAccessLogToken.statusCode` | ステータス |
| `HttpAccessLogToken.duration` | 処理時間 |
| `HttpAccessLogToken.contentLength` | 応答サイズ |
| `HttpAccessLogToken.contentType` | 応答の Content-Type |

本番で収集基盤のフィールド順に合わせたいとき、または Content-Type も見たいときに `format` を変えます。設定しなければ既定の並びで、ローカルには十分です。

```typescript
// src/web.ts
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
    HttpAccessLogToken.contentType, // [!code highlight]
  ].join(' '),
}),
```

もう一度 `curl` すると、その行の末尾は既定のサイズではなく、`application/json` のような型になるはずです。`format` に独自の名前（次の節の `[userId]` など）を書いたのに、`customTokens` に同じ名前の関数が無いと、角括弧がログにそのまま残ります。

## ファイルへ出す：`transports`

`transports` は、その 1 行をどこへ送るかを決めます。各要素は `@aomex/logger` の出口インスタンスで、`new Logger` のときの `{ transport, level }` ではありません。

- 既定：コンソール出口が 1 つ。ローカル開発で何も設定しなければ、アプリを起動した端末にログが見えます。
- ディスクに残す、業務ログとファイルを分ける、収集に渡すときに変えます。
- 空配列 `[]` を渡すと何も書かず、切ったのと同じです。前段にすでに Nginx があり、アプリでもう一度出したくないときに、これか下の `disabled` を使います。

専用のアクセスログファイルへ書く：

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';
import { FileTransport } from '@aomex/logger';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
  ].join(' '),
  transports: [new FileTransport({ file: './logs/access.log' })], // [!code focus:2]
}),
```

何回かリクエストしたあと、プロジェクトルートの `logs/access.log` を開くと、同じ形式の行が見えるはずです。ディレクトリが無いとき、ファイル出口は作成を試みます。パスを間違えた、またはプロセスに書き込み権限が無いと、リクエスト自体は成功してもファイルは空のままなので、エラーログを見てください。

複数の出口に同時に送れます。例えばコンソールとファイル：

```typescript
import { ConsoleTransport, FileTransport } from '@aomex/logger';

httpAccessLog({
  transports: [ // [!code focus:4]
    new ConsoleTransport(),
    new FileTransport({ file: './logs/access.log' }),
  ],
}),
```

空配列で切る：

```typescript
httpAccessLog({
  transports: [],
}),
```

本番に Nginx があるときは、ゲートウェイの `access_log` を**優先**します。独自フィールドが必要なとき、または前段にリバースプロキシが無いときにアプリ層でディスクへ残し、業務ログとは別ファイルにして、検索で混ざらないようにします。ファイル出口のほかの書き方は [ログ](/ja/core/logger) を見てください。

## 層ごと切る：`disabled`

`disabled` が `true` のとき、ミドルウェアはリクエストを通し、アクセスログは一切書きません。

- 既定：`false`。
- テスト環境、または調査中に一時的に黙らせたいが `mount` からこの行を消したくないときに使います。
- `transports: []` と同じ効果で、どちらもログを書きません。どちらか一方で足ります。

```typescript
httpAccessLog({
  disabled: true,
}),
```

もう一度 `curl` すると、端末にアクセスログの行は増えないはずです。業務 API はこれまでどおり返るはずです。環境で閉じたいだけなら、`process.env` をブラケットで使います。例えば `disabled: process.env['NODE_ENV'] === 'test'`。

## 業務フィールドを足す：`customTokens`

既定の 1 行にはユーザー id がありません。ログは後続のミドルウェアとルートが終わったあとに書くので、より内側の認証がすでに身分を `ctx` に書いていれば、ここで読めます。

`customTokens` は「名前 → 関数」です。関数は完全な `ctx` を受け取り、文字列を返す必要があります（`async` でもよい）。`format` では同じ名前を角括弧で使います。関数名が `userId` なら、テンプレートには `[userId]` と書きます。

先に [認証](/ja/web/auth/) を済ませ、認証ミドルウェアがアクセスログの**内側**にあることを確認します（グローバルのアクセスログが先、ルートの `authenticate` が後）。ログイン状態が無い公開 API は `-` のようなプレースホルダを書き、`undefined` が出ないようにします。

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: `${HttpAccessLogToken.method} ${HttpAccessLogToken.url} [userId] ${HttpAccessLogToken.statusCode}`,
  customTokens: { // [!code focus:6]
    userId: (ctx) => {
      const data = ctx.auth?.bearer?.data as { id?: number } | undefined;
      return String(data?.id ?? '-');
    },
  },
}),
```

正当な Bearer を付けてプライベート API を叩くと、ログに数字の id が出るはずです。token 無しの公開 API は `-` のはずです。`ctx.auth.bearer.data` の形は、ストラテジーの `onLoaded` で返すオブジェクトに合わせます。上の `id` を自分のフィールド名に変えてください。

独自関数からオブジェクトを返さないでください。業務フィールドが複数必要なときは、token を複数書き、それぞれ文字列を返します。

[応答時間](/ja/web/middleware/response-time) と一緒に使うことが多いです。応答ヘッダの `X-Response-Time` はブラウザとゲートウェイ向け、ログの `duration` は収集基盤の集計向けです。リアルタイムチャネルの接続 / メッセージログは [アクセスログ（WebSocket）](/ja/websocket/access-log) にあり、2 通りの書き方を同じ入口に混ぜないでください。
