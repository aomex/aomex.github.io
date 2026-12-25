---
outline: deep
---

# rule.uuid()

パスのリソース id、`parentId`、イベントの `correlationId` に、ハイフン付き UUID 文字列を使うプロジェクトは多いです。`rule.uuid()` は、その文字列が UUID の形かを見ます。大文字小文字はふつうどちらも通ります。通過後の型は `string` です。

バージョンを渡さないときは、よくある v1〜v8 を受けます。バージョンを指定すると、ほかのバージョンは失敗します。形式が違うと、[パスパラメータ](/ja/web/params) に載せたあとふつう **422** です。先に「UUID に見える」ことを確認し、該当ユーザーがいないときは 404 にします。

schema は [schema](../schema)。任意 / 既定値は [共通チェーン](../chain)。自動増分の数値 id は [int](./int)。ULID は [ulid](./ulid)。

ユーザー詳細の params は `src/schemas/user-params.schema.ts` に書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const userParams = schema({
  id: rule.uuid('v4'),
});
```

- `/users/550e8400-e29b-41d4-a716-446655440000`（v4）→ 通過
- `/users/123`、または v4 に限定したのに v1 が来る → 422

## ファクトリ引数：バージョン

バージョンはファクトリでだけ選びます。`.v4()` のようなチェーンメソッドはありません。

| 書き方 | いつ使うか |
| --- | --- |
| `rule.uuid()` | バージョンは気にせず、UUID であればよい |
| `rule.uuid('v4')` | 発行する id がすべて v4 |
| `rule.uuid(['v4', 'v7'])` | いくつかのバージョンを許す |

```typescript
import { rule } from '@aomex/common';

rule.uuid();
rule.uuid('v4');
rule.uuid(['v4', 'v7']);
```

## match(pattern: RegExp)

UUID がすでに合法なあと、正規表現をもう一層かけます。多くのプロジェクトは業務プレフィックスを別フィールドに置くので、この一段はほとんど使いません。

```typescript
import { rule } from '@aomex/common';

rule.uuid('v4').match(/^550e8400-/);
```

UUID は通るが正規表現に合わない → 422。
