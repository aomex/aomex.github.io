---
outline: deep
---

# rule.bigint()

チェーン上の wei、Snowflake ID、`Number.MAX_SAFE_INTEGER` を超えるカウントには、JavaScript の `bigint` を使います。`rule.bigint()` が通ると bigint が得られます。HTTP JSON にネイティブな bigint はないので、クライアントはよく**文字列**の数字を送ります。既定では `string` と、安全範囲内の `number` を bigint に収めようとします。

安全範囲内の普通の整数は [int](./int)。任意 / 既定値は [共通チェーン](../chain)。[リクエストボディ](/ja/web/body) に載せたあと、形式が違う、または範囲外なら、ふつう **422** です。

bigint を JSON 応答に入れる前に `.toString()` します。さもないと `JSON.stringify` が失敗します。

この断片を `src/schemas/ledger.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const ledgerBody = schema({
  amountWei: rule.bigint().min(0n),
});
```

- `{ amountWei: '9007199254740992' }` → `9007199254740992n`
- `{ amountWei: '-1' }` または `'1.5'` → 422

`min` / `max` の引数は bigint リテラルである必要があり、`0n` と書きます。数値の `0` にはしません。

## min(value: bigint, inclusive?: boolean)

最小値を制限します。第二引数の既定は `true` です。`false` は厳密に大きいことを意味します。最低入金額、カーソルが前ページの ID より大きい必要がある、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(100n);
rule.bigint().min(100n, false);
```

`min(100n)` では `100n` が通り、`min(100n, false)` では `100n` → 422。

## max(value: bigint, inclusive?: boolean)

最大値を制限します。第二引数の既定は `true` です。一件あたりの上限、クォータの上限に使います。

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(0n).max(10_000_000_000_000_000_000n);
```

上限を超えると 422 です。

## strict(is?: boolean)

開くと、`string` / `number` を bigint へ変換せず、本物の bigint だけを受けます。内部ですでに bigint を渡しているときに開けます。対外 HTTP はふつう既定のままにします。さもないと body の文字列数字が 422 になります。

```typescript
import { rule } from '@aomex/common';

rule.bigint().strict();
```

本物の `123n` は通り、`'123'` → 422。
