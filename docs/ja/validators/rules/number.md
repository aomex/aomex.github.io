---
outline: deep
---

# rule.number()

評価点、比率、経緯度、完了率は小数を持ちえます。`rule.number()` が受け取るのは**有限の数値**です。`Infinity`、`NaN`、非数値は失敗します。query の `'3.5'` は既定で `3.5` に変換されます。通過後の型は number です。

金額や為替を普通の浮動小数で無理に扱わず、[decimal](./decimal) を使ってください。整数だけなら [int](./int) です。任意 / 既定値は [共通チェーン](../chain)。[リクエストボディ](/ja/web/body) に載せたあと、不正な値はふつう **422** です。

評価フィールドは `src/schemas/rating.schema.ts` に書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const ratingBody = schema({
  score: rule.number().min(0).max(5).precision(1),
});
```

- `{ score: 4.56 }` → 先に小数 1 桁へ整え、それから範囲を比べる。よくある結果は `4.6`
- `{ score: 6 }` または `{ score: 'abc' }` → 422

## min(n, inclusive?: boolean)

最小値を制限します。第二引数の既定は `true`（下限を含む）です。`false` は n より大きいことを意味します。重みや進捗を負にできない、係数は 0 より大きい、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.number().min(0);
rule.number().min(0, false);
```

`min(0)` では `0` が通り、`min(0, false)` では `0` → 422。

## max(n, inclusive?: boolean)

最大値を制限します。第二引数の既定は `true` です。五段階評価の上限、比率が 1 を超えない、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.number().min(0).max(5);
```

`5` は通り、`5.1` → 422。

## precision(decimals: number)

指定した小数桁で扱います。`.toFixed()` で余分な小数を落とし、**そのあと** min / max にかけます。通過後の型は number のままですが、実行時の値はすでに四捨五入されていることがあります。スライダーが長い小数列を返す、API が「最大二桁」と決めている、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.number().precision(2);
rule.number().min(0).max(100).precision(1);
```

`4.56` は `precision(1)` でよく `4.6` になります。銀行家丸めなど別の規則が必要なら、[transform](../chain) か業務層で扱います。帳簿の精度を `number().precision(2)` に頼らず、[decimal](./decimal) を使います。

## strict(is?: boolean)

開くと、文字列を数値へ変換しなくなります。JSON body がすでに number だと保証できるときに開けます。query は既定のゆるさを保ちます。

```typescript
import { rule } from '@aomex/common';

rule.number().strict();
```

`1.5` は通り、`'1.5'` → 422。
