---
outline: deep
---

# rule.object()

`profile` в body, вложенные настройки, уже готовая [schema](../schema) внутри большей формы — именованный JSON-объект. `rule.object({ таблица полей })` проверяет объявленные ключи. После успеха получается объект.

По умолчанию белый список: поля, которые вы не объявили, отбрасываются, запрос всё равно считается успешным. Лишние поля клиента по умолчанию тихо пропадают. Если бизнесу нужно видеть лишние ключи, используйте `additional()` ниже. Неверная форма поля на [теле запроса](/ru/web/body) обычно **422**.

Когда имена ключей заранее неизвестны, а тип значений один — лучше [record](./record). Опциональность / default — [общие цепочки](../chain).

Вложенность можно писать и голым объектом `{ bio: rule.string().optional() }` — эффект тот же, что у ещё одного `rule.object(...)`. Можно передать уже готовую schema: `rule.object(userSchema)`.

Вставьте фрагмент в `src/schemas/user.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const userBody = schema({
  id: rule.int(),
  profile: rule.object({ // [!code highlight]
    bio: rule.string().optional(),
  }),
});
```

- `{ id: 1, profile: { bio: 'hi' } }` → проходит, тип `profile` — `{ bio?: string }`
- `{ id: 1, profile: { bio: 'hi', extra: true } }` → всё ещё проходит, но `extra` отбросится
- `{ id: 1, profile: 'hi' }` → 422 (в не-strict режиме корректная JSON-строка объекта сначала parse, см. `parseFromString`)

`rule.object()` без таблицы полей требует только «это объект», ключи остаются как есть, тип широкий. Для обычной вложенности пишите таблицу полей.

## additional()

Сохраняет **все** ключи, которых нет в таблице полей; значения остаются как есть. Webhook проксируется как есть, лишние ключи прокси тоже нужно сохранить — для этого. Где можно белый список — лучше белый список.

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional();
```

У `{ id: 1, traceId: 'x' }` оба ключа на месте. После успеха тип расширяется, лишние ключи — `unknown`.

## additional({ key?, value? })

Оставляет лишние ключи по правилам. Можно ограничить только имя ключа, только тип значения или оба сразу. Оставить ключи с префиксом `meta_` / `ext_`, лишние значения должны быть string — для этого.

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional({ key: /^(meta|ext)_/ });
rule.object().additional({ value: rule.string() });
rule.object({ id: rule.int() }).additional({ value: rule.number() });
```

- `additional({ key: /^(meta|ext)_/ })`: `meta_source` остаётся, `foo` отбрасывается
- если значение лишнего ключа не прошло правило `value`, ключа в результате не будет (вся проверка из-за этого не падает)
- если фиксированных полей нет и у каждого значения одно правило, прямее [rule.record()](./record)

## parseFromString(is?: boolean)

Пытается через `JSON.parse` превратить строку в объект. В не-strict режиме этот шаг **по умолчанию включён**. Форма или query кладут JSON в одну строку (например `filter={"status":"on"}`) — для этого.

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).parseFromString();
```

`'{"id":1}'` → `{ id: 1 }`. JSON битый или parse дал не объект → 422. `parseFromString(false)` выключает.

## strict(is?: boolean)

После включения объект **не** разбирается из строки автоматически, пока вы снова не вызовете `parseFromString(true)`. JSON body уже объект, и вы не хотите, чтобы обычная строка ошибочно считалась JSON — для этого.

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

Настоящий `{ id: 1 }` проходит; строка `'{"id":1}'` → 422.
