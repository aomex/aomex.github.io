---
outline: deep
---

# rule.tuple()

開始と終了の時刻の対、`[タグ, 下限]`、コマンド名のあとに可変引数——配列の**各位置の意味が違ってよい**形です。`rule.tuple([ルール, ルール, ...])` は位置ごとに検証します。`rest()` を書いていないとき、長さは宣言した位数と完全に一致する必要があります。通過後の型はタプルです。たとえば `[Date, Date]`。

同質な一覧（id の列、タグの列）は [array](./array)。長さが違う、またはどれかの位置の型が違うと、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。

任意 / 既定値は [共通チェーン](../chain) を見てください。それらは**タプル全体**に効き、途中の一位置を欠けさせません。ある位置自体が任意なら、その位置のルールに `optional()` を書きます。

要素は `rule.xxx()`、裸のフィールド表 `{ id: rule.int() }`、または既存の [schema](../schema) です。空の `rule.tuple([])` は `[]` だけを受けます。

開始と終了の時刻は `src/schemas/window.schema.ts` に書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([ // [!code focus:4]
    rule.date(),
    rule.date(),
  ]),
});
```

- `{ name: 'sale', window: ['2026-12-25T00:00:00.000Z', '2026-12-26T00:00:00.000Z'] }` → `window` は `[Date, Date]`
- 一位置足りない、一位置多い、またはどれかが日付でない → 422

ある位置を省略できるとき：

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string().optional(), rule.int()]);
```

疎な配列で 0 番目が欠けていると、その位置は optional として扱います。1 番目は引き続き整数である必要があります。

## rest(validator)

固定の接頭辞のあと、**ゼロ個以上**の末尾項を許し、末尾項はどれも同じルールを使います。もう一度 `rest()` を呼ぶと、前回の末尾ルールを**置き換え**ます。CLI の argv（先にコマンド名、そのあと任意個の引数）、先頭数位置が固定で、そのあと同型の flags が続く、といったときに使います。コマンドのルールは `src/schemas/command.schema.ts` に置けます。

```typescript
import { rule, schema } from '@aomex/common';

export const commandBody = schema({
  argv: rule.tuple([rule.string()]).rest(rule.string()),
});
```

このとき `argv` の型は `[string, ...string[]]` です。少なくともコマンド名が必要で、そのあと任意個の文字列が続けられます。

- `['deploy']` または `['deploy', '--force', 'prod']` → 通過
- `[]`（コマンド名がない）または末尾項が文字列でない → 422

ほかの書き方：

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
rule.tuple([rule.string()]).rest({ id: rule.int() });
rule.tuple([]).rest(rule.int());
```

- 一行目：`['a', 1]` も `['a', 1, true, false]` も通る
- 二行目：末尾項はオブジェクトの形にもできる
- 三行目：空の接頭辞。任意個の int、と同等
