---
outline: deep
---

# rule.email()

登録アカウント、通知の宛先、招待メールは、メール形式の文字列であるべきです。`rule.email()` は形式だけを見ます。そのメールが本当に存在する、受信できる、までは確認しません。通過後の型は `string` です。OpenAPI ではふつう `format: email` とマークされます。

schema は [schema](../schema)。任意 / 既定値は [共通チェーン](../chain)。[リクエストボディ](/ja/web/body) に載せたあと、形式が違うとルートはふつう **422** を返します。

「メールでなければならない」ならこのファクトリを使います。`rule.string().match(...)` でメール正規表現を自前に組まないでください。

この断片を `src/schemas/register.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const registerBody = schema({
  email: rule.email(), // [!code highlight]
  password: rule.string().length({ min: 8 }),
});
```

- `{ email: 'ada@example.com' }` → 通過
- `{ email: 'ada@' }` または `'not-email'` → 422

届くか、認証コードが要るかは action / サービス層に置きます。ログイン名がメールでも社員番号でもよいときは、[anyOf](./any-of) で組み合わせます。

## match(pattern: RegExp)

メール形式がすでに通ったあと、正規表現をもう一層かけます。企業登録で社内ドメインだけ、クローズドベータで指定サフィックスだけ、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.email().match(/@acme\.com$/i);
```

- `'ada@acme.com'` → 通過。型は string のまま
- `'ada@gmail.com'` → メール形式は通るが match が失敗 → 422

このルールが公開する専用メソッドは `match()` だけです。空白の除去や長さ制限は、共通チェーンか業務層で書きます。
