---
outline: deep
---

# rule.anyOf()

ログイン名はメールかもしれないし、`@社員番号` かもしれません。検索語は UUID かもしれないし、slug かもしれません。`rule.anyOf([ルールA, ルールB, ...])` は、入力が**少なくとも一つのルールを満たす**ことを求めます。複数が通っても成功で、結果は検証の過程で残った値です。一つも当たらないと、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。

通過後の型は各分岐の**ユニオン**で、ふつうは単独の `string` より広くなります。分岐の出力型が違うときは、action で先に狭めます。コンビネータには少なくとも二つのルールが必要です。専用チェーンメソッドはありません。任意 / 可空は [共通チェーン](../chain)。「ちょうど一つ」が必要なときは [oneOf](./one-of)。

この断片を `src/schemas/login.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const loginBody = schema({
  account: rule.anyOf([ // [!code focus:4]
    rule.email(),
    rule.string().match(/^@[a-z0-9_-]+$/i),
  ]),
  password: rule.string().length({ min: 8 }),
});
```

二つの分岐は、通過後どちらも string です。

- `{ account: 'ada@example.com', password: 'secret123' }` → 通過
- `{ account: '@ada_01', password: 'secret123' }` → 通過
- `{ account: 'not-an-account', password: 'secret123' }` → 422

二つのルールが重なり、同じ値が両方通っても、anyOf は成功のままです。同じ場面は [oneOf](./one-of) では失敗します。

コンビネータで `optional()` を開き、子ルールが `''` または `null` を受け入れると、その値を残します。詳細は [共通チェーン](../chain)。
