---
outline: deep
---

# 入力パラメータ

ターミナルでは `--out ./a.csv`、`-d 2024-01-01` のようなスイッチを書きます。`options()` はそれらを **`ctx.options`** にまとめます。ルールは Web の query / body と同じ [バリデータ](/ja/validators/) です。検証を通ると、`ctx.options.limit` はすでに number なので、自分で `Number(...)` する必要はありません。検証に失敗すると、このコマンドは `action` に入らず、プロセスはゼロ以外の終了コードで終わります。

コマンドラインは、ほとんど平坦な文字列しか渡せません。複雑な構造は複数の平坦なフィールドに分けるのが先です。一つの文字列に詰めて自分で `JSON.parse` すると、型も失敗メッセージも失われます。

先に [Console アプリケーション入口](/ja/console/) の `pnpm aomex …` が動くこと、そして [コマンドルーティング](/ja/console/commander) のとおり `src/commanders/` でコマンドを `create` できることを確認してください。`optional()`、`default()`、`min()` の共通の書き方は [共通チェーン](/ja/validators/chain) です。このページは、それらをコマンドラインでどう使うかだけを扱います。終わると、書き出しが成功したときターミナルに開始ログが出ます。わざと渡さなかったり間違えて渡したりしたときは、検証失敗の文言と終了コード `1` が対応します。

## export に options() を載せる

