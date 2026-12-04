---
outline: deep
---

# rule.int()

**整数**を検証します：ページ番号、数量、オートインクリメント ID、在庫数（安全な整数の範囲内）。

共通チェーンは [共通チェーン](../chain) を参照。以降は**このルール専用**のメソッドだけを書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
});
// ?page=2 → page 为 2；省略 page → 1
```

- 通過後の型は number で、実行時は整数（`Number.isInteger`）です。
- query ではしばしば文字列 `'2'` が入ります；デフォルトで strict でない限り 2 に変換されます。
- `default(n)` のあとは、クライアントがフィールドを送らなくても型上は number です。

`Number.MAX_SAFE_INTEGER` を超える値は [bigint](./bigint)；注文金額やレートに小数を載せないでください。int や裸の [number](./number) ではなく [decimal](./decimal) を使います。

### min(n, inclusive?: boolean)

**いつ使うか：** ページは 1 から、`inclusive: false` なら **n より大きい**必要があります。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
rule.int().min(0, false); // 必须 > 0，0 本身不通过
```

### max(n, inclusive?: boolean)

**いつ使うか：** pageSize の上限、バッチ ID の上限。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).max(100).default(20);
```

[`number.min` / `number.max`](./number) と意味は同じで、このルールはさらに整数を要求します。

### strict(is?: boolean)

**いつ使うか：** 純粋な JSON body がすでに number のとき；**query では通常オフ**にし、`'1'` が通るようにします。

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
// '18' → 失败；18 → 通过；18.5 → 失败
```

::: warning
ページング query で `strict()` を付けるのはよくある自爆ポイントです——文字列のページ番号が入ってきません。
:::

共通チェーンは [共通チェーン](../chain)；[number](./number)（小数）、[bigint](./bigint)（超大整数）、[decimal](./decimal)（金額）。