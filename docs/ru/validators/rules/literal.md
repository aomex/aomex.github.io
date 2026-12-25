---
outline: deep
---

# rule.literal()

`event` у Webhook, `type` в дискриминированном объединении, `action: 'ping'` у health-check — поле должно **точно равняться** одному значению. `rule.literal(...)` после успеха сужает тип до самого литерала (например `'ping'`).

Это правило **не преобразует тип**: `'1'` и `1` — разные значения. Неравенство на [теле запроса](/ru/web/body) обычно **422**.

Можно передать string, number, boolean или `null`. `NaN` и `Infinity` литералом быть не могут. Своих цепочек нет; опциональность / default — [общие цепочки](../chain). Несколько допустимых значений — [enum](./enum).

Вставьте фрагмент в `src/schemas/ping.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const pingBody = schema({
  action: rule.literal('ping'),
});
```

- `{ action: 'ping' }` → проходит, тип `'ping'`
- `{ action: 'pong' }` или `{ action: 1 }` → 422

Другие записи:

```typescript
import { rule } from '@aomex/common';

rule.literal('ok');
rule.literal(1);
rule.literal(true);
rule.literal(null);
```

- при `rule.literal(1)` JSON-число `1` проходит, строка `'1'` нет
- при `rule.literal(null)` значение поля должно быть `null`
- при `rule.literal('')` пустая строка — законное значение

В query почти всё строки. Числовой литерал лучше держать в JSON body. Если в query всё же нужно число, можно взять преобразование enum по умолчанию [enum](./enum) или сначала [int](./int).

Разные формы объекта по `type` — [oneOf](./one-of).
