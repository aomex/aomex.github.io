---
outline: deep
---

# rule.enum()

Направление сортировки, статус заказа, роль участника — значений всего несколько. `rule.enum()` ограничивает поле конечным набором. После успеха тип сужается до объединения литералов (например `'asc' | 'desc'`), в OpenAPI это будет `enum`.

Значение вне набора на [строке запроса](/ru/web/query) обычно **422**. Если допустимо ровно одно значение — [literal](./literal). Опциональность / default — [общие цепочки](../chain).

Сортировку списка пишите в `src/schemas/list-query.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  sort: rule.enum(['asc', 'desc']).default('desc'),
});
```

- `?sort=asc` → `'asc'`
- `sort` не передали → `'desc'`
- `?sort=hot` → 422

## Передать TypeScript enum напрямую

Если в бизнесе уже есть `enum`, массив копировать не нужно. Можно написать в `src/schemas/color.schema.ts`:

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

- `{ color: 'red' }` → проходит, тип `Color`, можно сравнивать с `Color.Red`
- `{ color: 'green' }` → 422

Числовой enum так же:

```typescript
import { rule } from '@aomex/common';

enum Status { // [!code focus:6]
  Off = 0,
  On = 1,
}

rule.enum(Status);
```

Если ключевого слова `enum` нет, а есть только объект констант, добавьте `as const`:

```typescript
import { rule } from '@aomex/common';

const Role = { Admin: 'admin', User: 'user' } as const;

rule.enum(Role);
```

Тогда тип — `'admin' | 'user'`. Значения объекта могут быть только string или number; булево перечисление пишите как `rule.enum([true, false])`.

## pick(...values или values[])

Только **оставляет** перечисленные значения и даёт новое правило enum. `optional` / `nullable` / `default` сохраняются. Админка видит все статусы, а публикация пользователем разрешает только `draft` и `published` — для этого.

```typescript
import { rule } from '@aomex/common';

const status = rule.enum(['draft', 'published', 'archived']);
status.pick('draft', 'published');
status.pick(['draft', 'published']);
```

Если передали TS enum, берите сами члены: `rule.enum(Color).pick(Color.Red, Color.Blue)`.

Если после `pick` набор пуст, на этапе конфигурации будет ошибка. Если раньше был `default('archived')`, а `pick` убрал `archived`, значение по умолчанию уже не в наборе — тоже ошибка конфигурации.

## omit(...values или values[])

**Убирает** перечисленные значения и даёт новое правило enum. При создании нельзя выбрать `archived`, в фильтре убрать внутренний статус — для этого.

```typescript
import { rule } from '@aomex/common';

rule.enum(['draft', 'published', 'archived']).omit('archived');
```

После удаления `'archived'` даст 422. Тоже следите, чтобы `default` остался в новом наборе.

## strict(is?: boolean)

По умолчанию `'1'` из query может стать числовым enum `1`, `'true'` — булевым `true`. Со strict такого преобразования нет. Числовой enum в JSON body уже number — можно включить; строки query обычно оставляют по умолчанию.

```typescript
import { rule } from '@aomex/common';

rule.enum([0, 1, 2]).strict();
```

- `1` → проходит
- `'1'` → 422
