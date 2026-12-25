---
outline: deep
---

# rule.object()

body の `profile`、ネストした設定、既存の [schema](../schema) をより大きな形へ埋め込む——どれも名前付きの JSON オブジェクトです。`rule.object({ フィールド表 })` は宣言したキーで検証します。通過後はオブジェクトが得られます。

既定はホワイトリストです。宣言していないフィールドは捨てられ、リクエストは成功のままです。クライアントが余計に送ったフィールドは、既定では黙って消えます。業務が余分なキーを必ず見る必要があるときは、下の `additional()` を使います。フィールドの形が違うと、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。

キー名が固定でなく、値の型が揃っているときは [record](./record) を優先します。任意 / 既定値は [共通チェーン](../chain)。

ネストは裸のオブジェクト `{ bio: rule.string().optional() }` としても書け、効果は `rule.object(...)` でもう一層包むのと同じです。既存 schema を渡すこともできます。`rule.object(userSchema)`。

この断片を `src/schemas/user.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const userBody = schema({
  id: rule.int(),
  profile: rule.object({ // [!code highlight]
    bio: rule.string().optional(),
  }),
});
```

- `{ id: 1, profile: { bio: 'hi' } }` → 通過。`profile` の型は `{ bio?: string }`
- `{ id: 1, profile: { bio: 'hi', extra: true } }` → まだ通るが、`extra` は捨てられる
- `{ id: 1, profile: 'hi' }` → 422（非 strict モードでは、合法な JSON オブジェクト文字列は先に parse される。`parseFromString` を見てください）

フィールド表を渡さない `rule.object()` は「オブジェクトであること」だけを求め、キーはそのまま残し、型はとても広くなります。日常のネストではフィールド表を書いてください。

## additional()

オブジェクトの中で、フィールド表に宣言していないキーを**すべて**残し、値もそのまま残します。Webhook をそのまま透過する、プロキシ場面で余分なキーも DB に残す、といったときに使います。ホワイトリストにできるなら、できるだけホワイトリストのままにします。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional();
```

`{ id: 1, traceId: 'x' }` では二つのキーがどちらも残ります。通過後の型は広くなり、余分なキーは `unknown` です。

## additional({ key?, value? })

ルールに従って余分なキーを残します。キー名だけ制限する、値の型だけ制限する、または両方を満たしたときだけ残す、ができます。`meta_` / `ext_` プレフィックスだけ残す、余分な値は string でなければならない、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional({ key: /^(meta|ext)_/ });
rule.object().additional({ value: rule.string() });
rule.object({ id: rule.int() }).additional({ value: rule.number() });
```

- `additional({ key: /^(meta|ext)_/ })`：`meta_source` は残り、`foo` は捨てられる
- 余分なキーの値が `value` ルールを通らないと、そのキーは結果に出ない（そのために検証全体が失敗することはない）
- 固定フィールドがなく、どの値も同じルールなら、[rule.record()](./record) のほうが直接的

## parseFromString(is?: boolean)

`JSON.parse` で文字列をオブジェクトへ変換しようとします。非 strict モードでは、この一段は**既定で開いています**。フォームや query が JSON を一つの文字列に詰める（たとえば `filter={"status":"on"}`）ときに使います。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).parseFromString();
```

`'{"id":1}'` → `{ id: 1 }`。JSON が壊れている、または parse 結果がオブジェクトでない → 422。`parseFromString(false)` を渡すと閉じられます。

## strict(is?: boolean)

開くと、文字列からオブジェクトを自動で parse **しません**。ただし `parseFromString(true)` をもう一度呼べば別です。JSON body がすでにオブジェクトで、普通の文字列を JSON と誤認したくないときに使います。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

本物の `{ id: 1 }` は通り、文字列 `'{"id":1}'` → 422。
