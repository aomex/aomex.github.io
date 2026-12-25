---
outline: deep
---

# rule.date()

預約時間、生日、報表起止、埋點時間戳，業務裡通常要的是 JavaScript 的 `Date`，而不是一段字串。`rule.date()` 過關後得到 `Date` 物件。

預設接受：已經是 `Date` 的值、ISO 時間字串、以及常見時間戳（10 位秒、13 位毫秒、帶小數的秒）。解析失敗或超出 min / max 時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。

`rule.dateTime()` 已不推薦，請改用 `rule.date()`。可選 / 預設值見 [通用鏈式](../chain)。自定義格式的 token 見 [Luxon 格式表](https://moment.github.io/luxon/#/formatting?id=table-of-tokens)。

不能約過去的預約，寫在 `src/schemas/booking.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const bookingBody = schema({
  at: rule.date().min(() => { // [!code highlight]
    return new Date();
  }),
});
```

- `{ at: '2027-06-01T10:00:00.000Z' }` 或毫秒時間戳 → `Date`
- `{ at: 'not-a-date' }` 或早於「現在」→ 422

## 自定義解析格式

不傳格式時，字串按 ISO 解析。客戶端傳來 `2026/12/25` 這類固定寫法時，把 Luxon 格式串傳給工廠。可以同時給多種格式，從左到右依次嘗試。標準 ISO 或時間戳不必傳格式。例如 `src/schemas/report-query.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const reportQuery = schema({
  day: rule.date('yyyy/MM/dd', 'yyyy-MM-dd'),
});
```

- `'2026/12/25'` 或 `'2026-12-25'` → `Date`
- `'25-12-2026'` → 422

只存「哪一天」、不關心時刻時，業務和資料庫型別要對齊，不要全靠預設 ISO 解析隱含時區。

## min(freshDate: () => Date, inclusive?: boolean)

限制最早時間。必須傳入**函式**，每次校驗時再取邊界。第二個引數預設 `true`（包含該時刻）。不能約過去、生效日不早於今天時用它。

```typescript
import { rule } from '@aomex/common';

rule.date().min(() => {
  return new Date();
});
```

請寫成 `min(() => { return new Date(); })`。不要寫成 `min(new Date())`：邊界會停在程序啟動那一刻。未來的預約時間通過；早於「現在」→ 422。

## max(freshDate: () => Date, inclusive?: boolean)

限制最晚時間。同樣傳入函式。第二個引數預設 `true`。不能選未來、活動結束一年內時用它。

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

上限之內通過；晚於上限 → 422。

## parseFromTimestamp(is?: boolean)

是否把時間戳解析成 `Date`。**預設已開啟。** 支援 13 位毫秒、14 位帶毫秒的秒、10 位秒；數字或純數字字串都可以。移動端只傳毫秒時間戳時保持預設即可。契約只要 ISO 字串時，關掉解析。

```typescript
import { rule } from '@aomex/common';

rule.date();
rule.date().parseFromTimestamp(false);
```

預設：`1711257956199` → `Date`。關掉之後，同樣的時間戳會失敗。

純數字時間戳欄位也可以用 [int](./int)；只要字串、不轉 `Date` 時用 [string](./string)。
