---
outline: deep
---

# 手動検証

`validate` はまだ信用できないデータをルールと照合し、通ったら狭めた値を返します。Web ルートの `body()` / `query()` の内部でも同じ検査が走ります。このページでは、スクリプト、単体テスト、自作ミドルウェアから自分で呼ぶ方法を扱います。

ルールは単一フィールド、フィールド表、または [schema](./schema) です。プロジェクトには `@aomex/common` が入っている必要があります。まだ一度も検証を通していないなら、先に [バリデータ](./) を見てください。

## 失敗したら止める

`src/scripts/validate-user.ts` を新規作成します。すでに `src/schemas/user.schema.ts` があるとします（なければ先に [schema](./schema) で作るか、ルールをフィールド表として直接書きます）。

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, userSchema); // [!code highlight]
console.log(user);
```

schema ファイルがまだなければ、第二引数にルールを直接書いても構いません。

```typescript
import { rule, validate } from '@aomex/common';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, {
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
});

console.log(user);
```

**プロジェクトルート**で実行します。

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

通ると、端末に検証後のオブジェクトが出ます。`user` の型は `Validator.Infer<typeof userSchema>`（またはフィールド表に対応する推論型）で、広い入力型ではありません。

`validate` は Promise を返します。`await` を忘れると、Promise を結果として使ってしまいます。

既定の動きは失敗時に例外を投げることです（`throwOnError: true`）。投げられたエラーは `ValidateDeniedError` で受け止め、理由を全部読めます。

```typescript
import { validate, ValidateDeniedError } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try { // [!code focus:10]
  await validate({ name: '', email: 'not-email' }, userSchema);
} catch (error) {
  if (error instanceof ValidateDeniedError) {
    console.error(error.message);
    console.error(error.getValidateErrors());
  } else {
    throw error;
  }
}
```

同じコマンドを再度実行します。端末に失敗文言が見え、`getValidateErrors()` は文字列配列を返します。

ルートの `mount: [body(userSchema)]` も「通らなければ中断」です。違うのは、エラーが HTTP **422** にまとまる点です。

`validate` が見るのは形だけです。在庫、権限、重複登録は service / action に残します。

## エラーを一度に全部取る

管理画面のフォームでは、赤い文言を一度に全部出したいことがよくあります。そのときは `{ throwOnError: false }` を渡します。戻り値は `{ data, errors }` です。

- 成功：`errors === null`、`data` は検証後の値
- 失敗：`data === null`、`errors` は `string[]`

失敗かどうかは `errors === null` を見て判断します。`data === null` は使わないでください。フィールドで `nullable()` を開いていると、合法な結果がもともと `null` になりえます。

スクリプトを次のように変えます。

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' }; // [!code --]
const input = { name: '', email: 'not-email' }; // [!code ++]

const user = await validate(input, userSchema); // [!code --]
console.log(user); // [!code --]
const result = await validate(input, userSchema, { throwOnError: false }); // [!code ++]

if (result.errors === null) { // [!code ++]
  console.log('通過', result.data); // [!code ++]
} else { // [!code ++]
  console.log('未通過', result.errors); // [!code ++]
} // [!code ++]
```

再度実行します。

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

名前が空、メール形式が違うとき、`errors` には理由が二件以上入ります（件数はルール次第です）。入力を合法な値に戻すと、「通過」の分岐へ入るはずです。

## 投げるときに文言を自分で組む

既定で投げるとき、エラーメッセージは最初の理由です。投げる前に全部の理由を一文にまとめたいときは `errorFormatter` を渡します。これは `throwOnError` が `true`（既定）のときだけ効きます。

```typescript
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try {
  await validate({ name: '', email: 'not-email' }, userSchema, {
    errorFormatter: (errors) => { // [!code highlight]
      return errors.join('；');
    },
  });
} catch (error) {
  console.error(error);
}
```

このとき `error.message` は、複数の理由をセミコロンでつないだ一文になります。フォームが配列を欲しがるなら、前節の `throwOnError: false` を使います。

`throwOnError: false` のときに `errorFormatter` を書いても、エラー収集の経路はこの整形関数を通りません。配列の中身を変えたいときは、返ってきた `errors` を自分で処理します。

## 三つの書き方の選び方

| 書き方 | いつ使うか |
| --- | --- |
| `await validate(input, schema)` | スクリプト、単体テスト、ミドルウェア：失敗したら止める |
| `validate(input, schema, { throwOnError: false })` | フォームでエラーを一度に全部出す |
| `validate(..., { errorFormatter })` | 例外は投げるが、メッセージに全部の理由を載せたい |

HTTP 入口では `body` / `query` / `params` を使います。設定ファイルの読み込み、定期タスク前の検査、単体テストのデータ作成では `validate` を使います。ルールは `src/schemas/` に置き、同じ schema をルートにも `validate` にも渡すと、ルールの保守は一箇所で済みます。

Web API のあちこちで `validate` を手書きし、自分で `throw(422)` すると、型と OpenAPI がずれやすくなります。ミドルウェアを載せられるなら載せます。例外のあとの JSON 封筒は [エラー形式](/ja/web/errors) を見てください。フィールドの任意、既定値は [共通チェーン](./chain) にあります。
