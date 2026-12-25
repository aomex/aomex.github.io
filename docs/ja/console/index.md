---
outline: deep
---

# Console アプリケーション入口

Console は aomex のターミナルコマンド入口です。プロジェクトルートで `pnpm aomex あるコマンド` と打つと、そのコマンドを実行してプロセスが終わります。[Web アプリケーション](/ja/web/) は HTTP ポートを待ち続けます。Console はデータベース移行、キャッシュのウォームアップ、OpenAPI をファイルへ書き出す作業、そして [定期タスク Cron](/ja/console/cron) に向きます。DB 照会、外部 API、キャッシュの読み書きはどちらも [サービス層](/ja/core/service) に置き、ログは同じ [Logger](/ja/core/logger)、引数の検証は同じ [バリデータ](/ja/validators/) を使います。

まだプロジェクトがなければ、先に [クイックインストール](/ja/starting/installation) で一式を生成してください。スキャフォールドは Node.js `>=26.13.0` を要求し、`src/cli.ts`、`src/services/logger.service.ts`、それに `package.json` の `aomex` スクリプトを用意します。下でファイルごとに照合できるようにします。

まず `hello` を動かしてください。コマンドをファイルに分ける方法は [コマンドルーティング](/ja/console/commander)、`--out` のようなスイッチは [入力パラメータ](/ja/console/options) を見てください。

|          | Web                                      | Console                                                                 |
| -------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| どう起動するか | ブラウザやクライアントが HTTP リクエストを送る               | ターミナルで `pnpm aomex コマンド名` と打つ                                          |
| どう照合するか | HTTP メソッド + パス（例: `GET /users`）      | コマンド名（例: `hello`、`cache:warm`）                                      |
| 入力はどこから | query / body / params                    | コマンドラインオプション。[`options()`](/ja/console/options) が `ctx.options` にまとめる   |
| 言語     | リクエストヘッダーで交渉できる                           | 言語コードを一つ固定で書く                                                      |
| 終わったあと | プロセスはポートを待ち続ける                           | 一回きりのコマンドは通常 `run` のあと `exit` し、プロセスが終わる                        |

## パッケージを入れ、aomex スクリプトを書く

自分で作り、スキャフォールドを使っていない場合は、**プロジェクトルート**で実行します。`@aomex/console` の peer は `@aomex/common` と `@aomex/logger` です。足りなければ一緒に入れてください。

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

スキャフォールドのプロジェクトでは、たいていこれらはすでに入っています。インストールは飛ばして構いません。

`@aomex/console` はグローバルの `aomex` コマンドをもう出しません。本当の入口はパッケージ内のサブパス **`@aomex/console/bin`** です。プロジェクトルートの `package.json` を開き、`scripts` に次の一行があるか確認してください（スキャフォールドならたいてい書いてあります）。

```json
{
  "scripts": {
    "aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"
  }
}
```

- `--config-file`：Node がプロジェクトルートの `node.config.json` を読むようにします（スキャフォールドならこのファイルはだいたい入っています）。
- `--env-file-if-exists=.env`：プロジェクトルートに `.env` があれば読み込みます。なくてもエラーにはなりません。

