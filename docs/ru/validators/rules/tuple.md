---
outline: deep
---

# rule.tuple()

Пара начало–конец, `[тег, нижняя граница]`, имя команды и дальше переменные аргументы: у массива **позиции могут значить разное**. `rule.tuple([правило, правило, ...])` проверяет по позиции. Без `rest()` длина должна точно совпасть с числом объявленных позиций. После успеха тип — кортеж, например `[Date, Date]`.

Однородный список (пачка id, пачка тегов) — [array](./array). Неверная длина или тип на какой-то позиции на [теле запроса](/ru/web/body) обычно **422**.

Опциональность / default — [общие цепочки](../chain); они действуют на **весь кортеж** и не позволяют пропустить среднюю позицию. Если опциональна сама позиция, пишите `optional()` на правиле этой позиции.

Элемент может быть `rule.xxx()`, голой таблицей полей `{ id: rule.int() }` или готовой [schema](../schema). Пустой `rule.tuple([])` принимает только `[]`.

Время начала и конца пишите в `src/schemas/window.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([ // [!code focus:4]
    rule.date(),
    rule.date(),
  ]),
});
```

- `{ name: 'sale', window: ['2026-12-25T00:00:00.000Z', '2026-12-26T00:00:00.000Z'] }` → `window` это `[Date, Date]`
- не хватает позиции, лишняя позиция или какая-то не дата → 422

Когда одну позицию можно пропустить:

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string().optional(), rule.int()]);
```

Если в разреженном массиве нет позиции 0, она обрабатывается как optional; позиция 1 всё равно должна быть целым.

## rest(validator)

После фиксированного префикса ещё **ноль или больше** хвостовых элементов, все по одному правилу. Повторный `rest()` **заменяет** предыдущее правило хвоста. argv CLI (сначала имя команды, дальше сколько угодно аргументов), первые позиции фиксированы, дальше пачка флагов одного типа — для этого. Правило команды можно положить в `src/schemas/command.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const commandBody = schema({
  argv: rule.tuple([rule.string()]).rest(rule.string()),
});
```

Тогда тип `argv` — `[string, ...string[]]`: имя команды обязательно, дальше сколько угодно строк.

- `['deploy']` или `['deploy', '--force', 'prod']` → проходит
- `[]` (нет имени команды) или хвост не строка → 422

Другие записи:

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
rule.tuple([rule.string()]).rest({ id: rule.int() });
rule.tuple([]).rest(rule.int());
```

- первая строка: и `['a', 1]`, и `['a', 1, true, false]` проходят
- вторая строка: хвост может быть и формой объекта
- третья строка: пустой префикс, это «сколько угодно int»
