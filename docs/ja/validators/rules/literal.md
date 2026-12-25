---
outline: deep
---

# rule.literal()

Webhook の `event`、判別ユニオンの `type`、ヘルスチェックの `action: 'ping'` では、フィールドが**ちょうどその値**である必要があります。`rule.literal(...)` が通ると、型はこのリテラル自身（たとえば `'ping'`）に狭まります。

このルールは**型変換しません**。`'1'` と `1` は別の値です。等しくないと、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。

渡せるのは string、number、boolean、または `null` です。`NaN`、`Infinity` はリテラルにできません。専用チェーンメソッドはありません。任意 / 既定値は [共通チェーン](../chain)。選べる値が複数あるなら [enum](./enum) を使います。

この断片を `src/schemas/ping.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const pingBody = schema({
  action: rule.literal('ping'),
});
```

- `{ action: 'ping' }` → 通過。型は `'ping'`
- `{ action: 'pong' }` または `{ action: 1 }` → 422

ほかの書き方：

```typescript
import { rule } from '@aomex/common';

rule.literal('ok');
rule.literal(1);
rule.literal(true);
rule.literal(null);
```

- `rule.literal(1)` では、JSON の数値 `1` は通り、文字列 `'1'` は失敗する
- `rule.literal(null)` では、フィールド値は `null` でなければならない
- `rule.literal('')` では、空文字が合法な値になる

query はほぼ全部文字列です。数値リテラルは JSON body に置くほうが向きます。query でどうしても数値を使うなら、[enum](./enum) の既定変換を使うか、先に [int](./int) を使います。

`type` ごとにオブジェクトの形が違うときは [oneOf](./one-of) を見てください。
