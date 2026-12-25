---
outline: deep
---

# バリデータ一覧

`rule.xxx()` は「あるフィールドがどうあるべきか」のファクトリです。`rule.email()` と書けばこのフィールドはメール、`rule.int()` と書けば整数である、という意味です。このページでは、手元の作業からどれを使うかを探し、決まったら専ページを開いて、そのファクトリ自身のメソッド（文字列の `trim`、整数の `min` など）を見ます。

ほぼすべてのファクトリに [共通チェーン](./chain) を続けて掛けられます。たとえば `optional()`、`default()`、`refine()`、`transform()`。専用メソッドと共通チェーンを一緒に使えるかは、エディタの補完を基準にしてください。単体の `rule` をどこから導入し、初めてどう検証するかは [バリデータ](./) を見てください。

```typescript
import { rule, schema } from '@aomex/common';

export const task = schema({
  email: rule.email(),
  page: rule.int().min(1).default(1),
  avatar: rule.file(),
});
```

上の三フィールドは日常の大半をカバーします。メールによる識別、ページングの整数、アップロードファイル。残りは後ろの作業表で当てはめます。

- `rule.file()` は `@aomex/web` のプロジェクトでのみ登録されます。純粋な Console 入口には、ふつうこのファクトリはありません。アップロード API は [ファイルアップロード](/ja/web/attach) を見てください。
- 組み合わせ系（`oneOf`、`array`、`tuple`…）が通ると、型はネストオブジェクト、タプル、またはユニオン型になります。各専ページを見てください。
- 既存のファクトリがないときは [カスタムバリデータ](/ja/advanced/validator) へ進みます。公開 API をまるごと `rule.any()` にしないでください。

ページングではよく `default(1)` を使います。PATCH ではよくフィールドの `optional()`、または schema の [partial](./schema) を使います。

## まず実行できるフィールド表を書く

よく使うファクトリを schema に入れ、後ろのルートで再利用できるようにします。`src/schemas/signup.schema.ts` を新規作成します。

```typescript
// src/schemas/signup.schema.ts
import { rule, schema, type Validator } from '@aomex/common';

export const signupSchema = schema({ // [!code focus:6]
  email: rule.email(),
  password: rule.string().length({ min: 8, max: 128 }),
  age: rule.int().min(0).max(150).optional(),
  role: rule.enum(['member', 'admin']).default('member'),
});

export type Signup = Validator.Infer<typeof signupSchema>;
```

`Validator.Infer<typeof signupSchema>` は、検証が通ったあとのオブジェクト型です。`email` は `string`、`age` は `number | undefined`、`role` は必ず値があります（送らなければ `'member'` に落ちます）。

スクリプトで一度検証します。`src/scripts/check-signup.ts` を新規作成します。

```typescript
import { validate } from '@aomex/common';
import { signupSchema } from '@/schemas/signup.schema';

const data = await validate( // [!code highlight]
  {
    email: 'ada@example.com',
    password: 'correct-horse',
  },
  signupSchema,
);

console.log(data);
```

プロジェクトルートで実行します。

```bash
node --import tsx/esm src/scripts/check-signup.ts
```

成功すると端末に `role: 'member'` が見えます。`role` を送っていないので、既定値が入ったからです。スクリプトの詳しい書き方は [手動検証](./validate) を見てください。

メールを `rule.string().match(...)` と書いても一部は止められますが、専用の `rule.email()` のほうがエラーと OpenAPI が正確です。公開リソース id に `rule.uuid()` を使うべきところで、裸の `rule.string()` だけにしないでください。

## 作業からファクトリを探す

