---
outline: deep
---

# rule.boolean()

公開するか、特集にするか、JSON の `isAdmin` は、どれもスイッチです。`rule.boolean()` は入力を `true` または `false` に収めます。

既定で真とみなす値：`1`、`'1'`、`true`、`'true'`。既定で偽とみなす値：`0`、`'0'`、`false`、`'false'`。それ以外の値は [クエリ文字列](/ja/web/query) に載せたあと、ふつう **422** です。このルールに `strict()` はなく、ゆるさは真値 / 偽値のリストだけで決まります。任意 / 既定値は [共通チェーン](../chain)。

三段階の状態（未選択 / はい / いいえ）を boolean に無理に入れないでください。「未選択」は [optional](../chain) で表すか、[enum](./enum) に変えます。

一覧の絞り込みは `src/schemas/list-query.schema.ts` に書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  published: rule.boolean().default(false),
});
```

- `GET /posts?published=1` → 通過し、`true` になる
- `published` を省略 → `false`
- `?published=yes`（既定リストにない）→ 422

## setTruthyValues(values)

既定の真値リストを**上書き**します（追加ではありません）。以降、リストにある値だけが `true` になります。旧システムや HTML フォームが `yes` / `on` / `Y` を送るときに変えます。

```typescript
import { rule } from '@aomex/common';

rule.boolean().setTruthyValues(['yes', 'on', 'Y', 1, true]);
```

上書きしたあと、既定の `'true'` は真と認識されなくなることがあります。偽側も認識し続けたいなら、同時に `setFalsyValues` を変えます。

## setFalsyValues(values)

既定の偽値リストを**上書き**します。真値リストと対で使い、相手が `no` / `off` でオフを表すときに合わせます。

```typescript
import { rule } from '@aomex/common';

rule
  .boolean()
  .setTruthyValues(['yes', 'on', 1, true])
  .setFalsyValues(['no', 'off', 0, false]); // [!code highlight]
```

- `'on'` → `true`
- `'off'` → `false`
- `'maybe'` → 422

真値だけ変えて偽値を忘れると、「オンにはできるがオフにできない」が起きます。
