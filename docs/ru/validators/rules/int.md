---
outline: deep
---

# rule.int()

Проверяет **целое число**: номер страницы, количество, автоинкрементный id, остаток на складе (в пределах безопасного integer).

Общая цепочка — в [общей цепочке](../chain); ниже только **методы этого правила**.

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
});
// ?page=2 → page равен 2; без page → 1
```

- После успеха тип — `number`, в рантайме целое (`Number.isInteger`).
- В query часто приходит строка `'2'`; без `strict` по умолчанию станет `2`.
- После `default(n)` при отсутствии поля тип остаётся `number`.

Значения больше `Number.MAX_SAFE_INTEGER` — [bigint](./bigint); суммы заказов и ставки не кладите в `int` и не в голый [number](./number) для дробей — см. [decimal](./decimal).

### min(n, inclusive?: boolean)

**Когда:** страница с 1, количество не меньше 1; `inclusive: false` — строго **больше** `n`.

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
rule.int().min(0, false); // должно быть > 0, сам 0 не проходит
```

### max(n, inclusive?: boolean)

**Когда:** потолок `pageSize`, лимит пакета id.

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).max(100).default(20);
```

Семантика как у [`number.min` / `number.max`](./number), плюс требование целого.

### strict(is?: boolean)

**Когда:** чистый JSON body уже с `number`; **в query обычно не включайте** — иначе `'1'` упадёт.

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
// '18' → ошибка; 18 → ok; 18.5 → ошибка
```

::: warning
`strict()` на query для пагинации — частая ловушка: строковые номера страниц не пройдут.
:::

Общая цепочка: [общая цепочка](../chain); [number](./number) (дроби), [bigint](./bigint) (очень большие целые), [decimal](./decimal) (деньги).