| やりたいこと | まず開く |
| --- | --- |
| ユーザー名、メモ、検索語 | [`rule.string()`](./rules/string) |
| ページング、件数、自動増分 id | [`rule.int()`](./rules/int) |
| 金額、比率（小数） | [`rule.decimal()`](./rules/decimal) または [`rule.number()`](./rules/number) |
| スイッチ、規約への同意 | [`rule.boolean()`](./rules/boolean) |
| 登録メール、ログインアカウント | [`rule.email()`](./rules/email) |
| コールバック URL、リダイレクト先 | [`rule.url()`](./rules/url) |
| リソース id（UUID / ULID） | [`rule.uuid()`](./rules/uuid) · [`rule.ulid()`](./rules/ulid) |
| 有効時刻、予約枠 | [`rule.date()`](./rules/date) |
| 固定列挙（ロール、状態） | [`rule.enum()`](./rules/enum) · [`rule.literal()`](./rules/literal) |
| JSON body のネストオブジェクト | [`rule.object()`](./rules/object) またはフィールド表リテラル |
| タグ一覧、一括 id | [`rule.array()`](./rules/array) |
| 位置ごとの異種配列（開始終了の対、argv） | [`rule.tuple()`](./rules/tuple) |
| 動的キーの設定袋 | [`rule.record()`](./rules/record) |
| 支払い方法 / Webhook の複数形 | [`rule.oneOf()`](./rules/one-of) · [`rule.anyOf()`](./rules/any-of) |
| アバター、添付の multipart | [`rule.file()`](./rules/file) + [ファイルアップロード](/ja/web/attach) |
| 大きな整数、ハッシュ文字列、IP | [`rule.bigint()`](./rules/bigint) · [`rule.hash()`](./rules/hash) · [`rule.ip()`](./rules/ip) |
| Buffer / Uint8Array / ストリームフィールド | [`rule.buffer()`](./rules/buffer) · [`rule.uint8array()`](./rules/uint8array) · [`rule.stream()`](./rules/stream) |
| どうしても制約したくない（過渡期） | [`rule.any()`](./rules/any) |

金額や残高で精度が大事なときは `rule.decimal()` を使います。普通の件数やページングは `rule.int()` で足ります。

## 選び間違いやすい例

整数のページング。query から来る値はよく文字列 `'2'` で、既定では数値に収まります。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
```

スイッチ。フォームではよく `'true'` / `'1'` が来て、`rule.boolean()` は既定で真偽値に収めます。

```typescript
import { rule } from '@aomex/common';

rule.boolean().default(false);
```

ネストしたプロフィール。フィールド表には裸のオブジェクトを直接書け、効果は `rule.object(...)` でもう一層包むのと同じです。

```typescript
import { rule, schema } from '@aomex/common';

export const profileSchema = schema({
  name: rule.string().trim().length({ min: 1 }),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
    city: rule.string().optional(),
  },
});
```

タグ一覧：

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string().trim());
```

どちらか一方（たとえば id が数値でも UUID 文字列でもよい）は [oneOf](./rules/one-of) を見てください。

```typescript
import { rule } from '@aomex/common';

rule.oneOf([rule.int(), rule.uuid()]);
```

一つの API が全部 `rule.any()` なのは、一時的な結合確認向けです。通過後の型はほとんど役に立たず、OpenAPI も契約を書ききれません。

## ファクトリのグループ（参照用）

**テキストと数値：** [string](./rules/string) · [number](./rules/number) · [int](./rules/int) · [bigint](./rules/bigint) · [decimal](./rules/decimal) · [boolean](./rules/boolean)

**時刻と識別子：** [date](./rules/date) · [email](./rules/email) · [url](./rules/url) · [uuid](./rules/uuid) · [ulid](./rules/ulid) · [ip](./rules/ip) · [hash](./rules/hash)

**列挙とリテラル：** [enum](./rules/enum) · [literal](./rules/literal)

**構造：** [object](./rules/object) · [record](./rules/record) · [array](./rules/array) · [tuple](./rules/tuple) · [buffer](./rules/buffer) · [uint8array](./rules/uint8array) · [stream](./rules/stream)

**組み合わせ：** [oneOf](./rules/one-of) · [anyOf](./rules/any-of) · [allOf](./rules/all-of) · [any](./rules/any)

**Web：** [file](./rules/file)