定期タスクの子プロセスは、まずスケジューラプロセスのこれらの Node 起動引数をそのまま引き継ぎ、続けて Cron ページの [`child`](/ja/console/cron#子プロセスの起動引数-child) で自分用の引数を足します。CLI に必要な Node フラグは、この一本のスクリプトに書いておけば足ります。

`@aomex/console/bin` はプロジェクトルートまたは `src/` の下で入口ファイルを探します。名前は `cli.ts`、`cli.js`、`cli.mts`、`cli.mjs` のいずれかです。見つからないと、ターミナルに次のような文が出ます。

```text
CLI entry file is not found, Did you forget to create file "cli.ts" or "src/cli.ts"
```

このときは、パスが `src/cli.ts`（またはプロジェクトルートの `cli.ts`）になっていること、そしてコマンドを**プロジェクトルート**で打ったことを先に確認してください。

## 入口ファイルを書き、hello を動かす

まだ `src/cli.ts` がなければ、`src/` の下にこのファイルを新規作成し、下のブロックを丸ごと貼ってください。ここではまず `hello` を入口に直接書き、すぐ動かせるようにします。あとでコマンドは `src/commanders/` に分けます。

スキャフォールドで既に `pnpm aomex hello` が動くなら、下のファイルと照合するだけで、丸ごと上書きしなくて構いません。`app.run()` / `app.exit()` は `import.meta.main` で包むことを勧めます。ほかのスクリプトから import したときに、誤ってコマンドが走らないようにするためです。

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const commander = new Commander();
commander.create('hello', { // [!code focus:5]
  action: async () => {
    logger.info('hello from console');
  },
});

const app = new ConsoleApp({
  logger,
  language: 'ja-JP',
  mount: [commanders([commander])],
});

if (import.meta.main) {
  const code = await app.run();
  await app.exit(code);
}

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

`new ConsoleApp({ logger, language, mount })` のうち、`logger` と `language` は必須です。抜けるとエディタが赤くします。`mount` は、ミドルウェアやコマンドをアプリに載せる仕組みです。ここでは `commanders([commander])` で上のコマンドを載せています。

`import.meta.main` は、このファイルを直接実行したときだけ真になります。そのとき初めて `await app.run()` がターミナルのコマンドを実行し、続けて `await app.exit(code)` で後始末します。テストやほかのスクリプトがこのモジュールを `import` したときは `import.meta.main` が偽なので、誤ってコマンドが走ったり、サービスを閉じたりしません。

末尾の `declare module` は、グローバル `mount` がコンテキストに載せるフィールドの型を足します。いまはまだコンテキストにフィールドを載せていないので、ひとまずコピーしてください。書かないと、実行時には値があるのに型には無い、という状態になり得ます。

業務コードでは、上で import した `logger` をそのまま使います。`ctx.logger` と同じインスタンスで、`ctx` しか受け取れないミドルウェア向けに残してあります。

まだ logger がなければ、先に [ログ](/ja/core/logger) に沿って `src/services/logger.service.ts` を作り、戻ってきてください。パスエイリアス `@/` は `src/` を指します。エイリアスがなければ、相対パス、たとえば `./services/logger.service.js` に変えてください。

**プロジェクトルート**で実行します。

```bash
pnpm aomex hello
```

スクリプトを通さず、同じ入口を直接呼んでも結果は同じです。

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs hello
```

成功すると、ターミナルに info ログが一行出ます。内容は `hello from console` のようなものです（具体的な形は Logger の出力先次第）。そのあとプロセスはプロンプトに戻ります。終了コードが `0` かどうかは、次の一行で確認できます。

```bash
echo $?
```

コマンド名を付けず `pnpm aomex` または `pnpm aomex -h` だけ打つと、いま登録されているコマンド一覧が出ます。あるコマンドに `--help` を付けると、そのコマンドのオプション説明が出ます。

設定を間違えたときのよくある現象です。

- コマンド名を間違えた：ターミナルに「コマンド『xxx』は存在しません」と出て、終了コードは `1`。文言は `language` に従います。
- `mount` に載せ忘れた：ファイルには `create` があるのに、CLI ではそのコマンドが見つかりません。
- `src/cli.ts` のパスやファイル名が違う：起動時に CLI 入口が見つからない、と出ます。

コマンドが失敗したら、終了コードはゼロ以外にしてください。静かに終わったのに終了コードが `0` のままだと、CI は成功とみなします。例外を投げるか、`run` がゼロ以外の終了コードを返すようにしてください。

## Web 入口は import 時にサーバーを起動しない

Console で OpenAPI を書き出すとき、テスト、ほかのスクリプトは、よく `import { app } from '@/web'` します。`src/web.ts` がファイル先頭で `app.listen(...)` を呼んでいると、`pnpm aomex openapi` を走らせただけで HTTP も副作用として立ち上がり、ポートが埋まっていることがあります。

**`app.listen()` を `if (import.meta.main) { … }` で包んでください。** `src/web.ts` を直接実行したとき（たとえば手元で HTTP を上げるとき）だけポートを待ちます。Console が import したときはサーバーを起動しません。

`src/web.ts` を開き、ポート待ちの数行を下のように変えてください。その前の `new WebApp({ … })` は、あなたのプロジェクトのまま残します。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000, () => { // [!code --]
  console.log('HTTP サーバーを起動しました'); // [!code --]
}); // [!code --]
if (import.meta.main) { // [!code ++]
  app.listen(3000, () => { // [!code ++]
    console.log('HTTP サーバーを起動しました'); // [!code ++]
  }); // [!code ++]
} // [!code ++]
```

変えたあと、`pnpm start`（または普段 HTTP を上げる方法）でサイトはこれまでどおり開けます。別のターミナルで `pnpm aomex -h` を打っても、HTTP 起動ログは出ないはずです。OpenAPI をファイルへ書き出す手順は [OpenAPI を生成](/ja/openapi/) を見てください。

## logger

`logger` は [`Logger`](/ja/core/logger) のインスタンス（`new Logger({ transports })`）です。ConsoleApp に渡すと、フレームワークのエラーログも `ctx.logger` も、この一本を使います。

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger, // [!code highlight]
  language: 'ja-JP',
  mount: [commanders('./src/commanders')],
});
```

`logger` を渡さないと TypeScript がエラーになり、アプリは作れません。最初にログを書いたときに初めて出力先へつなぎます。`app.exit()` では、ほかのサービスと一緒に片付けます。

## language

CLI にはブラウザのような `Accept-Language` リクエストヘッダーが無いので、`language` は言語コードの文字列一つだけです。たとえば `zh-CN`、`en-US`、`ja-JP`。効果はサイト全体を一つの言語に固定するのと同じで、`options()` の検証失敗メッセージや「コマンドが存在しない」といったフレームワーク文言も、この一つの言語になります。

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'ja-JP', // [!code highlight]
  mount: [commanders('./src/commanders')],
});
```

