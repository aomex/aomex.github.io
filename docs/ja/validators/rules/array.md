---
outline: deep
---

# rule.array()

タグ一覧、一括 ID、注文明細は、どれも**同質な配列**です。各項目は同じルールを使います。`rule.array(要素ルール)` が通ると配列が得られ、要素の型は要素ルールに従います。オブジェクトの形を書くときは、`rule.array(rule.object({ ... }))` と同等です。

要素ルールを渡さない `rule.array()` は `unknown[]` になり、ふつうはあとで自分で狭めるときに使います。各位置の意味が違い、長さも固定の配列は [tuple](./tuple)。任意 / 既定値は [共通チェーン](../chain)。要素が不正、長さが違う、一意を求めているのに重複がある、といったときは、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。

この断片を `src/schemas/batch.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const batchBody = schema({
  ids: rule.array(rule.int()).length({ min: 1, max: 100 }), // [!code highlight]
  tags: rule.array(rule.string()).length({ min: 1, max: 20 }),
});
```

- `{ ids: [1, 2], tags: ['a'] }` → `ids` は `number[]`、`tags` は `string[]`
- `{ ids: [] }`、100 件を超える、またはどれかの id が整数でない → 422

query で「一つの値と複数の値の形が違う」ときは、下の `forceToArray` を見てください。

## length(n | { min?, max? })

配列の長さを制限します。`length(2)` はちょうど 2 項、`length({ min: 1, max: 20 })` は最少 / 最多を制限します。少なくとも一つのタグ、一度に最大 100 件、といったときに使います。意味が同じ二値（二つの数値座標）も `length(2)` にできます。意味が違うときは [tuple](./tuple)。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).length({ min: 1, max: 20 });
rule.array(rule.number()).length(2);
```

長さが範囲外 → 422。

## unique()

**項目全体**で重複を除きます。比較方法は `Set` / `Map` のキーと同じです。`NaN` と `NaN` は同じ、`+0` と `-0` は同じとみなします。オブジェクトは参照で判断します。中身が同じでも別オブジェクトなら、重複とはみなしません。文字列タグ、数値 id が重複してはいけないときに使います。OpenAPI には `uniqueItems: true` が付きます。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique();
```

`['a', 'a']` → 422。`['a', 'b']` は通ります。

## unique(key)

要素がオブジェクトのとき、オブジェクト上の**固定キー**で重複を除きます。`'a.b'` のようなパスは使えません。この書き方は OpenAPI の `uniqueItems` には**書き込みません**。注文明細を `sku` で、メンバーを `userId` で重複排除するときに使います。

```typescript
import { rule } from '@aomex/common';

rule.array({ sku: rule.string(), qty: rule.int() }).unique('sku');
```

二行の `sku` が同じ → 422。

## unique(fn)

各項目から指紋を取り出し、指紋で重複を除きます。指紋の比較も `Set` の意味です。こちらも OpenAPI の `uniqueItems` には書き込みません。タグの大文字小文字を無視する、正規化したフィールドで重複排除する、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique((s) => {
  return s.toLowerCase();
});
```

`['Ada', 'ada']` → 422。

## forceToArray('separator', separator?)

**文字列**を区切り文字で配列に分解します。既定の区切りはカンマです（両側の空白はあってもなくてもよい）。query が `?tags=a,b,c` や `?ids=1,2,3` と書かれ、一つの文字列として入ってくるときに使います。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('separator');
rule.array(rule.int()).forceToArray('separator', '|');
```

`'a,b,c'` → `['a', 'b', 'c']`。すでに配列なら、配列として検証します。

## forceToArray('block')

配列でない入力を、**一項だけの**配列として扱います。単一選択の `?tag=news` は文字列 `'news'` として入り、複数選択の `?tag=news&tag=dev` になって初めて配列です。処理しないと、単値と複数値の形が揃わず、422 になりやすいです。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('block');
```

`'news'` → `['news']`。すでに `['news']` なら配列のままです。JSON body がすでに配列なら、ふつう `forceToArray` は不要です。
