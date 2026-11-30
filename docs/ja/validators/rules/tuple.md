---
outline: deep
---

# rule.tuple()

**位置ごとに意味が違う配列**を検証する：開始・終了の組、`[ラベル, 下限]`、コマンド名 + 可変引数——各スロットに別ルールを付けられ、長さは既定で固定。

同質の一覧（id 群、タグ群）は [array](./array)。共通チェーンは [共通チェーン](../chain)；以下は**本ルール専用**のみ。

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([ // [!code focus:3]
    rule.date(),
    rule.date(),
  ]),
});
// window は [Date, Date]；要素が足りない／多いと失敗
```

- 配列は**添字ごと**に対応ルールを適用。要素は `rule.xxx()`、裸のフィールド表 `{ id: rule.int() }`、既存の [schema](../schema) のいずれでもよい。
- `rest()` なしなら長さは宣言スロットと完全一致（空の `rule.tuple([])` は `[]` のみ）。
- 全体を省略可能にするのは `.optional()` / `.default([...])`——**タプル全体**に効き、特定スロットの欠落にはならない。
- OpenAPI は `prefixItems`；`rest` なしでは `items: false` と `minItems` / `maxItems`。

### rest(validator)

**いつ使うか：** 先頭数個は固定、その後に同じルールの尾項がゼロ個以上（CLI argv、可変 flags）。

```typescript
import { rule, schema } from '@aomex/common';

export const commandSchema = schema({
  argv: rule
    .tuple([rule.string()])
    .rest(rule.string()), // [!code highlight]
});
// 推論 [string, ...string[]]：コマンド名必須、以降は任意個の文字列
```

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
// ['a', 1] / ['a', 1, true, false] は通る；接頭不足や尾項型違いで失敗

rule.tuple([rule.string()]).rest({ id: rule.int() });
// 尾項はオブジェクト形状でもよい
```

`rest()` を再度呼ぶと、前回の尾項ルールを**置き換える**（重ねない）。空接頭も可：`rule.tuple([]).rest(rule.int())` は「任意個の int」。

あるスロット自体を省略可能にするなら、**そのスロットのルール**に optional を付ける。例：`rule.tuple([rule.string().optional(), rule.int()])`——疎配列で 0 番欠落でも通りうる。

共通チェーンは [共通チェーン](../chain)；[array](./array)、[object](./object)、[schema](../schema)。
