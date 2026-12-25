---
outline: deep
---

# rule.date()

予約時刻、誕生日、レポートの起止、計測のタイムスタンプは、業務では文字列ではなく JavaScript の `Date` が欲しいことがふつうです。`rule.date()` が通ると `Date` オブジェクトが得られます。

既定で受け入れるのは、すでに `Date` の値、ISO の時刻文字列、およびよくあるタイムスタンプ（10 桁の秒、13 桁のミリ秒、小数付きの秒）です。パースに失敗する、または min / max の外にあると、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。

`rule.dateTime()` は非推奨です。`rule.date()` に切り替えてください。任意 / 既定値は [共通チェーン](../chain)。独自形式の token は [Luxon のフォーマット表](https://moment.github.io/luxon/#/formatting?id=table-of-tokens) を見てください。

過去の時刻は予約できない例を、`src/schemas/booking.schema.ts` に書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const bookingBody = schema({
  at: rule.date().min(() => { // [!code highlight]
    return new Date();
  }),
});
```

- `{ at: '2027-06-01T10:00:00.000Z' }` またはミリ秒タイムスタンプ → `Date`
- `{ at: 'not-a-date' }`、または「いま」より前 → 422

## 独自のパース形式

形式を渡さないとき、文字列は ISO としてパースされます。クライアントが `2026/12/25` のような固定書き方を送るときは、Luxon の形式文字列をファクトリに渡します。複数の形式を同時に渡し、左から順に試せます。標準の ISO やタイムスタンプなら形式は不要です。例：`src/schemas/report-query.schema.ts`

```typescript
import { rule, schema } from '@aomex/common';

export const reportQuery = schema({
  day: rule.date('yyyy/MM/dd', 'yyyy-MM-dd'),
});
```

- `'2026/12/25'` または `'2026-12-25'` → `Date`
- `'25-12-2026'` → 422

「どの日か」だけを保存し、時刻を気にしないときは、業務とデータベースの型を揃え、既定の ISO パースが含意するタイムゾーンだけに頼らないでください。

## min(freshDate: () => Date, inclusive?: boolean)

最早時刻を制限します。**関数**を渡す必要があり、検証のたびに境界を取り直します。第二引数の既定は `true`（その時刻を含む）です。過去は予約できない、発効日が今日より前にならない、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.date().min(() => {
  return new Date();
});
```

`min(() => { return new Date(); })` と書いてください。`min(new Date())` にすると、境界がプロセス起動の瞬間で止まります。未来の予約時刻は通り、「いま」より前 → 422。

## max(freshDate: () => Date, inclusive?: boolean)

最遅時刻を制限します。こちらも関数を渡します。第二引数の既定は `true` です。未来は選べない、イベント終了から一年以内、といったときに使います。

```typescript
import { rule } from '@aomex/common';

rule.date().max(() => { // [!code focus:9]
  return new Date();
});

rule.date().max(() => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d;
});
```

上限以内なら通り、上限より後 → 422。

## parseFromTimestamp(is?: boolean)

タイムスタンプを `Date` にパースするかどうかです。**既定はすでに開いています。** 13 桁ミリ秒、14 桁のミリ秒付き秒、10 桁秒をサポートし、数値でも数字だけの文字列でも構いません。モバイルがミリ秒タイムスタンプだけを送るなら、既定のままにします。契約が ISO 文字列だけなら、パースを閉じます。

```typescript
import { rule } from '@aomex/common';

rule.date();
rule.date().parseFromTimestamp(false);
```

既定：`1711257956199` → `Date`。閉じたあと、同じタイムスタンプは失敗します。

数字だけのタイムスタンプフィールドは [int](./int) でも扱えます。文字列のまま、`Date` に変換しないときは [string](./string) を使います。
