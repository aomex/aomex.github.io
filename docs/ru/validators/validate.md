---
outline: deep
---

# Ручная валидация

`validate` берёт ещё недоверенные данные, сверяет с правилами и при успехе возвращает суженное значение. Внутри Web `body()` / `query()` та же проверка. На этой странице — как вызывать её самим: в скрипте, тесте или своём middleware.

Правило может быть одним полем, таблицей полей или [schema](./schema). В проекте должен быть установлен `@aomex/common`. Если вы ещё не делали первую проверку, сначала откройте [валидаторы](./).

## Ошибка — сразу стоп

Создайте `src/scripts/validate-user.ts`. Допустим, уже есть `src/schemas/user.schema.ts` (если нет — сначала соберите её по [schema](./schema) или запишите правила прямо таблицей полей):

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, userSchema); // [!code highlight]
console.log(user);
```

Если файла schema пока нет, правила можно передать вторым аргументом:

```typescript
import { rule, validate } from '@aomex/common';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, {
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
});

console.log(user);
```

В **корне проекта** выполните:

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

При успехе терминал печатает проверенный объект. Тип `user` — `Validator.Infer<typeof userSchema>` (или вывод из таблицы полей), а не широкий входной тип.

`validate` возвращает Promise; если забыть `await`, Promise уйдёт в результат как есть.

По умолчанию ошибка бросается (`throwOnError: true`). Её можно поймать через `ValidateDeniedError` и прочитать все причины:

```typescript
import { validate, ValidateDeniedError } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try { // [!code focus:10]
  await validate({ name: '', email: 'not-email' }, userSchema);
} catch (error) {
  if (error instanceof ValidateDeniedError) {
    console.error(error.message);
    console.error(error.getValidateErrors());
  } else {
    throw error;
  }
}
```

Снова запустите ту же команду. В терминале будет текст ошибки; `getValidateErrors()` даёт массив строк.

На маршруте `mount: [body(userSchema)]` тоже работает как «не прошло — прервать», только ошибка превращается в HTTP **422**.

`validate` проверяет только форму. Склад, права и повторная регистрация остаются в service / action.

## Собрать все ошибки за один раз

Форме админки часто нужно показать все красные подписи сразу. Тогда передайте `{ throwOnError: false }`. Возвращается `{ data, errors }`:

- успех: `errors === null`, `data` — проверенное значение
- отказ: `data === null`, `errors` — `string[]`

Отказ проверяйте по `errors === null`. Не опирайтесь на `data === null`: если поле открыло `nullable()`, законный результат сам может быть `null`.

Замените скрипт на:

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' }; // [!code --]
const input = { name: '', email: 'not-email' }; // [!code ++]

const user = await validate(input, userSchema); // [!code --]
console.log(user); // [!code --]
const result = await validate(input, userSchema, { throwOnError: false }); // [!code ++]

if (result.errors === null) { // [!code ++]
  console.log('прошло', result.data); // [!code ++]
} else { // [!code ++]
  console.log('не прошло', result.errors); // [!code ++]
} // [!code ++]
```

Снова выполните:

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

Если имя пустое и email неверного формата, в `errors` будет больше одной причины (сколько именно — зависит от правил). Верните корректный вход — должна сработать ветка «прошло».

## Собрать текст при броске

При ошибке по умолчанию сообщение — первая причина. Если перед броском нужно склеить все причины в одну фразу, передайте `errorFormatter`. Он работает только когда `throwOnError` равен `true` (значение по умолчанию).

```typescript
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try {
  await validate({ name: '', email: 'not-email' }, userSchema, {
    errorFormatter: (errors) => { // [!code highlight]
      return errors.join('; ');
    },
  });
} catch (error) {
  console.error(error);
}
```

Тогда `error.message` будет одной фразой из нескольких причин, склеенных точкой с запятой. Если форме нужен массив, по-прежнему используйте `throwOnError: false` из предыдущего раздела.

Если при `throwOnError: false` ещё написать `errorFormatter`, путь сбора ошибок этот форматтер не вызовет. Когда нужно своё содержимое массива, обрабатывайте возвращённый `errors` сами.

## Какой из трёх вариантов выбрать

| Запись | Когда использовать |
| --- | --- |
| `await validate(input, schema)` | Скрипт, тест, middleware: ошибка — сразу стоп |
| `validate(input, schema, { throwOnError: false })` | Форме нужно показать все ошибки сразу |
| `validate(..., { errorFormatter })` | По-прежнему бросать, но в сообщении должны быть все причины |

Для HTTP-входа используйте `body` / `query` / `params`. Перед чтением конфига, запуском cron и в тестах при подготовке данных — `validate`. Правила держите в `src/schemas/`: одна schema и для маршрута, и для `validate`, правила живут в одном месте.

Если в Web API везде вручную писать `validate` и самим `throw(422)`, типы и OpenAPI легко разъедутся. Где можно повесить middleware — вешайте. JSON-конверт после броска — [формат ошибок](/ru/web/errors). Опциональность и значения по умолчанию на полях — [общие цепочки](./chain).
