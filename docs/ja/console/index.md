---
outline: deep
---

# Console アプリケーションのエントリ

ターミナルで動くコマンドのエントリを作ります。Web と **同じ** services、logger、バリデータを共有しますが、舞台は CLI です。マイグレーション、キャッシュウォーム、OpenAPI 落盘、Cron に向きます — 走らせたら終了し、HTTP ポートを占有しません。

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

エントリはプロジェクトルートまたは `src/`（`cli.ts` / `cli.js` など）に置き、`new ConsoleApp` と `await app.run()`。`@aomex/console` は**もはや**グローバル `aomex` bin を出しません——サブパス `@aomex/console/bin` を使います。cli ファイルを探し、`AOMEX_RUNTIME=cli` をセットします。

`package.json` にローカルスクリプトを書けば `pnpm aomex …` が使えます。`--config-file` はルートの `node.config.json`；`.env` があれば読み込み。Cron の子はこれらの `execArgv` を先に継承し、続けて [`child`](/ja/plugins/cron#子プロセス起動引数-child) で自分用の Node 引数を足すので、CLI フラグはこの 1 本にまとめてよい：

```json
{
  "scripts": {
    "aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"
  }
}
```

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const commander = new Commander();
commander.create('hello', {
  action: async () => {
    logger.info('hello from console');
  },
});

const app = new ConsoleApp({
  // [!code focus:6]
  logger, // [!code highlight]
  language: 'zh-CN',
  mount: [commanders([commander])], // [!code highlight]
});

const code = await app.run();
await app.exit(code);

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

```bash
pnpm aomex hello
# または：node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs hello
```

業務コードでは上で import した `logger` をそのまま使います（`ctx.logger` と同一参照；`ctx.logger` はサードパーティ middleware と app 内 middleware 向け）。後から `options({ ... })` を足せば `ctx.options` は宣言どおりの形に収まります。`app.run()` は**コマンドを実行して終了コードを返すだけ**（0 は成功）。サービス破棄も `process.exit` もしません — テストで戻り値をアサートしやすいです。ワンショットのエントリは `run` のあと `await app.exit(code)`（次節）。

::: warning
失敗時に黙って return して終了コード 0 のままにしないでください — CI は成功と見なします。throw するか、run が非ゼロコードを受け取るようにしてください。
:::

## run でサブコマンド指定

`app.run()` は 1 本のコマンドを解析・実行し、終了コードを返します。引数なしなら `process.argv` から読みます（ターミナルの `pnpm aomex cache:warm` と同じ）。テストやオーケストレーションスクリプトでは argv を変えずにコマンド名と引数を渡せます：

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

## exit：実行後にサービス破棄

コマンド終了後も Logger・DB・キャッシュ接続がハンドルを握り、イベントループが空にならずプロセスが残ることが多いです。**`await app.exit(code)`** で登録済みの `combineServices` / `registerLifecycle` を破棄し、渡した `0 | 1` を `process.exitCode` に書き、**`exit` イベント**を発火します。フレームワークは **`process.exit` を呼びません**——ハンドルが無くなればそのコードで**自分で終了**；残っているとハングし、ライフサイクルを調べやすくなります。破棄が失敗すると `console.error` してコードを `1` にし、イベントを発火します（ここでは Logger を使わず、破棄後の遅延接続でハンドルが残るのを防ぎます）。

```typescript
const code = await app.run();
await app.exit(code);
```

`code` を省略すると、成功時は既存の `process.exitCode` を**書き換えません**（それでも `emit('exit', 0)`）；失敗時は `1` にします。`SIGINT` / `SIGTERM` / `beforeExit` はこの無引数経路で、既に設定した失敗コードを潰しません。`exit()` は冪等で、二度目は `onDestroy` を再実行せず、終了処理も一度だけです。

テストでは `await app.run(...)` の戻り値だけ見て `exit` は不要です（テストランナーがプロセスを回収）。長寿命のエントリ（例：[Cron](/ja/plugins/cron) スケジューラ）では `run` 直後に `exit` しないでください — サービスが落ちてスケジュールが止まります。

::: warning
`exit` を聞いて `process.exit` で強引に終了するのは**できるだけ避けて**ください——接続やタイマーが閉じ切っていない問題を隠し、ハング診断も使えなくなります。プロセスが残るときは先に `onDestroy` / `registerLifecycle` を直してください。終了コードで強制終了しなければならない少数の場面だけ、下を粗暴な手段として使います：

```typescript
app.on('exit', (code) => {
  // code：正常終了は渡した値（省略時は 0）；破棄失敗は 1
  process.exit(code);
});
```

:::

## language

CLI に **Accept-Language はありません**。`language` は文字列のみ（例：`zh-CN`、`en-US`）。効果は Web の fixed と同じ：`options()` 検証失敗とフレームワーク文言はこの 1 言語。Web 向け `{ mode, header }` オブジェクトは渡さないでください。

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'zh-CN', // [!code highlight]
  mount: [commanders('./src/commanders')],
});
```

言語コードはハイフン形式。`zh_CN` は使わない。Web でリクエストヘッダー交渉する場合は [Web アプリケーションエントリ · language](/ja/web/#language)。製品の词条は [高度：アプリケーションの i18n](/ja/advanced/i18n)。

## Web との対照

|                | Web                                          | Console                                                                         |
| -------------- | -------------------------------------------- | ------------------------------------------------------------------------------- |
| マッチ         | method + path                                | コマンド名                                                                      |
| 入力           | query / body / params                        | `options()`                                                                     |
| 言語           | リクエストで交渉可                           | 固定のみ                                                                        |
| ライフサイクル | listen + シグナル shutdown → `exit` イベント | `run` 後に `app.exit(code)` → `exit` イベント；シグナル / `beforeExit` も同経路 |

業務 service、mixin middleware は両方に載せられます。運用向けの作業は Console に寄せることが多いです。DB・外部 API は Web と同様 services/ に置き、HTTP と CLI で二重保守しないでください。

## 次のステップ

- [コマンドルーティング](/ja/console/commander)
- [入力パラメータ](/ja/console/options)
- [OpenAPI の生成](/ja/openapi/)
- [Cron](/ja/plugins/cron)
