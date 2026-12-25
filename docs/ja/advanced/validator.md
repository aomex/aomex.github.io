---
outline: deep
---

# カスタムバリデータ

組み込みの `rule.email()`、`rule.uuid()` は、よくある形をカバーします。社員番号、チェックディジット付きの番号、内部列挙コードのような形式は、プロジェクトの body、query、schema、OpenAPI に繰り返し現れます。毎回 `rule.string().match(/^E\d{6}$/)` と書いても動きますが、エラー文言がばらばらになりやすく、ドキュメントには普通の文字列しか残らず、ルールを変えるときにあちこち探すことになります。

このページでは、初めて `rule.employeeId()` を作ります。検証、型、ドキュメントを同じ場所に置きます。一度きりのフィールドは、引き続き [バリデータ一覧](/ja/validators/builtins) と [共通チェーン](/ja/validators/chain) で足ります。先に `body()` を載せられるようにしておきます。[バリデータ](/ja/validators/) と [リクエストボディ](/ja/web/body) を見てください。

作り終えると、ルートには次のように書けます。

```typescript
mount: [body({ employeeId: rule.employeeId() })];
```

合法な社員番号は action に入り、不正な番号は **422** です。フィールドの型は `string` です。

カスタムバリデータは、実行時の検査、TypeScript のチェーン型、`rule.employeeId()` という短い名前を、同時につなぐ必要があります。どれかが欠けると、あとで schema やルートに載せるときに止まります。下はこの順で進めます。

## 実行できる検査を書く

`src/validators/employee-id.validator.ts` を新規作成します。まずは実行時だけです。値が合格なら受け取り、不合格なら理由を返します。

```typescript
// src/validators/employee-id.validator.ts
import { Validator, ValidateResult } from '@aomex/common';

export class EmployeeIdValidator<T = string> extends Validator<T> { // [!code focus:12]
  protected validateValue(
    value: unknown,
    _key: string,
    label: string,
  ): ValidateResult.Any<string> {
    if (typeof value !== 'string' || !/^E\d{6}$/.test(value)) {
      return ValidateResult.deny(`${label}は E + 数字 6 桁の社員番号である必要があります`);
    }
    return ValidateResult.accept(value);
  }
}
```

`validateValue` は、あなたが実装する検査関数です。

- `value` はクライアントが送ってきた生の値
- `label` はフィールド名で、エラー文に埋め込むのに向く
- `ValidateResult.accept(value)` は通過を意味し、以降はこの戻り値を使う（ここで正規化してもよい。たとえば大文字の `E` に揃える）
- `ValidateResult.deny('...')` は失敗を意味し、文字列はエラー一覧に入る。Web ルートに載せると、ふつう **422** になる

[手動検証](/ja/validators/validate) で先に単体で確かめます。HTTP を起動する必要はありません。`src/scripts/check-employee-id.ts` を新規作成します。

```typescript
import { validate } from '@aomex/common';
import { EmployeeIdValidator } from '@/validators/employee-id.validator';

const ok = await validate('E123456', new EmployeeIdValidator()); // [!code highlight]
console.log(ok);

try {
  await validate('bad', new EmployeeIdValidator());
} catch (error) {
  console.error(error);
}
```

プロジェクトルートで実行します。

```bash
node --import tsx/esm src/scripts/check-employee-id.ts
```

最初の行は `E123456` を出すはずです。続いて `'bad'` は例外になり、文言にはあなたが書いた「E + 数字 6 桁の社員番号」が含まれます。

`accept` のときに検査と食い違う値を返すと（たとえば文字列を検査して数値を返す）、後ろの型と業務がずれます。失敗時に `deny` へ空文字を渡すと、クライアントが見る理由は読みにくくなります。

## チェーンメソッドを型に出す

基底クラスの `optional` / `default` / `transform` などは、あなたのサブクラスでは、対外的に使える形でもう一度宣言する必要があります。これらの `declare public` を書かないと、チェーンしたあとの型が基底クラスへ落ちやすく、エディタの補完も欠けます。実装はすでに基底クラスにあるので、組み込みの `rule.string()` と同じように宣言を写すだけで足ります。

`src/validators/employee-id.validator.ts` を開き、次のように変えます。

