---
outline: deep
---

# バリデータ

クライアント、スクリプト、設定ファイルから入ってくるデータは、形がいつも正しいとは限りません。ページ番号が文字列 `'2'` だったり、年齢が `'十八'` と書かれていたり、JSON に宣言していないキーが混ざっていたりします。**バリデータ**は、書いたルールで一度検査し、通った値を TypeScript が認識できる型に狭めます。そのあと業務コードはその値を安心して使えます。

日常では、[Zod の入門](https://zod.dev/basics) に近い四つの流れになります。ルールを定義し、データを通し、失敗したらエラーを見て、成功したら狭まった型を受け取る。Web の `body()` / `query()`、Console の `options()`、OpenAPI ドキュメントは、通常同じ `rule` セットを共有します。

プロジェクトがまだなければ、先に [クイックインストール](/ja/starting/installation) で作ってください。検証ルールは `@aomex/common` から来ます。スキャフォールドのプロジェクトではだいたい既に入っています。自分で依存を入れる場合は、**プロジェクトルート**で次を実行します。

```bash
pnpm add @aomex/common
```

## データが入ってくるときによくある形

「ユーザー作成」の API を書いたとします。検査しないと、業務側が受け取るのは次のような値かもしれません。

```json
{ "name": "  Ada  ", "age": "18", "hack": true }
```

`age` は数字に見えますが文字列です。`name` の前後に空白があります。`hack` は宣言していないキーです。あとで年齢を計算したり、DB に書いたり、フロントへ返したりするときに、どれも意外な結果になります。

バリデータはフィールドごとのルールで検査します。受け取れる型は整える（たとえば `'18'` を数値 `18` にする）、宣言していないキーは落とす、失敗したら理由を返す。形の検査が終わったあとでも、在庫が足りるか、権限があるか、メールが既に登録済みかは、action やサービス層に残します。

## ルールを定義する

`rule` は `@aomex/common` から導入します。`rule.string()` はこのフィールドが文字列であることを意味します。続けてメソッドを掛けられます。たとえば `.trim()` は両端の空白を消し、`.length({ min: 1, max: 32 })` は長さを制限します。複数フィールドはフィールド表として書きます。

下の断片は、まず任意のスクリプトに貼ってルールの見た目を掴むためのものです。次の節で、実行できるファイルに入れます。

```typescript
import { rule } from '@aomex/common';

const userRules = {
  name: rule.string().trim().length({ min: 1, max: 32 }),
  age: rule.int().min(0).optional(),
};
```

- `rule.int()` は整数です。既定（非 strict）モードでは、文字列 `'18'` は数値 `18` に収まります。
- `.optional()` は `age` を省略できる、という意味です。省略すると結果は `undefined` です。任意・既定値などの書き方は [共通チェーン](./chain) を見てください。
- ルールに書いていない `hack` は既定で捨てられます。追加キーを残したいときは [rule.record()](./rules/record) で明示します。

各フィールドにどのファクトリを選ぶかは [バリデータ一覧](./builtins) にあります。同じフィールド群を何度も使うときは [schema](./schema) にまとめ、`src/schemas/xxx.schema.ts` に置きます。

## データを検証する

`validate` はまだ信用できないデータをルールと照合し、通ったら狭めた値を返します。この段階では HTTP を起動しません。

ディレクトリ `src/scripts/` がなければ作り、続けて `src/scripts/check-user.ts` を新規作成し、下のファイル全体を貼ります。

```typescript
// src/scripts/check-user.ts
import { rule, validate } from '@aomex/common';

const input = { name: '  Ada  ', age: '18', hack: true };

const user = await validate(input, { // [!code highlight]
  name: rule.string().trim().length({ min: 1, max: 32 }),
  age: rule.int().min(0).optional(),
});

console.log(user);
```

**プロジェクトルート**で実行します（TypeScript ソースを使うスキャフォールドでは、よくこのコマンドです）。

```bash
node --import tsx/esm src/scripts/check-user.ts
```

端末にはおおよそ次のように出ます。

```text
{ name: 'Ada', age: 18 }
```

`name` の両端の空白は消え、`age` は数値になり、`hack` は結果に入りません。`await` を忘れると、得られるのは検証後のオブジェクトではなく Promise です。スクリプト、単体テスト、設定ファイルの読み込みでは、この「通らなければ止める」で足ります。ほかの書き方は [手動検証](./validate) を見てください。

## 失敗すると何が見えるか

入力をわざと壊し、失敗したときの見た目を確認します。`check-user.ts` を次のように変えます。

```typescript
import { rule, validate } from '@aomex/common';

const input = { name: '  Ada  ', age: '18', hack: true }; // [!code --]
const input = { name: '', age: '十八' }; // [!code ++]

const user = await validate(input, { // [!code --]
  name: rule.string().trim().length({ min: 1, max: 32 }), // [!code --]
  age: rule.int().min(0).optional(), // [!code --]
}); // [!code --]
console.log(user); // [!code --]

try { // [!code ++]
  await validate(input, { // [!code ++]
    name: rule.string().trim().length({ min: 1, max: 32 }), // [!code ++]
    age: rule.int().min(0).optional(), // [!code ++]
  }); // [!code ++]
} catch (error) { // [!code ++]
  console.error(error); // [!code ++]
} // [!code ++]
```

同じコマンドを再度実行します。既定では `validate` が例外を投げ、端末に最初の失敗理由（たとえば名前が短すぎる）が見えます。理由を一度に全部取り出したいときは、[手動検証](./validate) の `throwOnError: false` を見てください。

フィールドのルールが型として間違っている（たとえば `rule.int()` を書くべきところに `rule.string()` を書いた）と、合法な入力でも失敗することがあります。

Web ルートに載せると、フレームワーク内部でも同じ検査が走ります。通らなければ自動で **422** になり、action は実行されません。失敗を統一 JSON エラー封筒にする方法は [エラー形式](/ja/web/errors) を見てください。

## 型の推論

検証が通ると、戻り値の型はルールに従います。エディタで `user` にホバーすると、`name` は `string`、`age` は `number | undefined` です。`hack` はありません。

ルールを [schema](./schema) にまとめたら、型は `Validator.Infer<typeof userSchema>` と書きます。ルートに同じルールを載せると `ctx.body` がその型に揃い、action の中で再度 `validate` を書く必要はありません。

## Web ルートに載せる

HTTP API では、ルートに検証ミドルウェアを載せるほうがよくあります。`body()` はリクエストボディを検査し、通ったあとの `ctx.body` はすでに狭まったオブジェクトです。クエリは `query()` を使い、詳細は [クエリ文字列](/ja/web/query) を見てください。リクエストボディの細部は [リクエストボディ](/ja/web/body) にあります。

`src/web.ts` で `routers('./src/routers')` によりルートが載っていることを確認します（[Web アプリ入口](/ja/web/)）。そのうえで `src/routers/users.router.ts` を新規作成します（ファイル名は `.router.ts` で終わる必要があります。そうでないと `routers()` が拾いません）。

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:12]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1, max: 32 }),
      age: rule.int().min(0).optional(),
    }),
  ],
  action: async (ctx) => {
    const { name, age } = ctx.body;
    ctx.send(201, { name, age });
  },
});
```

プロジェクトルートで起動します（スキャフォールドではよく `pnpm start`。入門ドキュメントどおり手で叩いても構いません）。

```bash
node --import tsx/esm --watch src/web.ts
```

別の端末で、合格するリクエストを送ります。

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"  Ada  ","age":"18","hack":true}'
```

