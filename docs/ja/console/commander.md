---
outline: deep
---

# コマンドルーティング

Console は**コマンド名**で、これから走らせる仕事を照合します。たとえば `hello`、`cache:warm`。あるファイルで `Commander` にこれらのコマンドを登録し、[Console アプリケーション入口](/ja/console/) の `mount` で `commanders(...)` を載せると、ターミナルから実行できるようになります。

Web はファイルごとに一つの Router を置き、`routers('./src/routers')` で載せます。Console も同じ習慣です。領域ごとにファイルを分け、入口は載せるだけにします。

先に [Console アプリケーション入口](/ja/console/) の `pnpm aomex hello` が動くこと、そして `package.json` の `aomex` スクリプトが `@aomex/console/bin` を指していることを確認してください。`--key` のような引数は [入力パラメータ](/ja/console/options) です。このページでは、コマンドの登録と載せ方まで進めます。終わると、プロジェクトルートで `pnpm aomex cache:warm` が走り、`pnpm aomex -h` の一覧にもこのコマンドが出ます。

## コマンドを一つ作り、ディレクトリを載せる

`src/commanders/` の下に `cache.cmd.ts` を新規作成します（スキャフォールドのファイル名は `xxx.cmd.ts`）。下のブロックを丸ごと貼ってください。

- **Commander**：関連するコマンドをまとめる入れ物です。プレフィックスを付けられます。たとえば `cache:`。
- **prefix（プレフィックス）**：コマンド名の前に付きます。`prefix: 'cache:'` と `create('warm')` を合わせると、外からは `cache:warm` です。

```typescript
// src/commanders/cache.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'cache:',
});

commander.create('warm', { // [!code focus:11]
  docs: { summary: 'キャッシュをウォームする' },
  mount: [
    options({
      key: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    logger.info(`warming ${ctx.options.key ?? 'all'}`);
  },
});

commander.create(['flush', 'clear'], {
  docs: { summary: 'キャッシュを空にする' },
  action: async () => {
    logger.info('cache cleared');
  },
});
```

この Commander インスタンスは必ず **`export` してください**。`commanders('./src/commanders')` はディレクトリを走査し、ファイルが export した Commander を集めます。export 名はスキャフォールドに合わせて `commander` で足ります。`export` を忘れると、ファイルはあるのにコマンドが載りません。

`create` の第一引数はコマンド名です。文字列の配列にすると、複数の名前が同じコマンドを指します。上の `flush` と `clear` は同じ `action` を実行するので、古いスクリプト名と新しい名前を並べられます。

`create` の第二引数のうち、この段階で覚えておくのは次です。

- `docs.summary`：`pnpm aomex -h` の一覧タイトルに出ます。
- `mount`：このコマンドだけのミドルウェアです。上では `options({ … })` を載せたので、`action` から `ctx.options.key` を読めます。
- `action`：実際に仕事をする関数です。DB 照会や外部 API は引き続き [サービス層](/ja/core/service) に置き、ここは組み立てだけにします。

`action` で例外が出たとき（`await` の失敗も含む）、このコマンドは失敗で終わり、プロセスの終了コードは `1` です。失敗時にそのまま `return` して外から成功に見えると、CI は走り切ったとみなします。

コマンドファイルは書けましたが、入口に載せる必要があります。`src/cli.ts` を開き、ディレクトリ走査に変えてください。入口に手書きしていた `hello` は外して構いません。スキャフォールドの `hello` がすでに `src/commanders/hello.cmd.ts` にあるなら、ディレクトリを走査しても引き続き動きます。

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console'; // [!code --]
import { commanders, ConsoleApp } from '@aomex/console'; // [!code ++]
import { logger } from '@/services/logger.service';

const commander = new Commander(); // [!code --]
commander.create('hello', { // [!code --]
  action: async () => { // [!code --]
    logger.info('hello from console'); // [!code --]
  }, // [!code --]
}); // [!code --]