`src/commanders/` の下に `export.cmd.ts` を新規作成します（ディレクトリがまだ無ければ先に作ります）。下のブロックを丸ごと貼ってください。`src/cli.ts` の `mount` に `commanders('./src/commanders')` があることも確認します。

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  docs: { summary: 'CSV を書き出す' },
  mount: [
    options( // [!code focus:13]
      {
        out: rule.string().docs({ description: '出力パス' }),
        date: rule.date('yyyy-MM-dd').optional(),
        limit: rule.int().min(1).default(100),
        verbose: rule.boolean().default(false),
      },
      {
        out: ['o'],
        date: ['d'],
        verbose: ['v'],
      },
    ),
  ],
  action: async (ctx) => {
    const { out, date, limit, verbose } = ctx.options;
    if (verbose) {
      logger.info(`export start out=${out} date=${date} limit=${limit}`);
    }
    logger.info(`would write ${limit} rows to ${out}`);
  },
});
```

`options()` は二つの引数を覚えてください。

1. **フィールド表**：キー名が、コマンドライン上の長いオプション名です。`out` は `--out`、`limit` は `--limit` に対応します。
2. **別名表（任意）**：`out: ['o']` は、`-o` と `--out` が同じフィールドに書く、という意味です。別名は検証の前に展開されるので、短いオプションと長いオプションが二つのフィールドにはなりません。

載せたあと、`ctx.options` の形はフィールド表と同じです。

- `out` は必須の string です。コマンドラインに `--out` が無いと検証に失敗します。
- `limit` には `default(100)` があるので、渡さなくても number の `100` です。型のうえでもこの項目は欠けません。
- `verbose` の既定は `false` です。コマンドラインで `--verbose` または `-v` と書くと `true` です。
- `date` は任意です。`2024-01-01` を渡し、形式が正しければ、検証後は `Date` です。渡さなければ `undefined` です。

`rule.int().min(1)` は、limit が 1 以上の整数でなければならない、という意味です。ページ番号や件数のように 1 から始まる引数は、`action` に入ってから判定するより、ルールに `min(1)` を書くほうが確かです。

フィールドの説明は `docs({ description: '…' })` で書き、`pnpm aomex export --help` に出ます。ルールチェーンそのものは [共通チェーン](/ja/validators/chain)、日付形式は [rule.date()](/ja/validators/rules/date) を見てください。

`action` の中で自分で `process.argv` を分解しないでください。型が無く、検証失敗もまとめてゼロ以外の終了にはなりません。

## まず動かしてから、わざと間違えて渡す

**プロジェクトルート**で実行します。

```bash
pnpm aomex export --out ./a.csv -d 2024-01-01 --limit 50 -v
pnpm aomex export --help
```

一本目は `-v` を付けています。成功すると、ターミナルにはだいたい次のような info ログが出ます（具体的な並びは Logger の出力先次第）。そのあとプロセスはプロンプトに戻り、終了コードは `0` です。

```text
export start out=./a.csv date=... limit=50
would write 50 rows to ./a.csv
```

`--limit` を渡さないとき、`ctx.options.limit` は `100` です。`-v` を渡さないとき、`verbose` は `false` なので、上の一行目の開始ログは出ません。

`pnpm aomex export --help` は `out` / `date` / `limit` / `verbose`、書いた別名 `-o`、`-d`、`-v`、それに `limit` の既定値 `100` を並べます。

わざと必須の `--out` を外します。

```bash
pnpm aomex export --limit 50
echo $?
```

このとき **`action` は実行されない**ので、`would write …` は見えません。`language: 'ja-JP'` のとき、ターミナルには error 級のログが出て、文言は次のようなものです。

```text
outは必須です
```

`echo $?` は `1` を出します。CI では終了コードを見てください。ある一行が出たかどうかだけを見ないでください。実際の文言は `language` に従います。

続けて型の誤りを試します。limit を `0` にします（ルールは少なくとも 1 を要求します）。

```bash
pnpm aomex export --out ./a.csv --limit 0
```

ターミナルには「limit が許容値の範囲を超えています」のようなエラーが出て、終了コードはやはり `1` です。`--limit` を `50` にするか、省略して既定の 100 を使えば、また動きます。

これらの文言がどの言語になるかは言語コード次第です。[Console アプリケーション入口 · language](/ja/console/#language) を見てください。

## 真偽値のスイッチの渡し方

`rule.boolean()` は、コマンドラインではだいたい次のように使います。

- `--verbose` または `-v` を書く：`true` になる
- 書かない：`default(false)` を付けていれば `false` になる
- 明示的に切りたいときは `--no-verbose` と書ける（`false` になる）

`verbose` を、ファイルにすでにあるフィールド表へ足せば足ります。下は、スイッチを確認するための最短のコマンドです。

```typescript
commander.create('export', {
  mount: [
    options({
      verbose: rule.boolean().default(false), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    logger.info(`verbose=${ctx.options.verbose}`);
  },
});
```

このブロックは四行を超えているので、highlight は既定値の行に付けています。`default(false)` も `optional()` も書かないと、`--verbose` を渡さないときに必須項目として失敗します。

## 移行スクリプト：方向、歩数、試し実行だけ

データベース移行やバッチ処理では、よく三つのスイッチが要ります。どちらへ移すか、何歩進めるか、書き込まずに試し実行するかどうかです。`rule.enum()` と `rule.boolean()` で `options()` に宣言し、手打ちと CI が同じ `--dry-run` を渡します。検証失敗はすぐにゼロ以外で終わるので、`action` で文字列を自分で解析するより確かです。

`src/commanders/migrate.cmd.ts` を新規作成します。

```typescript
// src/commanders/migrate.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('migrate', {
  docs: { summary: 'データベース移行を実行する' },
  mount: [
    options({ // [!code focus:5]
      direction: rule.enum(['up', 'down'] as const).default('up'),
      steps: rule.int().min(1).optional(),
      dryRun: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => {
    const { direction, steps, dryRun } = ctx.options;
    if (dryRun) {
      logger.info(`dry-run direction=${direction} steps=${steps ?? ''}`);
      return;
    }
    logger.info(`migrate direction=${direction} steps=${steps ?? 'all'}`);
  },
});
```

```bash
pnpm aomex migrate --dry-run
pnpm aomex migrate --direction down --steps 1
```

`--dry-run` のときは試し実行のログだけが出て、その後ろの本当の移行には進みません。`--direction` は `up` か `down` だけです。`sideways` と書くと検証に失敗し、終了コードは `1` です。

本当にデータベースを変える処理は [サービス層](/ja/core/service) に置いてください。上の `logger.info('migrate …')` は、先に引数が入ったことを確認するための仮置きです。

## 定期タスクと同じパラメータを使う

[Cron](/ja/console/cron) が時刻になって実行するとき、`args` を手打ちと同じコマンドラインに組み立て、**同じ** `options()` をもう一度通します。フィールド名と型は `pnpm aomex export --out …` と一致している必要があります。そうでないと、定期実行は起動できても、検証の段階で失敗します。

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { cron } from '@aomex/cron';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  mount: [
    cron({
      time: '0 2 * * *',
      args: ['--out', '/data/nightly.csv', '--limit', '1000'], // [!code highlight]
    }),
    options({
      out: rule.string(),
      limit: rule.int().min(1).default(100),
    }),
  ],
  action: async (ctx) => {
    logger.info(`export out=${ctx.options.out} limit=${ctx.options.limit}`);
  },
});
```

`cron()` が効くには、Console にスケジューラを載せる必要があります。[定期タスク Cron](/ja/console/cron) を見てください。`args` の名前は `out`、`limit` でなければなりません。`--output` と書くと、`options()` の `out` と合いません。本番のディレクトリ `/data` はあらかじめ存在し、プロセスに書き込み権限がある必要があります。

定期タスクの `args` と、手打ちのスクリプトは同じオプション名を使います。複雑な構造は平坦なフィールドに分けます。手元では `--help` でフィールドを照合します。失敗したら終了コードと検証文言を見てください。

コマンドをファイルに分け、プレフィックスを付ける方法は [コマンドルーティング](/ja/console/commander)。ルールチェーンは [共通チェーン](/ja/validators/chain) と [バリデータ](/ja/validators/) です。
