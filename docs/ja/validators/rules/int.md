---
outline: deep
---

# rule.int()

ページ番号、1 ページの件数、自動増分 ID、在庫の個数は、どれも整数です。`rule.int()` が通ると number が得られ、実行時も整数です。query はほぼいつも文字列で入ってくるので、既定では `'2'` を `2` に変換しようとします。小数、`Infinity`、非数値は失敗します。

金額は [decimal](./decimal)。`Number.MAX_SAFE_INTEGER` を超える大きな整数は [bigint](./bigint)。小数を含みうる評価は [number](./number)。任意 / 既定値は [共通チェーン](../chain)。[クエリ文字列](/ja/web/query) に載せたあと、不正な値はふつう **422** です。

ページング query は `src/schemas/list-query.schema.ts` に書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
});
```

- `GET /users?page=2` → `page` は `2`、型は number
- `page` を省略 → `page` は `1`
- `?page=1.5` または `?page=abc` → 422

## min(n, inclusive?: boolean)

最小値を制限します。第二引数の既定は `true`（下限を含む）です。`false` と書くと n **より大きい**必要があります。ページ番号は 1 から、注文数量は少なくとも 1、といったときに使います。「0 より大きく、0 自体は不可」なら `min(0, false)` と書きます。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
rule.int().min(0, false);
```

- `min(1)`：`1` は通り、`0` → 422
- `min(0, false)`：`1` は通り、`0` → 422

## max(n, inclusive?: boolean)

最大値を制限します。第二引数の既定は `true`（上限を含む）です。`false` は n **より小さい**ことを意味します。`pageSize` の上限、一度の一括件数の上限に使います。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).max(100).default(20);
```

`100` は通り、`101` → 422。

## strict(is?: boolean)

開くと、文字列を数値へ**変換しなくなり**、本物の number だけを受けます。JSON body のフィールドがすでに数値のときに開けます。query / フォームはほぼ全部文字列なので、通常は開きません。

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

- body の `18` → 通過
- `'18'` または `18.5` → 422

ページング query で `strict()` を開くと、`'1'` が入らず、ページ全体が 422 になります。
