---
outline: deep
---

# rule.tuple()

Проверяет **массивы с разным смыслом по позиции**: пара начало/конец, `[метка, нижняя граница]`, имя команды + вариативные аргументы — у каждого слота свой rule, длина по умолчанию фиксирована.

Однородные списки (id, теги) — [array](./array). Общие цепочки — в [Общие цепочки](../chain); ниже только **методы этого правила**.

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([ // [!code focus:3]
    rule.date(),
    rule.date(),
  ]),
});
// window выводится как [Date, Date]; меньше или больше элементов — ошибка
```

- Элементы проверяются **по индексу**; слотом может быть `rule.xxx()`, голая таблица полей `{ id: rule.int() }` или готовый [schema](../schema).
- Без `rest()` длина должна совпадать с числом слотов (`rule.tuple([])` принимает только `[]`).
- Сделать значение целиком опциональным — `.optional()` / `.default([...])`: действует на **весь кортеж**, а не на «пропущенный» слот.
- В OpenAPI — `prefixItems`; без `rest` будет `items: false` и `minItems` / `maxItems`.

### rest(validator)

**Когда использовать:** фиксированный префикс, затем ноль или больше хвостовых элементов по одному правилу (CLI argv, вариативные флаги).

```typescript
import { rule, schema } from '@aomex/common';

export const commandSchema = schema({
  argv: rule
    .tuple([rule.string()])
    .rest(rule.string()), // [!code highlight]
});
// Выводит [string, ...string[]]: имя команды обязательно, дальше любое число строк
```

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
// ['a', 1] и ['a', 1, true, false] проходят; нет префикса или плохой rest — ошибка

rule.tuple([rule.string()]).rest({ id: rule.int() });
// хвостовые элементы могут быть объектной формой
```

Повторный `rest()` **заменяет** предыдущее правило хвоста, а не наслаивает. Пустой префикс допустим: `rule.tuple([]).rest(rule.int())` — «любое число int».

Если опционален сам слот, ставьте `optional` на **правило этого слота**, например `rule.tuple([rule.string().optional(), rule.int()])` — разреженный массив без индекса 0 всё ещё может пройти.

Общие цепочки: [Общие цепочки](../chain); также [array](./array), [object](./object), [schema](../schema).
