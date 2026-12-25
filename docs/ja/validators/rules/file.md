---
outline: deep
---

# rule.file()

アバター、身分証の写真、CSV のインポートでは、クライアントが **multipart** でアップロードします。`rule.file()` が通ると formidable のファイルオブジェクトが得られます（一時パス、サイズ、型、MD5 など）。`Buffer` ではありません。

`rule.file()` は [`@aomex/web`](/ja/web/) が登録します。`import { rule } from '@aomex/common'` だけだと、エディタに `file()` が見えないことがあります。ルートファイルで `@aomex/web` を `import` したあとは使えます。アップロードの全体の流れは [ファイルアップロード](/ja/web/attach)。[リクエストボディ](/ja/web/body) に載せたあと：ファイルでない、サイズ超過、MIME が許可リストにない、といったときはふつう **422**。リクエストボディ自体がアプリ全体の上限を超えると、先に **413** が返ることがあります。

このルールが公開する共通チェーンは、主に `optional()` / `required()` / `transform()` / `docs()` です。型ヒントに `default()` / `nullable()` / `refine()` がないときは、エディタを基準にしてください。JSON の base64 バイトは [buffer](./buffer)。

`rule.file()` を型のうえでも使えるように、`src/schemas/user.schema.ts` の先頭に `@aomex/web` の導入を足します。

```typescript
import { rule, schema } from '@aomex/common';
import '@aomex/web';

export const createUserBody = schema({
  name: rule.string().trim().length({ min: 1, max: 32 }),
  avatar: rule.file().maxSize('2mb').mimeTypes('image/jpeg', 'image/png'), // [!code highlight]
});
```

クライアントは `multipart/form-data` を使います。`name` は普通のフィールド、`avatar` はファイルです。通過後によく使うのは `filepath`、`size`、`mimetype`、`hash`、`originalFilename` です。

- 2MB 未満の JPEG を上げる → 通過
- ファイルを選んでいない、普通の文字列を送った、2MB を超えた、または実際の型が JPEG / PNG でない → 422

応答が終わると、一時ファイルは消されます。返す前に、ファイルを移すかオブジェクトストレージへ上げます。同じフィールドに複数ファイル：`rule.array(rule.file()).length({ max: 5 })`。

## maxSize(byte: number | string)

このフィールドが許す最大サイズを制限します。数値はバイトです。文字列では `'15kb'`、`'2mb'` のように書けます。一枚の画像でディスクを使い切らないためです。アプリ全体の `formData` 上限と一緒に使うと、厳しい側が効きます。

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().maxSize('2mb');
rule.file().maxSize(500_000);
```

上限を超えると 422 です。

## mimeTypes(...tokens または tokens[])

許可するメディアタイプを制限します。拡張子（`'.png'`、`'png'`）または MIME（`'image/jpeg'`、`'image/*'`）を書けます。ファイル内容から型が分かるときは、ファイル内容を優先します。アバターは画像だけ、インポートは CSV だけ、といったときに使います。

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().mimeTypes('.png', 'image/jpeg');
rule.file().mimeTypes(['image/*']);
rule.file().mimeTypes('.csv', 'text/csv');
```

認識できない拡張子は設定段階で例外になり、許可リストが黙って空になるのを防ぎます。

ファイル署名が分からないときは、**既定で拒否**します。プレーンテキスト、HTML、CSV などは安定したファイルヘッダがないので、`fallbackToMimetype()` をもう一度呼ぶ必要があります。

## fallbackToMimetype(enable?: boolean)

ファイル署名が分からないとき、クライアントが宣言した `Content-Type` を使い、`mimeTypes()` と照合します。引数の既定は `true` です。呼ばないと、署名が分からない時点で拒否します。

本当にプレーンテキスト、CSV、Markdown、CSS、JSON、HTML、および一部の SVG を受けるときだけ開きます。公開のアバターではふつう開きません。クライアントは型を好きに申告できます。

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file()
  .mimeTypes('.html', 'text/plain', 'text/csv')
  .fallbackToMimetype(); // [!code highlight]
```

- 開いたあと、CSV など署名が分からないファイルは、クライアントが宣言した型で判断する
- 開いていないと、拡張子が `.csv` でも 422 になることがある

`<?xml` で始まる内容は `application/xml` と見なされることがあります。制限しているのが `image/svg+xml` だと、合わずに失敗します。
