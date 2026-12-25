---
outline: deep
---

# 共通チェーン

`rule.int()`、`rule.string()` は「この値が何型か」を決めます。共通チェーンは別の問いを扱います。省略できるか、`null` になれるか、送られなかったときに既定値を入れるか、より厳しくするか、独自の検査を足すか、別の形へ書き換えるか、OpenAPI に説明をどう書くか。

専用メソッド（たとえば文字列の `trim()`、整数の `min()`）はその型自身の制約です。[バリデータ一覧](./builtins) の各専ページを見てください。このページでは、ほぼすべてのファクトリに掛けられる共通チェーンを扱います。初めて `rule.string()` を書くなら [バリデータ](./) を見てください。

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  q: rule.string().trim().optional(),
});
```

一覧 API でいちばんよくある組み合わせです。`page` が送られなければ `1` に落ち、`q` は省略できます。

チェーンでよく出る結果は、先に覚えておくと楽です。

- `optional()` のあと、推論型はよく `T | undefined` になる
- `default(...)` のあと、フィールドは型のうえではだいたい「必ず値がある」
- `nullable()` は JSON の `null` を許し、「送っていない」とは別物
- `refine()` は検査を足すだけで、推論型は変わらない
- `transform()` の戻り値がフィールド型を置き換える
- `docs()` は OpenAPI だけに効き、実行時の検証は変えない

どのファクトリもチェーンを全部出すわけではありません。たとえば `rule.file()` には `default()` / `nullable()` / `refine()` がありません。`rule.oneOf()` / `rule.anyOf()` / `rule.allOf()` には `default()` がありません。`rule.stream()` には `default()` がありません。エディタの補完を基準にしてください。

チェーンのよくある順序は、先に型と専用制約、次に `default` / `optional` / `nullable`、そのあと `refine` / `transform`、最後に `docs` です。`optional` / `nullable` を `refine` の前に書くか後ろに書くかで、空値がその表明に入るかどうかが変わります。

## optional()

フィールドを省略できます。既定では、`undefined`、空文字 `''`、および `nullable()` を開いていないときの `null` は、「有効な値が来ていない」とみなされます。`optional()` を開いていれば通り、結果は `undefined` です。

一覧の絞り込み、PATCH で一部フィールドだけ変える、Console の任意オプションで、このチェーンがよく使われます。

```typescript
import { rule } from '@aomex/common';

// GET /users?q=ada —— q はまったく現れなくてもよい
rule.string().trim().optional();
```

すでに `default(...)` を書いているなら、ふつうは重ねて `optional()` を書く必要はありません。既定値がある時点で、フィールドは省略できます。文字列で「空文字も値ありとみなしたい」ときは [allowEmptyString()](./rules/string) を使います。

[oneOf](./rules/one-of) / [anyOf](./rules/any-of) / [allOf](./rules/all-of) で `optional()` を開くと、`''` と（コンビネータ自身が `nullable` でないときの）`null` は先に子ルールへ渡ります。子ルールが受け入れれば元の値を残し、すべての子ルールがその値を未入力とみなしたときだけ `undefined` に収まります。たとえば `rule.oneOf([rule.literal(''), rule.int()]).optional()` に `''` を渡すと、結果はまだ `''` です。子ルールがその値を有効と見ているのに組み合わせ自体が失敗するとき（`oneOf` が複数ヒットしたとき）は、失敗がそのまま返り、省略には収まりません。

必須であるべき登録メールを `optional()` にすると、クライアントが忘れても通り、業務側でもう一度判断が要ります。

## required()

`optional()` の逆で、再び必須に戻します。下書き schema を先に `partial()` し、正式提出で締め直すときに使います。

```typescript
import { rule } from '@aomex/common';

const title = rule.string().optional();
title.required();
```

フィールドに既に `default(...)` があるとき、`required()` を呼んでも既定値はふつう消えません。省略時は引き続き既定値が使われます。

PATCH の下書きを正式提出のルールとしてそのまま使うと、フィールドを忘れても DB に入ります。正式提出の前に、必要なフィールドへ `required()` を呼びます。

## nullable()

JSON の `null` を許し、「送っていない」と分けます。`nullable()` を開くと `null` は合法な値です。開いていないと、`null` はよく「空」とみなされます。

PATCH で「`null` はクリア、送らないは変更しない」とするときに使います。

```typescript
import { rule } from '@aomex/common';

