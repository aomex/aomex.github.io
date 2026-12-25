---
outline: deep
---

# rule.boolean()

Опубликовано ли, избранное ли, `isAdmin` в JSON — переключатели. `rule.boolean()` приводит вход к `true` или `false`.

По умолчанию истинными считаются: `1`, `'1'`, `true`, `'true'`. Ложными: `0`, `'0'`, `false`, `'false'`. Другие значения на [строке запроса](/ru/web/query) обычно дают **422**. У этого правила нет `strict()`: строгость задаётся только списками истинных и ложных значений. Опциональность / default — [общие цепочки](../chain).

Три состояния (не выбрано / да / нет) не стоит пихать в boolean: «не выбрано» — [optional](../chain), либо [enum](./enum).

Фильтр списка пишите в `src/schemas/list-query.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  published: rule.boolean().default(false),
});
```

- `GET /posts?published=1` → проходит, получается `true`
- `published` не передали → `false`
- `?published=yes` (в списке по умолчанию нет) → 422

## setTruthyValues(values)

**Заменяет** список истинных значений по умолчанию, а не дописывает. После этого `true` дадут только значения из списка. Старая система или HTML-форма шлёт `yes` / `on` / `Y` — тогда меняйте.

```typescript
import { rule } from '@aomex/common';

rule.boolean().setTruthyValues(['yes', 'on', 'Y', 1, true]);
```

После замены `'true'` по умолчанию может больше не считаться true. Если ложную сторону тоже нужно признавать, одновременно поменяйте `setFalsyValues`.

## setFalsyValues(values)

**Заменяет** список ложных значений по умолчанию. Используется в паре с истинным списком, когда выключение приходит как `no` / `off`.

```typescript
import { rule } from '@aomex/common';

rule
  .boolean()
  .setTruthyValues(['yes', 'on', 1, true])
  .setFalsyValues(['no', 'off', 0, false]); // [!code highlight]
```

- `'on'` → `true`
- `'off'` → `false`
- `'maybe'` → 422

Если поменять только истинные и забыть ложные, получится «включить можно, выключить нельзя».