const app = new ConsoleApp({
  logger,
  language: 'ja-JP',
  mount: [commanders([commander])], // [!code --]
  mount: [commanders('./src/commanders')], // [!code ++]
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

`commanders('./src/commanders')` の意味は、このディレクトリで export された Commander をすべて見つけ、アプリに載せることです。あとからこのディレクトリに `user.cmd.ts` を足しても、`cli.ts` は変えません。

インスタンスの配列を渡すこともできます。テストや、一部のコマンドだけ載せたいときに使います。

```typescript
import { commander as cacheCommander } from '@/commanders/cache.cmd';

mount: [commanders([cacheCommander])],
```

ディレクトリに走査したくないファイルがあるときは、オブジェクトで書けます。`pattern` は走査するパス、`ignore` は除外です。

```typescript
mount: [
  commanders({
    pattern: ['./src/commanders/*.cmd.ts'],
    ignore: ['./src/commanders/*.spec.ts'],
  }),
],
```

`ConsoleApp` の `mount` に `commanders(...)` を書き忘れると、`cache.cmd.ts` が正しくても、ターミナルでは `cache:warm` が見つかりません。

## 動かして、ターミナルを見る

**プロジェクトルート**で実行します。

```bash
pnpm aomex cache:warm --key users
pnpm aomex cache:clear
pnpm aomex -h
```

成功したとき：

- 一本目は `warming users` のようなログが出ます。`--key` を渡さないと、フィールドは任意なので `warming all` が出ます。
- 二本目は `cache cleared` が出ます。`cache:flush` も同じです。
- `pnpm aomex -h` の一覧に `cache:warm`、`cache:flush`、`cache:clear` が出て、タイトルはそれぞれ書いた `summary` です。

あるコマンドのオプション説明を見るには：

```bash
pnpm aomex cache:warm --help
```

設定を間違えたとき：

- プレフィックスを付けずに、たとえば `pnpm aomex warm` と打つ：ターミナルはコマンドが無いと出し、終了コードは `1`。名前が近いと、「『aomex cache:warm』のことですか？」のような案内が出ることもあります。文言は `language` に従います。
- プレフィックスのコロンを忘れる：`prefix: 'cache'` と書いて `create('warm')` すると、外からは `cachewarm` になり、ドキュメントやスクリプトの `cache:warm` と合いません。

## プレフィックスで一組のコマンドをまとめる

`prefix` は Commander を作るときの任意の文字列で、既定は空です。領域で分けると（`cache:`、`user:`、`report:`）、ファイル間の名前衝突が減り、ヘルプ一覧でも同じ組のコマンドを一目で拾いやすくなります。

```typescript
// src/commanders/user.cmd.ts
import { Commander } from '@aomex/console';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'user:', // [!code highlight]
});

commander.create('sync', {
  docs: { summary: 'ユーザー資料を同期する' },
  action: async () => {
    logger.info('user sync done');
  },
});
```

そのあと：

```bash
pnpm aomex user:sync
```

一つのファイルに一つの Commander、一つのプレフィックス、がいちばん手間の少ない分け方です。同じプレフィックスの下で、最終的なコマンド名を重複して `create` しないでください。

## 一組のコマンドに同じミドルウェアを載せる

`new Commander({ mount: […] })` の `mount` は、この Commander 配下のすべてのコマンドに効きます。「この組のコマンドは先に同じことをする」ときに向きます。たとえば開始ログを一行出す、などです。

```typescript
// src/commanders/cache.cmd.ts
import { Commander } from '@aomex/console';
import { middleware } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'cache:',
  mount: [
    middleware.console(async (ctx, next) => { // [!code focus:4]
      logger.info(`start ${ctx.input.command}`);
      await next();
    }),
  ],
});

commander.create('warm', {
  action: async () => {
    logger.info('warming');
  },
});
```

`middleware.console` は、これが Console に載せるミドルウェアだという意味です。`await next()` は後ろへ進み、最後に `action` に入ります。ここでの `ctx.input.command` は、プレフィックスが付いたいまのコマンド名です。

一つのコマンドだけの `mount`（たとえばそのコマンドだけが必要な `options()`）は、`create` の第二引数に書きます。ミドルウェアの考え方は [ミドルウェア](/ja/core/middleware) を見てください。

## ヘルプ文言 docs

`--help` 一覧のタイトルは `docs.summary` から来ます。より長い説明は `docs.description` に書き、改行もできます。`pnpm aomex コマンド名 --help` を実行すると、その説明が出ます。フィールド単位の説明は [options() のルール](/ja/console/options) に書き、両方で補い合います。

下のブロックを対応する Commander ファイルに貼り、`--help` に説明が出るか確認してください。ファイル先頭で、すでに `import { logger } from '@/services/logger.service'` している必要があります。実際にレポートを作る処理は [サービス層](/ja/core/service) に置きます。

```typescript
commander.create('report:monthly', {
  docs: { // [!code focus:8]
    summary: '先月のレポートを作る',
    description: `
データウェアハウスから先月の集計を取り、exports/ に書き出します。

追加引数が無いときは、すべてのテナントを処理します。
`,
  },
  action: async () => {
    logger.info('monthly report');
  },
});
```

あるコマンドをヘルプ一覧に出したくないときは、`docs.showInHelp` を `false` にします。コマンド自体は実行できますが、`pnpm aomex -h` には出ません。内部の切り分け用コマンドに向きます。このとき `pnpm aomex debug:dump --help` と打つと、そのコマンドの使い方が見つからない、と出ます。下の断片も、ファイル先頭で `logger` を import 済みである必要があります。

```typescript
commander.create('debug:dump', {
  docs: {
    summary: 'デバッグ情報を書き出す',
    showInHelp: false, // [!code highlight]
  },
  action: async () => {
    logger.info('debug dump');
  },
});
```

`showInHelp` の既定は `true` です。普通の業務コマンドでは書かなくて構いません。

## 環境でコマンドを切る

`disabled: true` のとき、このコマンドは登録されません。ヘルプ一覧に無く、ターミナルで実行してもコマンドが無いと出ます。既定は `false` です。環境変数で機能スイッチにし、問題が出たら先に切ってからリリースする、という使い方に向きます。

```typescript
commander.create('sync', {
  disabled: process.env['FEATURE_SYNC'] !== '1', // [!code highlight]
  docs: { summary: '外部データを同期する' },
  action: async () => {
    logger.info('sync done');
  },
});
```

手元でこのコマンドを走らせるときは、先にいまのターミナルで環境変数を設定してから実行します。たとえば `FEATURE_SYNC=1 pnpm aomex sync`（具体的な書き方は shell 次第）。変数が `1` になっていないと、コマンドが無いと出ます。

## 定期実行と OpenAPI で入口を共用する

定期実行と手打ちは同じコマンドを使います。`create` の `mount` にさらに `cron({ … })` を載せます。[定期タスク Cron](/ja/console/cron) を見てください。定期実行が渡す引数も、同じ `options()` を通ります。

OpenAPI をファイルへ書き出すには、`ConsoleApp` の `mount` に `openapi({ … })` と `commanders('./src/commanders')` を一緒に載せます。[OpenAPI を生成](/ja/openapi/) を見てください。

引数の宣言方法は [入力パラメータ](/ja/console/options)。入口と終了コードは [Console アプリケーション入口](/ja/console/) です。
