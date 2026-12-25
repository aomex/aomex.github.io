---
outline: deep
---

# rule.oneOf()

支払い方法はカード**または**残高のどちらかで、二つのルールが同時に成り立ってはいけません。`rule.oneOf([ルールA, ルールB, ...])` は、入力が**ちょうど一つのルールに当たる**ことを求めます。一つも当たらないと失敗し、二つ以上が通っても失敗です。判別ユニオン、排他的な形に向きます。

通過後の型は、各分岐の出力の**ユニオン**です。失敗すると、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。コンビネータには少なくとも二つのルールが必要です。子ルール自身の `min`、`match` は引き続き効きます。専用チェーンメソッドはありません。公開チェーンはふつう optional / nullable / refine / transform / docs で、[共通チェーン](../chain) を見てください。型ヒントに `default()` がないときは、エディタを基準にしてください。

「少なくとも一つ当たり、複数当たっても通る」なら [anyOf](./any-of)。「すべて通る必要がある」なら [allOf](./all-of)。判別フィールドは [literal](./literal) で固定し、二つのルールが重ならないようにします。

この断片を `src/schemas/pay-method.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const payMethodBody = schema({
  method: rule.oneOf([ // [!code focus:10]
    rule.object({
      type: rule.literal('card'),
      last4: rule.string().length(4),
    }),
    rule.object({
      type: rule.literal('balance'),
      amount: rule.decimal().min('0.01'),
    }),
  ]),
});
```

通過後は、二つのオブジェクト形のユニオンです。`method.type` で狭めてから `last4` または `amount` を読みます。

- `{ method: { type: 'card', last4: '4242' } }` → 通過
- `{ method: { type: 'cash' } }` → どのルールにも当たらない → 422
- 二つのルールがゆるすぎて、同じ値が両方通る → これも 422

コンビネータで `optional()` を開くと、`''` と（コンビネータ自身が `nullable` でないときの）`null` は先に子ルールへ渡ります。子ルールが受け入れれば元の値を残し、すべての子ルールがその値を未入力とみなしたときだけ `undefined` に収まります。詳細は [共通チェーン](../chain)。
