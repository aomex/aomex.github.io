---
outline: deep
---

# rule.enum()

並び順、注文状態、メンバーのロールは、取りうる値が数種類しかありません。`rule.enum()` はフィールドを有限集合に制限します。通過後の型はリテラルのユニオン（たとえば `'asc' | 'desc'`）に狭まり、OpenAPI では `enum` と書かれます。

集合にない値は、[クエリ文字列](/ja/web/query) に載せたあとふつう **422** です。ある一つの値と等しくなければならないときは [literal](./literal)。任意 / 既定値は [共通チェーン](../chain)。

一覧の並びは `src/schemas/list-query.schema.ts` に書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  sort: rule.enum(['asc', 'desc']).default('desc'),
});
```

- `?sort=asc` → `'asc'`
- `sort` を省略 → `'desc'`
- `?sort=hot` → 422

## TypeScript の enum を直接渡す

業務側にすでに `enum` があるなら、配列をもう一度手で写す必要はありません。`src/schemas/color.schema.ts` に書けます。

```typescript
import { rule, schema } from '@aomex/common';

enum Color {
  Red = 'red',
  Blue = 'blue',
}

export const patchBody = schema({
  color: rule.enum(Color), // [!code highlight]
});
```

- `{ color: 'red' }` → 通過。型は `Color` で、`Color.Red` と比較できる
- `{ color: 'green' }` → 422

数値 enum も同じです。

```typescript
import { rule } from '@aomex/common';

enum Status { // [!code focus:6]
  Off = 0,
  On = 1,
}

rule.enum(Status);
```

`enum` キーワードがなく、定数オブジェクトだけあるときは `as const` を付けます。

```typescript
import { rule } from '@aomex/common';

const Role = { Admin: 'admin', User: 'user' } as const;

rule.enum(Role);
```

このとき型は `'admin' | 'user'` です。オブジェクトの値は string か number だけです。真偽の列挙は `rule.enum([true, false])` と書きます。

## pick(...values または values[])

列挙した値だけを**残し**、新しい列挙ルールを得ます。`optional` / `nullable` / `default` はそのまま残ります。管理画面では全状態が見え、ユーザーの公開 API では `draft` と `published` だけ許す、といったときに使います。

```typescript
import { rule } from '@aomex/common';

const status = rule.enum(['draft', 'published', 'archived']);
status.pick('draft', 'published');
status.pick(['draft', 'published']);
```

TS の enum を渡したときは、メンバー自身を使います。`rule.enum(Color).pick(Color.Red, Color.Blue)`。

`pick` のあと集合が空になると、設定段階で例外が飛びます。元に `default('archived')` があり、`pick` で `archived` を外すと、既定値が集合に入らないので、こちらも設定段階で例外になります。

## omit(...values または values[])

列挙した値を**外し**、新しい列挙ルールを得ます。作成時に `archived` を選べない、絞り込みのドロップダウンから内部状態を外す、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.enum(['draft', 'published', 'archived']).omit('archived');
```

外したあと、`'archived'` は 422 になります。こちらも `default` が新しい集合に残っていることを確認します。

## strict(is?: boolean)

既定では、query の `'1'` は数値列挙の `1` に収まり、`'true'` は真偽の `true` に収まります。strict を開くと、この変換をしなくなります。JSON body の数値列挙がすでに number のときに開けます。query の文字列はふつう既定のままにします。

```typescript
import { rule } from '@aomex/common';

rule.enum([0, 1, 2]).strict();
```

- `1` → 通過
- `'1'` → 422