rule.string().nullable().optional();
```

このとき三つの入力の結果は次のとおりです。

- `'Ada'` を送る → `'Ada'`
- `null` を送る → `null`（業務側では「クリア」として扱う）
- 送らない → `undefined`（業務側ではそのフィールドをスキップする）

`nullable()` だけ開き `optional()` を開かないときは、フィールドは必須のままで、値が `null` でもよいだけです。

```typescript
import { rule } from '@aomex/common';

rule.int().nullable();
```

`optional()` だけ開き `nullable()` を開かないと、クライアントが `null` を送ると通らない、または「未送信」に収まり、フィールドのクリアが失敗しがちです。

## default(値 | () => 値)

未送信、または値が空のとき既定値を使い、フィールドを必須ではなくします。既定値が入ったあとも、現在のルールで検査され、後ろの `refine()` も通ります。

ページング、並び順、新規リソースの初期状態でよく使います。既定値は関数にもでき、検証のその場で呼ばれるので「現在時刻」に向きます。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1); // [!code highlight]
rule.enum(['asc', 'desc']).default('desc');
rule.date().default(() => {
  return new Date();
});
```

ページングを `rule.int().min(1).default(1)` と書くと、クライアントは `page` を省略でき、`ctx.query.page` はそれでも `number` です。ログでは「クライアントが送っていない」が既定値として見えるので、切り分けのときに覚えておきます。

既定値がフィールドと合わない型だと（たとえば strict モードの `rule.int().default('1')`）、省略したリクエストが失敗します。既定値は、そのフィールドが検証を通ったあとの型で書くのが安全です。

## strict(is?: boolean)

より硬い型契約を開きます。よくある効果は、ゆるい変換を減らすことです。たとえば文字列 `'18'` が黙って数値に変わらなくなります。引数なしは既定で開きます。`strict(false)` を渡すと閉じられます。

JSON body の契約が硬く、クライアントに数値文字列ではなく数値を送ってほしいときに使います。query / フォームはほぼ全部文字列なので、`strict()` を開かないのがよくあるやり方です。

`strict()` が出るファクトリは、`rule.int()` / `rule.number()`、`rule.bigint()`、`rule.decimal()`、`rule.enum()`、`rule.object()` です。`rule.string()` などにはこのチェーンはありません。

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

このとき `'18'` を渡すと失敗し、`18` を渡したときだけ通ります。

オブジェクトで `strict()` を開くと、主に JSON 文字列をオブジェクトへパースしなくなります（オブジェクト自身のパースオプションを別に開いている場合を除く。[object](./rules/object) を見てください）。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

列挙で `strict()` を開く：列挙に数値や真偽値があるとき、文字列形式を先に変換してから比べることはしません。詳細は [enum](./rules/enum) を見てください。

query の `rule.int()` に `strict()` を掛けると、よくある結果はページ全体が 422 になることです。

## refine(check, message?)

現在のルール（既定値を含む）が通ったあと、独自の表明をもう一度走らせます。コールバックが `true` を返せば通過、`false` なら失敗です。推論型は変わりません。第二引数は固定文字列でも、現在値から文言を作る関数でも構いません。省略するとフレームワーク既定の文言が使われ、言語はアプリの `language` に従います。

組み込みチェーンで表せない検査、たとえば「`id_` で始まること」、変換前後の業務不変条件はここに置きます。権限とクォータは引き続き action / サービス層です。

```typescript
import { rule } from '@aomex/common';

rule.string().refine((value) => {
  return value.length > 1;
}, '短すぎます');
```

コールバックは `Promise` を返せます。前段の型ルールが失敗すると `refine` は実行されません。`default` が入れた値も `refine` を通る必要があります。

`optional()` / `nullable()` の**あと**に書くと、空値（`undefined` / `null`）が表明に入ります。**前**に書くと、あとから足した空値層が空値を止め、この `refine` は空値を見ません。コンビネータの子ルールが受け入れた、または変換した値も表明に入ります。

```typescript
import { rule } from '@aomex/common';

// optional が先：未送信のとき refine は undefined を見る // [!code focus:12]
rule.string().optional().refine((value) => {
  return value === undefined || value.startsWith('id_');
});

// refine が先：未送信のとき optional が止め、refine は走らない
rule
  .string()
  .refine((value) => {
    return value.length > 0;
  })
  .optional();
```

失敗文言を現在値から作る：

```typescript
import { rule } from '@aomex/common';

rule.int().refine(
  (value) => {
    return value % 2 === 0;
  },
  (value) => {
    return `${value} は偶数である必要があります`; // [!code highlight]
  },
);
```