成功時のステータスは **201** で、本文はおおよそ次のとおりです。

```json
{ "name": "Ada", "age": 18 }
```

続けて、不合格のリクエストを送ります。

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"","age":"十八"}'
```

このときステータスは **422** で、action は走りません。検証メッセージの言語はアプリの `language` に従います。[Web アプリ入口](/ja/web/#language) を見てください。

ルートのファイル名が `*.router.ts` でないと `routers()` が拾わず、リクエストは 404 になります。`body()` を載せないまま `ctx.body` を読むと、型も実行時もルールどおりには狭まりません。Web API で `body()` / `query()` を載せられるなら、ミドルウェアを優先してください。型とエラー処理が揃います。

## やりたいことから辿る

最初は `validate` か `body()` を載せられれば十分です。そのあとは、手元の作業に合わせて該当ページを開きます。

| やりたいこと | 使うもの |
| --- | --- |
| 単一フィールドにどのルールを選ぶか | [バリデータ一覧](./builtins) |
| 任意、既定値、独自の表明、形の書き換え | [共通チェーン](./chain) |
| フィールド群を再利用する、PATCH 用に派生する | [schema](./schema) |
| スクリプト / テストで一度検証する | [手動検証](./validate) |
| ネストオブジェクト、配列、タプル、どちらか一方 | [object](./rules/object) / [array](./rules/array) / [tuple](./rules/tuple) / [oneOf](./rules/one-of) |
| テーブル構造から検証を生成する | [Prisma](/ja/orm/prisma) / [Drizzle](/ja/orm/drizzle) |
| 組み込みルールでは足りない | [カスタムバリデータ](/ja/advanced/validator) |

`rule.any()` は動きますが、型も OpenAPI も曖昧になります。過渡期には使えます。公開 API はできるだけ早く具体的な形に切り替えてください。