言語コードはハイフンで書きます。`ja-JP` です。`zh_CN` は型を通りません。ここには文字列の言語コードを入れます。Web 側の `{ mode, header }` オブジェクトは HTTP 用です。Web でリクエストヘッダーから交渉したい場合は [Web アプリケーション入口 · language](/ja/web/#language) を見てください。業務側の文言は [アプリケーション i18n](/ja/advanced/i18n) です。

## mount

`mount` は、Console アプリ全体に載せるミドルウェアのリストです。`mount` を書かなくてもアプリは作れますが、ターミナルには業務コマンドが一つもありません。

いちばんよく使うのは次のとおりです。

- `commanders('./src/commanders')`：ディレクトリ内のコマンドを走査します。[コマンドルーティング](/ja/console/commander) を見てください。
- `crons({ … })`：定期スケジュールを起動します。[定期タスク Cron](/ja/console/cron) を見てください。
- `openapi({ … })`：OpenAPI をファイルへ書き出します。[OpenAPI を生成](/ja/openapi/) を見てください。

グローバル `mount` がコンテキストにフィールドを載せるなら、ファイル末尾の `declare module` を残してください。

## コマンドを実行する：app.run()

`app.run()` は一つのコマンドを解析して実行し、終了コードを返します。`0` が成功、`1` が失敗です。

引数を渡さないときは、いまのプロセスのコマンドラインから読みます。ターミナルで `pnpm aomex cache:warm` と打つのと同じです。テストやオーケストレーションのスクリプトでは、コマンドラインを変えずに、コマンド名と引数を直接渡すこともできます。

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

`run()` はこの一つのコマンドを走らせて終了コードを返すだけです。データベース接続や Logger などのサービスは破棄しませんし、プロセスも終わらせません。テストでは `await app.run('hello')` だけ呼び、戻り値が `0` か `1` かを見て構いません。

コマンド実行中に例外が出ると、`run()` は `1` を返します。既定では、渡した `logger` にエラーを書きます。自分で先に `app.on('error', …)` を書いた場合、フレームワークはこの既定ログを足しません。コールバックの中で自分で記録してください。

## 終わったあとの後始末：app.exit()

一回きりのコマンドが終わっても、Logger、データベース、キャッシュ接続がハンドルを握ったままだと、イベントループが空にならず、プロセスが残り続けます。このとき **`await app.exit(code)`** を呼びます。

1. 登録済みのサービスを破棄します（`combineServices` / `registerLifecycle` の一式）。
2. `process.exitCode` に、渡した `0` または `1` を書きます。
3. アプリの **`exit` イベント**を発火します。

フレームワークは `process.exit` を呼びません。ハンドルがすべて解放されれば、プロセスは自分で終わり、先に書いた終了コードを持ちます。接続やタイマーが閉じきっていないとプロセスが残り、ライフサイクルを後から追いやすくなります。破棄中に例外が出ると、`console.error` で出し、終了コードを `1` にしてから `exit` イベントを発火します。このときは Logger を通りません。破棄のあとで再び接続してハンドルを握るのを避けるためです。

```typescript
if (import.meta.main) {
  const code = await app.run();
  await app.exit(code);
}
```

`code` を渡さない場合：成功時は、すでに設定した `process.exitCode` を書き換えません。それでも `exit` は発火します（イベント引数は `0`）。失敗時はコードを `1` にします。Ctrl+C、またはプロセスが終了シグナルを受け取ったときは、このコード無しの経路を通り、先に設定した失敗コードを上書きしません。

`exit()` は繰り返し呼べます。実際の後始末は一度だけです。

テストでは通常 `run()` だけ呼び、そのあとのプロセス終了は見ません。テストフレームワークがプロセスを回収します。

[Cron](/ja/console/cron) のスケジューラコマンド（たとえば `cron:start`）は、スケジュールが止まるまで `run()` が戻りません。このときも、`run` が戻ってから `exit` します。スケジュールがまだ動いているうちに先に `exit` すると、サービスが壊れ、定期タスクも止まります。

::: warning
`exit` を聞いてから `process.exit` で強引に終わらせるのは、できるだけ避けてください。「接続やタイマーが閉じきっていない」問題が隠れ、プロセスが残ったときの調査も難しくなります。先にサービスの破棄処理を確認してください。終了コードでプロセスを強制終了したいと分かっているときだけ、下の書き方を検討します。

```typescript
app.on('exit', (code) => {
  // code：きれいに終わったときは渡した値（コードを省略したときは 0）。破棄失敗は 1
  process.exit(code);
});
```

:::

コマンドをファイルに分ける方法は [コマンドルーティング](/ja/console/commander)。コマンドラインのスイッチは [入力パラメータ](/ja/console/options)。同じコマンドを時刻表で走らせる方法は [定期タスク Cron](/ja/console/cron)。