`refine` の中で DB を調べたり認証したりすると、失敗経路と HTTP ステータスが普通の検証失敗と絡みます。形の検査はバリデータに、業務判断は action に残します。

## transform(fn)

検証（既定値と、その前に書いた `refine` を含む）が成功したあと、値を欲しい形に変えます。推論型は戻り値に従います。そのあとも `refine()` / `transform()` を続けられます。連続変換は呼び出し順に実行され、後の回は前の回の結果を見ます。コールバックは `Promise` を返せます。

query でカンマ区切り文字列を受け取る、大文字小文字を揃える、入口で業務が必要とする形へ変える、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.string().transform((s) => {
  return s.split(',').map((x) => {
    return x.trim();
  });
});
```

通過後の型は `string[]` で、もう `string` ではありません。

任意フィールドを変換するときは `undefined` に注意します。

```typescript
import { rule } from '@aomex/common';

rule.string().optional().transform((s) => {
  return s ?? '';
});
```

二回続けて変換する：

```typescript
import { rule } from '@aomex/common';

rule
  .string()
  .transform((s) => {
    return s.length;
  })
  .transform((n) => { // [!code highlight]
    return `n=${n}`;
  });
```

`transform()` のあと、型のうえでは `refine` / `transform` / `optional` / `nullable` / `required` / `docs` だけが残ります。元の `length()`、`default()` は出てきません。変換前の値に表明するなら `refine` を `transform` の前に、変換結果に表明するなら後ろに書きます。

```typescript
import { rule } from '@aomex/common';

rule // [!code focus:11]
  .string()
  .refine((value) => {
    return value.includes('@');
  })
  .transform((value) => {
    return value.toLowerCase();
  })
  .refine((value) => {
    return value.endsWith('.com');
  });
```

`transform` の中で権限やクォータを判断すると、失敗が「形が違う」のか「業務が拒否した」のか見分けにくくなります。`transform` を持つフィールドも `schema.partial()` できます。[schema](./schema) を見てください。

## docs(schema, mode?)

説明を OpenAPI の `description` / `example` などのフィールドへ書きます。実行時の検証は変わりません。

フロントとの連携やドキュメント生成で、読みやすいフィールド説明が必要なときに使います。

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ description: 'ユーザーのニックネーム', example: 'Ada' });
```

二回目の呼び出しは既定で既存の説明とマージします。まるごと差し替えたいときは `'replace'` を渡します。

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ title: 'Name' }, 'replace');
```

| 引数 | いつ使うか |
| --- | --- |
| `mode: 'merge'`（既定） | 既存の docs に足す、または同名キーを上書きする |
| `mode: 'replace'` | 今回渡したオブジェクトへまるごと差し替える |

`docs()` に書けるキーは `title`、`description`、`deprecated`、`example`、`externalDocs` です。

`docs()` だけ変えて検証ルールを変えないと、ドキュメントは見やすくても実行時は元のルールでリクエストを止めます。ドキュメントとルールは一緒に変えます。

## Validator.has(source, Type)

静的メソッド：あるバリデータ、またはフィールド表の中に、指定したバリデータクラスがネストして含まれているかを調べます。戻り値は `boolean` です。プラグインやコード生成でたまに使います。業務の action ではほとんど不要です。

```typescript
import { Validator, rule, StringValidator } from '@aomex/common';

Validator.has(rule.string(), StringValidator);
Validator.has({ name: rule.string(), age: rule.int() }, StringValidator);
```

一行目は単体のバリデータを検査します。二行目はフィールド表の各フィールドと、その中にネストした子ルールへ入ります。

## ルートに載せて一度試す

ページングの既定値と任意の検索語を query に載せます。プロジェクトに `src/web.ts` と `routers('./src/routers')` があることを確認します。`src/routers/search.router.ts` を新規作成します。

```typescript
// src/routers/search.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/search', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      q: rule.string().trim().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, q: ctx.query.q });
  },
});
```

サービスを起動してリクエストします。

```bash
curl -s 'http://localhost:3000/search'
curl -s 'http://localhost:3000/search?page=2&q=ada'
```

最初の結果では `page` が `1`、`q` は未指定です。二番目では `page` が `2`、`q` が `'ada'` のはずです。`page=0` は 422 になります。`partial` / `pick` / `extend` は [schema](./schema)。チェーンしたルールを body / query に載せる方法は [リクエストボディ](/ja/web/body) と [クエリパラメータ](/ja/web/query) を見てください。