```typescript
// src/validators/employee-id.validator.ts
import { Validator, ValidateResult } from '@aomex/common'; // [!code --]
import { // [!code ++]
  Validator, // [!code ++]
  ValidateResult, // [!code ++]
  type TransformedValidator, // [!code ++]
} from '@aomex/common'; // [!code ++]

export declare namespace EmployeeIdValidator { // [!code ++]
  export interface Options<T> extends Validator.Options<T> {} // [!code ++]
} // [!code ++]

export class EmployeeIdValidator<T = string> extends Validator<T> {
  declare protected config: EmployeeIdValidator.Options<T>; // [!code ++]

  declare public docs: ( // [!code ++]
    docs: Validator.PartialOpenAPISchema, // [!code ++]
    mode?: Validator.DocumentMergeMode, // [!code ++]
  ) => this; // [!code ++]
  declare public optional: () => EmployeeIdValidator<T | Validator.TOptional>; // [!code ++]
  declare public required: () => EmployeeIdValidator< // [!code ++]
    Exclude<T, Validator.TOptional> // [!code ++]
  >; // [!code ++]
  declare public nullable: () => EmployeeIdValidator<T | null>; // [!code ++]
  declare public default: ( // [!code ++]
    value: Validator.ParameterOrFn<T>, // [!code ++]
  ) => EmployeeIdValidator<T | Validator.TDefault>; // [!code ++]
  declare public refine: ( // [!code ++]
    check: Validator.RefineCheck<T>, // [!code ++]
    message?: Validator.RefineMessage<T>, // [!code ++]
  ) => EmployeeIdValidator<T>; // [!code ++]
  declare public transform: <T1>( // [!code ++]
    fn: Validator.TransformFn<T, T1>, // [!code ++]
  ) => TransformedValidator<T1>; // [!code ++]

  declare protected copy: () => EmployeeIdValidator<T>; // [!code ++]

  protected validateValue(
    value: unknown,
    _key: string,
    label: string,
  ): ValidateResult.Any<string> {
    if (typeof value !== 'string' || !/^E\d{6}$/.test(value)) {
      return ValidateResult.deny(`${label}は E + 数字 6 桁の社員番号である必要があります`);
    }
    return ValidateResult.accept(value);
  }
}
```

これらの宣言は、業務で書くチェーンに対応します。

| 宣言 | あとで書けるもの |
| --- | --- |
| `docs` | `rule.employeeId().docs({ description: '社員番号' })` |
| `optional` / `required` | フィールドを省略できる、または再び必須に戻す |
| `nullable` | `null` を許す |
| `default` | 未送信のとき既定の社員番号を使う |
| `refine` | 独自の検査をもう一条足す |
| `transform` | 通過後に別の形へ書き換える |

`declare protected copy` は、あとの専用チェーン（たとえば `allowLowerE()`）がクローンするとき、戻り値の型が `EmployeeIdValidator` のままになるようにします。いま専用チェーンはなくても、先に書いておきます。

この時点で、スクリプトに `new EmployeeIdValidator().optional()` と書けるはずで、エディタは「optional がない」とは言いません。クラスに `declare public optional` などの宣言が漏れると、`.optional()` のあとの型がずれ、補完も消えます。

## rule.employeeId() として登録する

業務コードでは、毎回 `new EmployeeIdValidator()` するより `rule.employeeId()` と書きたいはずです。二か所とも行う必要があります。

1. `declare module '@aomex/common'` で `Rule` インターフェイスを拡張し、エディタが `rule.employeeId()` を認識する
2. `Rule.register('employeeId', EmployeeIdValidator)` で、実行時にこのファクトリが存在する

下の断片を、同じファイルの末尾に継ぎます。

```typescript
import { Rule } from '@aomex/common';

declare module '@aomex/common' {
  export interface Rule {
    employeeId(): EmployeeIdValidator;
  }
}

Rule.register('employeeId', EmployeeIdValidator); // [!code highlight]
```

`Rule.register` が載せるのは引数なしのファクトリです。「別のモード」が必要なら、チェーンメソッドか既定設定を使い、`rule.employeeId('v2')` は期待しないでください。組み込みの `rule.uuid('v4')` は `Rule` 上に書かれており、`register` で出したものではありません。

クラスだけ書いて `register` しないとき：モジュールを手動で拡張していれば型は合っているように見えても、実行時に `rule.employeeId is not a function` が出ます。`register` だけして `declare module` しないとき：動きますが補完がなく、フィールドがゆるい型になりやすいです。

登録は、どの `rule.employeeId()` よりも先に実行する必要があります。よくあるのは、schema ファイルの先頭に `import '@/validators/employee-id.validator'` を書くか、`src/web.ts` / `src/cli.ts` の入口で一度だけ import する方法です。使う前に `Rule.register` が走っていない、または schema がバリデータファイルを import していないときも、同じ `is not a function` になります。

## OpenAPI の形を補う

API ドキュメントを生成するとき、フレームワークはバリデータにフィールド説明を求めます。`toDocument()` を上書きすると、ドキュメントに `pattern` と例が出ます。書かないと、ドキュメントはほぼ普通の `string` のままです。

