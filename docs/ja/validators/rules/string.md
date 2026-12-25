---
outline: deep
---

# rule.string()

ニックネーム、タイトル、検索語、メモは、どれもテキストです。`rule.string()` はこのフィールドが文字列であることを求め、通ったあとの型は `string` です。既定では空文字 `''` を「未送信」とみなします。フィールドが必須のとき、`''` を送ると失敗します。

schema（フィールド表）の書き方は [schema](../schema)。任意・既定値は [共通チェーン](../chain)。ルートに載せる方法は [リクエストボディ](/ja/web/body) または [クエリ文字列](/ja/web/query)。検証に失敗すると、ルートはふつう **422** を返します。

この断片を `src/schemas/profile.schema.ts` に貼ります（ファイルがなければ新規作成）：

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  displayName: rule.string().trim().length({ min: 1, max: 32 }), // [!code highlight]
  bio: rule.string().trim().optional(),
});
```

- `{ displayName: '  Ada  ' }` → `displayName` は `'Ada'`（先に両端の空白を消し、それから長さを測る）
- `{ displayName: '' }`、または 32 文字を超える → 422
- `bio` が未送信、または `''` → `undefined`（`optional()` が空文字を未送信とみなす）

メール、リンク、UUID は専用ファクトリを使います。ページ末尾を見てください。以下では string 自身のメソッドだけを扱います。

## trim(is?: boolean)

両端の空白を消してから、後ろの長さや正規表現の検査をします。フォーム、貼り付け、入力方法では空白がよく付きます。trim しないと、`' Ada'` と `'Ada'` は見た目が同じでも、DB を引くときに一致しません。

```typescript
import { rule } from '@aomex/common';

rule.string().trim();
rule.string().trim().length({ min: 1, max: 32 });
```

既定では空白を**消しません**。両端の空白を残したいときは呼ばなくて構いません。一度開いて、また閉じたいときは `trim(false)` と書きます。

## length(n | { min?, max? })

長さを制限します。`length(6)` はちょうど 6 文字、`length({ min: 8, max: 128 })` は最短 8、最長 128 です。長さは JavaScript の `.length` で数えます（UTF-16 コード単位）。

認証コードの固定桁、パスワードの最短長、メモの上限に向きます。

```typescript
import { rule } from '@aomex/common';

rule.string().length(6);
rule.string().length({ min: 8, max: 128 });
```

`trim()` と一緒に使うときは、長さは **trim したあと** の文字列で数えます。短すぎ、または長すぎ → 422。

## match(pattern: RegExp)

文字列が指定した正規表現に合うことを求めます。ユーザー名を英字始まりだけにする、招待コードを固定形式にする、といったときに使えます。

```typescript
import { rule } from '@aomex/common';

rule.string().trim().match(/^[a-z][a-z0-9_]{2,31}$/i);
```

- `'ada_01'` → 通過
- `'Ada!'` → 422

「メールでなければならない」は [rule.email()](./email)、「リンクでなければならない」は [rule.url()](./url) を使います。自分で正規表現を組むと、OpenAPI の format がずれがちです。

## allowEmptyString()

既定では `''` は未送信とみなされます。`allowEmptyString()` を開くと、空文字は合法な string になり、そのまま残ります。

検索欄を空にして `q=` を送る、メモに空文字を明示的に残す、フロントの制御コンポーネントが `value=""` を送る、といったときはこの一段が要ります。

```typescript
import { rule } from '@aomex/common';

rule.string().allowEmptyString().default('');
```

- `''` を渡す → `''`
- `allowEmptyString()` を開かず `optional()` を開いていると、`''` はよく `undefined` になる

フィールドを省略でき、かつ空文字を合法値にしたいときは、`allowEmptyString()` を呼ぶのを忘れないでください。

専用の形：[email](./email) · [url](./url) · [uuid](./uuid) · [ulid](./ulid) · [ip](./ip) · [hash](./hash)。
