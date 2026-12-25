---
outline: deep
---

# rule.string()

Ник, заголовок, поисковая строка, заметка — по сути кусок текста. `rule.string()` требует, чтобы поле было строкой; после успеха тип — `string`. По умолчанию пустая строка `''` считается «не передали»: если поле обязательное, `''` не пройдёт.

Запись schema (таблицы полей) — [schema](../schema). Опциональность и default — [общие цепочки](../chain). Как повесить на маршрут — [тело запроса](/ru/web/body) или [строка запроса](/ru/web/query); при ошибке проверки маршрут обычно отвечает **422**.

Вставьте этот фрагмент в `src/schemas/profile.schema.ts` (если файла нет — создайте):

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  displayName: rule.string().trim().length({ min: 1, max: 32 }), // [!code highlight]
  bio: rule.string().trim().optional(),
});
```

- `{ displayName: '  Ada  ' }` → `displayName` станет `'Ada'` (сначала снимаются пробелы по краям, потом считается длина)
- `{ displayName: '' }` или больше 32 символов → 422
- `bio` не передали или передали `''` → `undefined` (`optional()` считает пустую строку отсутствием)

Email, ссылка и UUID — отдельные фабрики, см. конец страницы. Ниже только методы самой string.

## trim(is?: boolean)

Снимает пробелы по краям, затем идут проверки длины и регулярного выражения. Формы, вставка и метод ввода часто приносят пробелы; без trim `' Ada'` и `'Ada'` выглядят похоже, а поиск в базе не совпадёт.

```typescript
import { rule } from '@aomex/common';

rule.string().trim();
rule.string().trim().length({ min: 1, max: 32 });
```

По умолчанию пробелы **не** снимаются. Если края нужно сохранить — не вызывайте; если уже включили и хотите выключить — `trim(false)`.

## length(n | { min?, max? })

Ограничивает длину. `length(6)` — ровно 6 символов; `length({ min: 8, max: 128 })` — минимум 8, максимум 128. Длина считается как JavaScript `.length` (кодовые единицы UTF-16).

Фиксированная длина кода, минимальная длина пароля, верхняя граница заметки — для этого.

```typescript
import { rule } from '@aomex/common';

rule.string().length(6);
rule.string().length({ min: 8, max: 128 });
```

Вместе с `trim()` длина считается **после** trim. Слишком коротко или слишком длинно → 422.

## match(pattern: RegExp)

Требует, чтобы строка совпала с вашим регулярным выражением. Имя только с буквы, фиксированный формат пригласительного кода — для этого.

```typescript
import { rule } from '@aomex/common';

rule.string().trim().match(/^[a-z][a-z0-9_]{2,31}$/i);
```

- `'ada_01'` → проходит
- `'Ada!'` → 422

«Должен быть email» — [rule.email()](./email), «должна быть ссылка» — [rule.url()](./url). Своё регулярное выражение часто даёт неточный format в OpenAPI.

## allowEmptyString()

По умолчанию `''` считается отсутствием. С `allowEmptyString()` пустая строка — законный string и остаётся как есть.

Когда поиск очистили, но всё равно отправили `q=`, заметка может явно хранить пустую строку, у контролируемого компонента фронта `value=""` — нужен этот шаг.

```typescript
import { rule } from '@aomex/common';

rule.string().allowEmptyString().default('');
```

- передали `''` → `''`
- без `allowEmptyString()`, но с `optional()`, `''` часто станет `undefined`

Если поле можно не передавать и при этом пустая строка должна быть законным значением, вызовите `allowEmptyString()`.

Отдельные формы: [email](./email) · [url](./url) · [uuid](./uuid) · [ulid](./ulid) · [ip](./ip) · [hash](./hash).