`OpenAPI` は `@aomex/common` から導入します。プロジェクトのエクスポートパスとジャンプ先が食い違うときは、エディタのジャンプを基準にしてください。

クラスに足します。

```typescript
import type { OpenAPI } from '@aomex/common';

protected override toDocument(): OpenAPI.SchemaObject { // [!code focus:7]
  return {
    type: 'string',
    pattern: '^E\\d{6}$',
    example: 'E123456',
  };
}
```

フィールドにさらに `.docs({ description: '従業員の社員番号' })` と書くと、説明はここの形と合わさります。`toDocument()` が影響するのはドキュメントだけで、実行時に誰が通るかは変わりません。

`pattern` を実行時の正規表現と食い違わせると、ドキュメントが許す値が API で 422 になり、結合確認がずれます。`toDocument()` を上書きしていない、またはドキュメント生成時にそのルールを使うルートがスキャンされていないと、ドキュメントは普通の string のままです。

## schema とルートに載せる

`src/schemas/staff.schema.ts` を新規作成します。

```typescript
// src/schemas/staff.schema.ts
import '@/validators/employee-id.validator';
import { schema, rule } from '@aomex/common';

export const staffSchema = schema({
  employeeId: rule.employeeId(), // [!code highlight]
  name: rule.string().trim().length({ min: 1 }),
});
```

続けてルートに載せます。`src/routers/staff.router.ts` を開くか新規作成します。

```typescript
// src/routers/staff.router.ts
import { body, Router } from '@aomex/web';
import { staffSchema } from '@/schemas/staff.schema';

export const router = new Router();

router.post('/staff', { // [!code focus:6]
  mount: [body(staffSchema)],
  action: async (ctx) => {
    ctx.send(201, { id: ctx.body.employeeId });
  },
});
```

サービスを起動したあと（たとえば `pnpm start`）：

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"E123456","name":"Ada"}'
```

成功時のステータスは **201** で、本文はおおよそ `{ "id": "E123456" }` です。

続けて不正な社員番号を試します。

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"abc","name":"Ada"}'
```

**422** になるはずで、文言は `deny` に書いた文です。プロジェクトが OpenAPI を生成しているなら、そのフィールドには `pattern` と例が付くはずです。合法な社員番号でも 422 になるときは、正規表現と実際の社員番号が一致しているか、リクエストボディのフィールド名が `employeeId` かを先に確認します。

## 専用チェーンをもう一条足す

小文字の `e` も許したいときは、自分のチェーンを足せます。書き方は組み込みの `trim` / `min` と同じです。先に `copy()` で新しいインスタンスを作り、設定を変え、返す。

まず `Options` にフィールドを足し、メソッドを実装し、`validateValue` がそのスイッチを読むようにします。

```typescript
export declare namespace EmployeeIdValidator {
  export interface Options<T> extends Validator.Options<T> {
    allowLowerE?: boolean;
  }
}

allowLowerE(is: boolean = true): this { // [!code focus:5]
  const validator = this.copy();
  validator.config.allowLowerE = is;
  return validator;
}

protected validateValue(value: unknown, _key: string, label: string) {
  const pattern = this.config.allowLowerE ? /^[Ee]\d{6}$/ : /^E\d{6}$/;
  if (typeof value !== 'string' || !pattern.test(value)) {
    return ValidateResult.deny(`${label}は E + 数字 6 桁の社員番号である必要があります`);
  }
  return ValidateResult.accept(value);
}
```

使い方：`rule.employeeId().allowLowerE()`。呼ばないときは、引き続き大文字の `E` だけを受けます。

専用メソッドの中で `copy()` せずに `this.config` を直接変えると、同じルールが二か所から参照されたときに互いに書き換わります。チェーンメソッドでは、常に先にクローンしてから変えます。

## エラー文言を製品の言語パックへ通す

`deny` の中では、プロジェクト自身の文言パックを導入できます。

```typescript
import { i18n } from '@/i18n';

return ValidateResult.deny(i18n.t('errors.badEmployeeId'));
```

フレームワークの `language` が扱うのは、組み込みの検証文言です。製品の文は別系統です。[アプリの i18n](/ja/advanced/i18n) を見てください。

## ファイルの並べ方

一つのファイルにまとめるときは、順序の目安は `namespace Options` → クラス（チェーン宣言、`validateValue`、`toDocument`、専用チェーン）→ `declare module` → `Rule.register` です。

同じ書き方は次も対照できます。

- [rule.file()](/ja/validators/rules/file)（`@aomex/web`、`maxSize` など付き）
- [Mongoose](/ja/orm/mongoose) の `rule.mongoObjectId()`
