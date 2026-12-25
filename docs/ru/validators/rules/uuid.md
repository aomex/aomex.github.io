---
outline: deep
---

# rule.uuid()

Id ресурса в пути, `parentId`, `correlationId` события — во многих проектах это строка UUID с дефисами. `rule.uuid()` проверяет, что набор символов похож на UUID. Регистр обычно не мешает. После успеха тип — `string`.

Без версии принимаются обычные v1～v8. После указания версии остальные версии не пройдут. Неверный формат на [параметрах пути](/ru/web/params) обычно **422**. Сначала убедитесь, что «похоже на UUID»; если записи нет — уже 404.

schema — [schema](../schema). Опциональность / default — [общие цепочки](../chain). Автоинкрементный числовой id — [int](./int); ULID — [ulid](./ulid).

params карточки пользователя пишите в `src/schemas/user-params.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const userParams = schema({
  id: rule.uuid('v4'),
});
```

- `/users/550e8400-e29b-41d4-a716-446655440000` (v4) → проходит
- `/users/123` или вы ограничили v4, а пришёл v1 → 422

## Параметр фабрики: версия

Версию выбирают только в фабрике, цепочки вроде `.v4()` нет.

| Запись | Когда использовать |
| --- | --- |
| `rule.uuid()` | Версия не важна, нужен любой UUID |
| `rule.uuid('v4')` | Ваши id всегда v4 |
| `rule.uuid(['v4', 'v7'])` | Разрешены несколько версий |

```typescript
import { rule } from '@aomex/common';

rule.uuid();
rule.uuid('v4');
rule.uuid(['v4', 'v7']);
```

## match(pattern: RegExp)

После того как UUID уже законен, накладывается ещё регулярное выражение. Большинство проектов кладут бизнес-префикс в отдельное поле, этот шаг нужен редко.

```typescript
import { rule } from '@aomex/common';

rule.uuid('v4').match(/^550e8400-/);
```

UUID проходит, но регулярное выражение нет → 422.
