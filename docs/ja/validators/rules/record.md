---
outline: deep
---

# rule.record()

機能フラグの表、多言語の文言、タグから重みへの写像：キー名は事前に分からないが、各値は同じ型です。TypeScript ではこれを `Record<string, V>` と呼びます。`rule.record(値ルール)` がこの形です。`rule.object().additional({ value: 値ルール })` と同等です。通過後はオブジェクトが得られ、キーは string、値は値ルールが通ったあとの型です。

ある値がルールに合わないと、そのキーは**結果に出ません**（オブジェクト検証では、余分なキーは「通ったものを残す」です）。「一つの値でも合わなければすぐ 422」にしたいなら、形を [array](./array) のオブジェクト一覧に変えるか、action でもう一度検査します。値全体がオブジェクトでない（たとえば配列が来る）ときは、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。

キー名が固定のオブジェクトは [object](./object)。専用チェーンメソッドはありません。任意 / 既定値は [共通チェーン](../chain)。値側の `min`、`optional` などは**値ルール**に書きます。

この断片を `src/schemas/flags.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const flagsBody = schema({
  features: rule.record(rule.boolean()),
});
```

- `{ features: { darkMode: true, beta: false } }` → 通過
- `{ features: ['darkMode'] }`（オブジェクトではなく配列）→ 422
- `{ darkMode: 'yes' }` で `'yes'` が真偽の既定リストにない → そのキーは結果に残らない

値はオブジェクトの形にもできます。`rule.record({ id: rule.int() })`。このとき各キーは `{ id: number }` に対応します。非 strict モードでは、整数ルールが `'1'` を `1` に収めます。

```typescript
import { rule, schema } from '@aomex/common';

export const i18nBody = schema({
  messages: rule.record(rule.string().trim()),
});
```

- `{ messages: { hello: '  Hi  ' } }` → `{ hello: 'Hi' }`
- `{ messages: 'hello' }` → 422
