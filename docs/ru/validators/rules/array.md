---
outline: deep
---

# rule.array()

Список тегов, пачка ID, строки заказа — **однородный массив**: каждый элемент по одному правилу. `rule.array(правило элемента)` после успеха даёт массив, тип элемента следует правилу. При записи формы объекта это равно `rule.array(rule.object({ ... }))`.

`rule.array()` без правила элемента даёт `unknown[]` — обычно только если вы сами сузите тип позже. Массив фиксированной длины, где позиции значат разное, — [tuple](./tuple). Опциональность / default — [общие цепочки](../chain). Неверный элемент, неверная длина или дубликат при требовании уникальности на [теле запроса](/ru/web/body) обычно **422**.

Вставьте фрагмент в `src/schemas/batch.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const batchBody = schema({
  ids: rule.array(rule.int()).length({ min: 1, max: 100 }), // [!code highlight]
  tags: rule.array(rule.string()).length({ min: 1, max: 20 }),
});
```

- `{ ids: [1, 2], tags: ['a'] }` → `ids` это `number[]`, `tags` это `string[]`
- `{ ids: [] }`, больше 100 элементов или какой-то id не целое → 422

Когда в query «одно значение и несколько значений выглядят по-разному», см. `forceToArray` ниже.

## length(n | { min?, max? })

Ограничивает длину массива. `length(2)` — ровно 2 элемента; `length({ min: 1, max: 20 })` — минимум / максимум. Хотя бы один тег, за раз не больше 100 записей — для этого. Две позиции с одним смыслом (две числовые координаты) тоже можно `length(2)`; разный смысл — [tuple](./tuple).

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).length({ min: 1, max: 20 });
rule.array(rule.number()).length(2);
```

Длина вне диапазона → 422.

## unique()

Уникальность по **целому элементу**. Сравнение как у ключей `Set` / `Map`: `NaN` и `NaN` считаются одинаковыми, `+0` и `-0` — одинаковыми. Объекты сравниваются по ссылке: два одинаковых по содержимому, но разных объекта дубликатом не считаются. Строковые теги и числовые id не должны повторяться — для этого. OpenAPI получит `uniqueItems: true`.

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique();
```

`['a', 'a']` → 422. `['a', 'b']` проходит.

## unique(key)

Когда элементы — объекты, уникальность по одному **фиксированному ключу** объекта. Пути вроде `'a.b'` не поддерживаются. Такая запись **не** пишет `uniqueItems` в OpenAPI. Строки заказа уникальны по `sku`, участники — по `userId` — для этого.

```typescript
import { rule } from '@aomex/common';

rule.array({ sku: rule.string(), qty: rule.int() }).unique('sku');
```

Две строки с одним `sku` → 422.

## unique(fn)

Сначала из каждого элемента вынимается отпечаток, затем уникальность по отпечатку. Сравнение отпечатков тоже в семантике `Set`. В OpenAPI `uniqueItems` тоже не пишется. Теги без учёта регистра, уникальность по нормализованному полю — для этого.

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique((s) => {
  return s.toLowerCase();
});
```

`['Ada', 'ada']` → 422.

## forceToArray('separator', separator?)

Режет **строку** по разделителю в массив. Разделитель по умолчанию — запятая (пробелы по краям могут быть). Query вида `?tags=a,b,c` или `?ids=1,2,3` приходит одной строкой — для этого.

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('separator');
rule.array(rule.int()).forceToArray('separator', '|');
```

`'a,b,c'` → `['a', 'b', 'c']`. Если уже массив, проверка идёт как у массива.

## forceToArray('block')

Не-массив считается массивом **из одного элемента**. Одиночный выбор `?tag=news` приходит строкой `'news'`, множественный `?tag=news&tag=dev` — уже массив. Без обработки формы одного и нескольких значений разные, часто 422.

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('block');
```

`'news'` → `['news']`. Если уже `['news']`, массив остаётся. Когда в JSON body уже массив, `forceToArray` обычно не нужен.
