---
outline: deep
---

# rule.decimal()

金額、為替、税率は精度に敏感です。普通の number では `0.1 + 0.2` のような浮動小数誤差に当たります。`rule.decimal()` は [decimal.js](https://mikemcl.github.io/decimal.js/) で `Decimal` インスタンスに収めます。既定では `string` / `number` を `Decimal` に変換します。加減算は引き続き `Decimal` の上で計算します。

普通の評価点や比率は [number](./number) で足ります。任意は [共通チェーン](../chain)。このルールの `default` は文字列 / 数値を `Decimal` に包みます。意味は引き続きそのページを見てください。[リクエストボディ](/ja/web/body) に載せたあと、不正な数字や範囲外はふつう **422** です。

OpenAPI / フロントは金額を string と見なしがちです。応答の前に `.toString()` してから出します。メソッド付きの `Decimal` オブジェクトをそのまま JSON に入れると、内部フィールドの塊になります。

この断片を `src/schemas/pay.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const payBody = schema({
  amount: rule.decimal().min('0.01').max('50000'),
});
```

- `{ amount: '19.99' }` → `Decimal` インスタンス
- `{ amount: '0' }` または `'abc'` → 422

## min(value, inclusive?: boolean)

最小値を制限します。`value` は string、number、または `Decimal` です。第二引数の既定は `true` です。最低支払額、残高を負にできないときに使います。

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01');
rule.decimal().min(0, false);
```

`min('0.01')` では `'0.01'` が通り、`'0'` → 422。

## max(value, inclusive?: boolean)

最大値を制限します。引数の形は `min` と同じです。一件あたりの上限、割引が 1 を超えないときに使います。

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01').max('50000');
```

`'50000'` は通り、`'50000.01'` → 422。

## strict(is?: boolean)

開くと、string / number を `Decimal` へ変換せず、すでに `Decimal` の値だけを受けます。内部関数同士ですでに `Decimal` を渡しているときに開けます。対外 HTTP はふつう既定のままにします。

```typescript
import { rule } from '@aomex/common';

rule.decimal().strict();
```

strict では `'1.5'` → 422。
