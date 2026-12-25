---
outline: deep
---

# rule.email()

Аккаунт при регистрации, получатель уведомления, письмо-приглашение — значение поля должно быть строкой в форме email. `rule.email()` проверяет только формат: существует ли ящик и дойдёт ли письмо, не смотрит. После успеха тип — `string`. В OpenAPI поле обычно помечается `format: email`.

schema — [schema](../schema). Опциональность / default — [общие цепочки](../chain). После [тела запроса](/ru/web/body) неверный формат обычно даёт **422**.

«Должен быть email» — эта фабрика. Не собирайте регулярное выражение email через `rule.string().match(...)`.

Вставьте фрагмент в `src/schemas/register.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const registerBody = schema({
  email: rule.email(), // [!code highlight]
  password: rule.string().length({ min: 8 }),
});
```

- `{ email: 'ada@example.com' }` → проходит
- `{ email: 'ada@' }` или `'not-email'` → 422

Дойдёт ли письмо и нужен ли код подтверждения — в action / сервисном слое. Если логин может быть и email, и табельным номером, соберите [anyOf](./any-of).

## match(pattern: RegExp)

После того как формат email уже прошёл, накладывается ещё регулярное выражение. Корпоративная регистрация только с доменом компании, закрытая бета только с указанным суффиксом — для этого.

```typescript
import { rule } from '@aomex/common';

rule.email().match(/@acme\.com$/i);
```

- `'ada@acme.com'` → проходит, тип по-прежнему string
- `'ada@gmail.com'` → формат email проходит, но match нет → 422

Публичный свой метод у этого правила только `match()`. Пробелы и длину пишите в общей цепочке или в бизнесе.
