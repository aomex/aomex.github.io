---
outline: deep
---

# rule.allOf()

パスワードは十分長く、かつ数字を含む必要がある。API Key はプレフィックスにも合い、長さにも合う必要がある。すでに書いたルール断片は、`rule.allOf([ルールA, ルールB, ...])` で重ねられます。同じ入力は、配列の**すべてのルールを同時に**満たす必要があります。一つでも失敗すると、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。

通過後の型は各ルール出力の**交差**です。よくあるのは、どれも string を出し、結果も string のまま、です。コンビネータには少なくとも二つのルールが必要です。専用チェーンメソッドはありません。任意 / 可空は [共通チェーン](../chain)。

一つのフィールドに `.length().match()` と続けて書くほうが読みやすいことが多いです。`allOf` は、すでに存在するルール断片を**ファイルをまたいで再利用**するときに向きます。「ちょうど一つ」は [oneOf](./one-of)。「少なくとも一つ」は [anyOf](./any-of)。

この断片を `src/schemas/register.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

const passwordBase = rule.string().length({ min: 8, max: 72 });
const passwordDigit = rule.string().match(/\d/);

export const registerBody = schema({
  password: rule.allOf([passwordBase, passwordDigit]), // [!code highlight]
});
```

- `{ password: 'passw0rd' }` → 通過
- `{ password: 'short' }` → 長さが足りない → 422
- `{ password: 'password' }` → 長さは足りるが、数字がない → 422

ルールは配列の左から右へ実行されます。前のルールが値を書き換えると、次のルールは書き換え後の結果を見ます。パスワードハッシュは引き続き action / サービス層に置き、検証ルールには書きません。

コンビネータで `optional()` を開き、子ルールが `''` または `null` を受け入れると、その値を残します。詳細は [共通チェーン](../chain)。
