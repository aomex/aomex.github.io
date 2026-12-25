---
outline: deep
---

# rule.number()

Оценка, доля, координаты, процент выполнения — могут быть с дробью. `rule.number()` принимает **конечное число**: `Infinity`, `NaN` и не-число не пройдут. Строка `'3.5'` из query по умолчанию станет `3.5`. После успеха тип — number.

Суммы и курсы не стоит держать на обычном float — [decimal](./decimal). Нужны только целые — [int](./int). Опциональность / default — [общие цепочки](../chain). На [теле запроса](/ru/web/body) неверное значение обычно **422**.

Поле оценки пишите в `src/schemas/rating.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const ratingBody = schema({
  score: rule.number().min(0).max(5).precision(1),
});
```

- `{ score: 4.56 }` → сначала обработка до 1 знака, потом диапазон; часто получится `4.6`
- `{ score: 6 }` или `{ score: 'abc' }` → 422

## min(n, inclusive?: boolean)

Ограничивает минимум. Второй аргумент по умолчанию `true` (нижняя граница включена); `false` значит строго больше n. Вес и прогресс не могут быть отрицательными, коэффициент должен быть больше 0 — для этого.

```typescript
import { rule } from '@aomex/common';

rule.number().min(0);
rule.number().min(0, false);
```

При `min(0)` значение `0` проходит; при `min(0, false)` значение `0` → 422.

## max(n, inclusive?: boolean)

Ограничивает максимум. Второй аргумент по умолчанию `true`. Потолок пяти звёзд, доля не больше 1 — для этого.

```typescript
import { rule } from '@aomex/common';

rule.number().min(0).max(5);
```

`5` проходит; `5.1` → 422.

## precision(decimals: number)

Обрабатывает до указанного числа знаков: через `.toFixed()` срезает лишние, **затем** сравнивает с min / max. После успеха тип по-прежнему number, но в рантайме значение уже может быть округлено. Слайдер приносит длинную дробь, контракт — «не больше двух знаков» — для этого.

```typescript
import { rule } from '@aomex/common';

rule.number().precision(2);
rule.number().min(0).max(100).precision(1);
```

`4.56` при `precision(1)` часто становится `4.6`. Если нужны банковское округление или другие правила, делайте это в [transform](../chain) или в бизнесе. Точность бухгалтерии не держите на `number().precision(2)` — [decimal](./decimal).

## strict(is?: boolean)

После включения строка больше не превращается в число. JSON body уже гарантирует number — можно включить; query оставляйте мягким по умолчанию.

```typescript
import { rule } from '@aomex/common';

rule.number().strict();
```

`1.5` проходит; `'1.5'` → 422.
