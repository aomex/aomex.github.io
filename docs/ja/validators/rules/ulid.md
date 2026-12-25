---
outline: deep
---

# rule.ulid()

注文番号、同期カーソル `after` に、UUID ではなく [ULID](https://github.com/ulid/spec) を使うシステムがあります。固定 26 文字で、だいたい時刻順です。`rule.ulid()` は文字列の形を見ます。先頭は `0`〜`7`、残りは Crockford のアルファベットで、大文字である必要があります。通過後の型は `string` です。

このルールにバージョン引数も専用チェーンメソッドもありません。任意 / 既定値は [共通チェーン](../chain)。UUID は [uuid](./uuid)。

注文詳細のパスパラメータは [パスパラメータ](/ja/web/params) を見てください。ルールを `src/schemas/order-params.schema.ts` に書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const orderParams = schema({
  orderId: rule.ulid(),
});
```

- `/orders/01ARZ3NDEKTSV4RRFFQ69G5FAV` → 通過。ルートに載せたあとの型は string
- 長さが違う、小文字を含む、または `I` / `L` / `O` / `U` を含む → ふつう **422**

クライアントが小文字の ULID を送ると、このルールは失敗します。互換が必要なら、業務入口で大文字に揃えるか、よりゆるい [string](./string) に切り替えます（対外 id としては非推奨）。形が違うときは 422。注文が存在しないときは 404 です。
