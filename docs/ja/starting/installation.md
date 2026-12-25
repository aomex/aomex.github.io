---
outline: deep
---

# クイックインストール

aomex は Node.js のサービスを書くためのものです。一方でブラウザや App に HTTP の API を出し、もう一方でターミナルのコマンドと定期タスクを用意します。このページでは、公式のスキャフォールドでゼロからプロジェクトを作ります。スキャフォールドがログ、言語、シャットダウンなどの必須項目を先に埋めてくれます。起動したあと、ブラウザでトップを開くと `Hello World` が見えます。

## 前提

手元に [Node.js](https://nodejs.org/) `>=26.13.0` が必要です。ターミナルで `node -v` を実行し、`v26.13.0` 以上が見えれば大丈夫です。それより古い場合は、公式サイトで今必要なバージョンを入れてください。

パッケージマネージャは `pnpm`、`yarn`、`npm` のどれでも構いません。下の例は `pnpm` を前提にしています。まだ pnpm がなければ、Node に付いている npm で入れられます。

```bash
npm install -g pnpm
```

スキャフォールドが生成するプロジェクトは、Docker でローカルの Redis を起動します。データベースを選んだ場合は、対応するデータベースも起動します。先に [Docker](https://docs.docker.com/)（または [OrbStack](https://orbstack.dev/)）を開き、動いていることを確認してください。Docker が動いていないと、あとの `pnpm start` はコンテナを起こすところで止まります。[pnpm](https://pnpm.io/) は依存のインストールとスクリプトの実行に使います。

## プロジェクトを作る

プロジェクトを置きたいディレクトリでターミナルを開き、次のどれかを実行します。どのコマンドで起動したかで、スキャフォールドはそのパッケージマネージャを選びます。あとから `--pm` で上書きすることもできます。

```bash
pnpm create aomex
yarn create aomex
npm create aomex
```

ターミナルが項目ごとに聞いてきます。初めてなら案内に従って選べばよく、迷ったら先に既定値を使い、プロジェクトができてから直します。

| だいたい何を聞いているか | どう選べばよいか |
| --- | --- |
| プロジェクトのディレクトリ名 | 小文字、数字、ハイフン、アンダースコア。例: `my-api`。スペースは使わない |
| どのプラットフォームを有効にするか | 既定で Web（HTTP）と Console（コマンド / Cron）が付く。長い接続でプッシュするなら Websocket を足す |
| どの ORM を使うか | ORM はデータベースの読み書きを手伝うライブラリです。まだ決めていなければ「なし」を選べます |
| データベース | Prisma か Drizzle を選んだときだけ聞かれます。Drizzle はいま MySQL / PostgreSQL / SQLite に対応しています |
| 認証 | ログインやトークンまわり。まだログインを作らないなら「なし」でよい |
| タイムゾーン | プロセスが使うタイムゾーン。例: `Asia/Shanghai` |

対話では聞かれず、既定値がそのまま使われる項目もあります。ドキュメント UI は Scalar、ログはターミナルとファイル、Web ミドルウェアはアクセスログと分散トレース、クラスタは単一プロセスです。変えるときは、あとのコマンドライン引数を使います。

作成の途中で、スキャフォールドが依存を自動で入れます。最後にターミナルへ「プロジェクトを作成しました」のような案内が出て、次のようなコマンドを示します。

```bash
cd my-api && pnpm start
```

プロジェクト名を `HelloAomex` にすると、ディレクトリは小文字のハイフン形式（例: `hello-aomex`）に揃います。あとはターミナルが実際に出したディレクトリ名で入ってください。同じ名前で中身のあるフォルダがすでにカレントにあると、スキャフォールドは止まって、別のプロジェクト名を求めます。Node のバージョンが足りないと、コマンドはその場で失敗します。

## 起動してトップを開く

プロジェクトのディレクトリに入ります（`my-api` は実際のディレクトリ名に置き換えてください）。

```bash
cd my-api
pnpm start
```

作成時に yarn か npm を選んだ場合は、`yarn start` か `npm start` に替えます。

`pnpm start` は `.env` をコピーし（まだない場合）、Docker でローカルの依存を起動し、HTTP サービスを起こします。Console を選んでいれば、定期タスクのプロセスも起動します。成功すると、ターミナルに次のような行が出ます。

```text
HTTP server is listening, visit http://localhost:3000
```

ブラウザで [http://localhost:3000](http://localhost:3000) を開きます。スキャフォールドに付いているトップのルートは、次を返します。

```text
Hello World
```

ポートの既定は `3000` です。`.env` に `PORT=3001` と書いてある場合は、そのポートのアドレスにします。Docker が起動していないと、起動スクリプトはコンテナを起こす段階で失敗し、HTTP も上がりません。ポートが使われているときは、`PORT` を変えるか、3000 を使っているプログラムを止めてから起動します。ブラウザが開かないときは、先にターミナルに `listening` の行があるかを見てください。サービスを止めるには、`pnpm start` を動かしているターミナルで `Ctrl+C` を押します。

## ターミナルのコマンドも動くか確認する

HTTP が上がったら、別のターミナルを開き、同じプロジェクトディレクトリで実行します。

```bash
pnpm aomex -h
```

使えるコマンドの一覧が出るはずです。スキャフォールドには `hello` が入っています。

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

ターミナルに `Hello World` / `Hello Ada` のようなログが出ます。`package.json` の `aomex` スクリプトは `@aomex/console/bin` を指しています。説明は [Console アプリのエントリ](/ja/console/) を見てください。カレントがプロジェクトのルートでないと、`package.json` や `node.config.json` が見つかりません。先に `cd` でプロジェクトに入ってから実行してください。

## 引数で質問を飛ばす

スクリプトや CI では、引数で質問を飛ばせます。渡していない項目は、聞くものはまだ聞き、もともと聞かないものは既定値のままです。引数をすべて渡し切ったときだけ、質問が完全に止まります。

| 引数 | 何をするか | いつ使うか / 既定 | 例 |
| --- | --- | --- | --- |
| `--project` | プロジェクトのディレクトリ名 | 渡さないと質問する。小文字、数字、`-`、`_` だけ | `--project=my-api` |
| `--node` | プロジェクトに書く Node のバージョン | 渡さないと、いまの最新 LTS を使い、かつ `26.13.0` を下回らない。選択は出ない | `--node=26.13.0` |
| `--pm` | パッケージマネージャ | 渡さないと、実行した create コマンドに合わせる | `--pm=pnpm` |
| `--platforms` | どのプラットフォームを有効にするか | 渡さないと質問する。既定は Web + Console。`websocket` を付けると自動で `web` も付く | `--platforms=web,console,websocket` |
| `--orm` | どの ORM を使うか | 渡さないと質問する。`prisma` / `drizzle` / `mongoose` / `none` | `--orm=prisma` |
| `--db` | データベース | Prisma か Drizzle を選んだときだけ必要。Drizzle は `mysql` / `postgresql` / `sqlite` のみ | `--db=mysql` |
| `--auth` | 認証。カンマで複数可 | 渡さないと質問する。`none` は無効。`oauth2-client`、`wechat` などの入口も書ける | `--auth=bearer,jwt` |
| `--oauth2-presets` | OAuth2 のベンダー | `oauth2-client` と一緒に使い、名前を出したベンダーだけ生成する | `--oauth2-presets=github,google` |
| `--web-plugins` | 追加の Web ミドルウェア | 質問しない。既定は `access-log,async-trace`。`cors` / `etag` / `helmet` / `response-time` は常に入れる | `--web-plugins=access-log,async-trace` |
| `--docs` | API ドキュメントのページ | 質問しない。既定は `scalar`。`swagger` / `redoc` / `none` | `--docs=scalar` |
| `--logger` | ログの出口。カンマで複数可 | 質問しない。既定は `console,file` | `--logger=console,file` |
| `--console-middlewares` | Console 側のプラグイン | 質問しない。`cron` は常に入り、`openapi` などを足せる | `--console-middlewares=openapi` |
| `--lang` | フレームワークの案内文の既定言語 | 質問しない。既定は手元の言語。合わなければ `en-US` | `--lang=ja-JP` |
| `--tz` / `--timezone` | プロセスのタイムゾーン | 渡さないと質問する | `--tz=Asia/Shanghai` |
| `--cluster` | マルチプロセスの方式 | 質問しない。既定は `none`。三つの方式は重ねない | `--cluster=none` |

一度に生成する例（プロジェクトの外のディレクトリで実行）:

```bash
pnpm create aomex -- \
  --project=hello-aomex \
  --node=26.13.0 \
  --pm=pnpm \
  --platforms=web,console \
  --orm=prisma \
  --db=mysql \
  --auth=bearer \
  --web-plugins=access-log,async-trace \
  --docs=scalar \
  --logger=console,file \
  --console-middlewares=openapi \
  --lang=ja-JP \
  --tz=Asia/Shanghai \
  --cluster=none
```

`--orm=drizzle --db=sqlserver` のような組み合わせはサポートされていません。Drizzle が対応するデータベースに変えるか、Prisma にしてください。`--platforms=websocket` のときは、WebSocket が HTTP サービスに乗るので、Web も付きます。

## 生成されたファイルで、普段どこを直すか

バージョンによってファイルは少し増減します。まず次を覚えておいてください。

- `src/web.ts`: HTTP を起動する
- `src/cli.ts`: ターミナルのコマンド、Cron、OpenAPI のディスク書き出しを起動する
- `src/routers/`: API を書く
- `src/commanders/`: ターミナルのコマンドを書く
- `src/services/`: データベース、キャッシュ、外部サービス
- `src/middleware/`: 認証、エラー形式、アクセスログなど。書いたら `web.ts` か個別のルートに載せる

| ファイル / ディレクトリ | 何のために直すか |
| --- | --- |
| `src/web.ts` | HTTP を起こす。必須の logger、language、proxyIP はスキャフォールドが書いてあるので、先に消さない |
| `src/cli.ts` | ターミナルのコマンド / Cron / OpenAPI のディスク書き出しを起こす |
| `src/ws.ts` | WebSocket を起こす（作成時に websocket を付けたときだけある） |
| `src/routers/` | API を書く。ファイル名は `xxx.router.ts` にし、Router をエクスポートする |
| `src/channels/` | WebSocket のイベントを書く。ファイル名は `xxx.channel.ts`（ws があるとき） |
| `src/commanders/` | CLI コマンドを書く。ファイル名は `xxx.cmd.ts` |
| `src/middleware/` | 再利用するミドルウェア。ファイル名は `xxx.md.ts` |
| `src/services/` | 業務ロジック。データベースの呼び出しをルートの action に詰め込まない |
| `src/schemas/` | 複数の API で共有する検証フィールド。ファイル名は `xxx.schema.ts` |
| `src/configs/` | 環境変数を読み、環境ごとに設定を切り替える |
| `src/models/` | Drizzle / Mongoose のモデル（対応する ORM を選んだとき） |
| `src/generated/` | Prisma の生成物（Prisma を選んだとき）。手で直さない |
| `prisma/schema.prisma` | Prisma のモデルと関係（Prisma を選んだとき） |
| `drizzle.config.ts` | Drizzle のマイグレーション設定（Drizzle を選んだとき） |
| `.env` | ローカルの鍵とポート。git にコミットしない |
| `aomex.md` | AI 向けのプロジェクト規約。ルートの `AGENTS.md` がここを指す |

使わないディレクトリはあとで消しても構いません。CORS、認証、API ドキュメントなどの機能は独立した `@aomex/*` パッケージにあり、使うときに入れます。

## `/hello` の API を一本足す

目標は `GET /hello` を増やし、ブラウザで開いたら JSON が見えることです。`routers('./src/routers')` は `src/routers/` ディレクトリを読み、中でエクスポートされた Router をアプリに載せます。なので新しいルートファイルを作ればよく、普通は `src/web.ts` を直す必要はありません。

プロジェクトに `src/routers/hello.router.ts` を新しく作り、下の全文を貼ります。`query()` は URL の `?` の後ろのパラメータを宣言します。`rule.string().default('world')` は、`name` が来なければ `world` とし、来た場合は文字列でなければならない、という意味です。

```typescript
// src/routers/hello.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', { // [!code focus:8]
  mount: [
    query({ name: rule.string().default('world') }),
  ],
  action: async (ctx) => {
    ctx.send({ message: `hello, ${ctx.query.name}` });
  },
});
```

`pnpm start` が動いたままなら、保存したあとでたいてい再読み込みされます。再読み込みされないときは、先に `Ctrl+C` してから、もう一度 `pnpm start` を実行します。

ブラウザで開きます。

- [http://localhost:3000/hello](http://localhost:3000/hello) → `{"message":"hello, world"}` が見えるはず
- [http://localhost:3000/hello?name=ada](http://localhost:3000/hello?name=ada) → `{"message":"hello, ada"}` が見えるはず

ファイル名が `*.router.ts` でない、または `export const router = new Router()` がないと、このルートは載らず、`/hello` にアクセスすると 404 になります。`ctx.send` を書き忘れると、ブラウザがタイムアウトするまで待ち続けることがあります。`name` が検証を通れない値だと、リクエストは action に入らず、検証失敗（よくあるのは 422）を返します。

## 自分でコマンドを一本足す

Console と Web は `src/services/` と `src/schemas/` を共有します。コマンドのファイルは `src/commanders/` に置きます。スキャフォールドにはすでに `hello` があるので、そのまま実行できます。

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

自分でコマンドを足すときは、`xxx.cmd.ts` でファイルを作ります。書き方は [Console アプリのエントリ](/ja/console/) を見てください。定期タスクは [Cron](/ja/console/cron)、API の説明をファイルに書き出すのは [OpenAPI を生成](/ja/openapi/) です。

API をどう登録し、フィールドをどう検証するかは、続けて [Web アプリのエントリ](/ja/web/) と [API ルート](/ja/web/router) を見てください。Express、Koa、NestJS、Fastify、Hono、Egg から移る場合の対照は [移行ガイド](/ja/migrate/) にあります。
