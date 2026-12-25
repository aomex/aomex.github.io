---
outline: deep
---

# コマンドルーティング

Console に **動詞フレーズ**のコマンド（例 `cache:warm`）を定義します。HTTP の method + path ではありません。複数コマンドが同じ Commander と prefix を共有できます——Web の Router + `routers()` と対称です。

```typescript
// src/commanders/cache.cmd.ts
import { logger } from '@/services/logger.service';

import { Commander, commanders, ConsoleApp, options } from '@aomex/console';
import { rule } from '@aomex/common';

export const commander = new Commander({
  prefix: 'cache:', // [!code highlight]
});

commander.create('warm', {
  docs: { summary: '预热缓存' },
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
  action: async (ctx) => {
    logger.info('cache cleared');
  },
});

// ConsoleApp.mount
commanders('./src/commanders');
// 或 commanders([commander])
```

```bash
aomex cache:warm --key users
aomex cache:clear
```

`options({ ... })` を掛けると `ctx.options` の形はフィールド表と一致します（Web の query/body と同じ `rule`）。`create` の `action` の戻り値はプロセス終了の意味に関わります。非同期エラーはフレームワークの規則どおり失敗終了コードへ上がります。

`create` の形の要点：

```typescript
commander.create(commandName | string[], {
  disabled?: boolean;
  mount?: ConsoleMiddleware[];
  docs?: { summary?: string; description?: string };
  action: (ctx) => any;
});
```

名前はコンストラクタの `prefix` と結合されます。`disabled: true` のときは登録されません（環境で機能を切ってロールバックしやすくするため）。

## prefix

`prefix` はコマンド名の接頭辞です。`new Commander({ prefix: 'cache:' })` のあと `create('warm')` の外面は `aomex cache:warm` です。ドメインごと（`cache:`、`user:`）に分けるとファイルをまたぐ重名が減り、`--help` で関連コマンドが一目で分かります。

どのコマンドにもマッチしないとき、アプリは通常 **非ゼロ終了コード**で終わりヘルプを出します——CI では stdout だけでなく終了コードを断言してください。`ConsoleApp.mount` に `commanders(...)` を忘れると、ファイルに書いても CLI には出ません。

## commanders の登録

| 整理の仕方 | 説明 |
| --- | --- |
| `commanders('./dir')` | ディレクトリが登録表になり import が減る |
| `commanders([a, b])` | テストや一部だけマウント |
| ドメインごとに 1 ファイル | `cache.cmd.ts`、`user.cmd.ts` |
| Cron と共用 | 定時実行と手動実行を同ファイル・同 `action` に；Cron の `args` も同じ `options()` を通す。 [Cron](/ja/console/cron) 参照 |
| OpenAPI 落盤 | `openapi()` と `commanders()` を Console の `mount` に並べる。 [OpenAPI の生成](/ja/openapi/) 参照 |

## docs と disabled

`docs.summary` は `--help` 一覧のタイトルです。長い説明は `docs.description`（改行可）。 [オプション](/ja/console/options) のフィールド説明と補い合います。旧スクリプト名と新ドキュメント名を併存させるときは `create` の第一引数を配列にします（`flush` / `clear`）。

```typescript
commander.create('report:monthly', {
  docs: {
    summary: '生成上月报表',
    description: `
从数仓拉取上月汇总并写入 exports/。

不加 options 时处理全部租户；加 --tenant 只跑一家。
`,
  },
  action: async (ctx) => {
    await buildMonthlyReport();
  },
});
```

機能フラグ：

```typescript
commander.create('sync', {
  disabled: process.env['FEATURE_SYNC'] !== '1', // [!code highlight]
  action: async (ctx) => {
    await runSync();
  },
});
```

## 次のステップ

- 引数の検証：[入力オプション](/ja/console/options)
- スケジュール：[Cron](/ja/console/cron)
- 入口と終了コード：[Console アプリ](/ja/console/)