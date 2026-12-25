---
outline: deep
---

# Список валидаторов

`rule.xxx()` — фабрика «какой формы должно быть поле». `rule.email()` значит, что поле — email; `rule.int()` — целое число. Эта страница помогает найти нужную фабрику по задаче; после выбора откройте отдельную страницу и посмотрите методы самой фабрики (например `trim` у строки, `min` у целого).

Почти все фабрики можно дальше вешать на [общие цепочки](./chain): `optional()`, `default()`, `refine()`, `transform()`. Совмещаются ли свои методы и общая цепочка, смотрите по подсказкам редактора. Откуда импортировать `rule` и как впервые проверить значение — на странице [валидаторы](./).

```typescript
import { rule, schema } from '@aomex/common';

export const task = schema({
  email: rule.email(),
  page: rule.int().min(1).default(1),
  avatar: rule.file(),
});
```

Эти три поля закрывают большую часть повседневных задач: идентификатор-email, целое для пагинации, загруженный файл. Остальное — по таблице задач ниже.

- `rule.file()` регистрируется только в проектах с `@aomex/web`. У чистого Console-входа этой фабрики обычно нет. Загрузка файлов — [загрузка файлов](/ru/web/attach).
- После комбинаторов (`oneOf`, `array`, `tuple`…) тип становится вложенным объектом, кортежем или объединением — см. отдельные страницы.
- Когда готовой фабрики нет, см. [пользовательский валидатор](/ru/advanced/validator). Публичный API не стоит целиком писать через `rule.any()`.

Для пагинации часто пишут `default(1)`; для PATCH часто `optional()` на поле или [partial](./schema) у schema.

## Сначала собрать рабочую таблицу полей

Сложите частые фабрики в schema, чтобы маршруты могли её переиспользовать. Создайте `src/schemas/signup.schema.ts`:

```typescript
// src/schemas/signup.schema.ts
import { rule, schema, type Validator } from '@aomex/common';

export const signupSchema = schema({ // [!code focus:6]
  email: rule.email(),
  password: rule.string().length({ min: 8, max: 128 }),
  age: rule.int().min(0).max(150).optional(),
  role: rule.enum(['member', 'admin']).default('member'),
});

export type Signup = Validator.Infer<typeof signupSchema>;
```

`Validator.Infer<typeof signupSchema>` — тип объекта после проверки. `email` — `string`, `age` — `number | undefined`, у `role` значение есть всегда (если не передали, будет `'member'`).

Проверьте в скрипте. Создайте `src/scripts/check-signup.ts`:

```typescript
import { validate } from '@aomex/common';
import { signupSchema } from '@/schemas/signup.schema';

const data = await validate( // [!code highlight]
  {
    email: 'ada@example.com',
    password: 'correct-horse',
  },
  signupSchema,
);

console.log(data);
```

В корне проекта выполните:

```bash
node --import tsx/esm src/scripts/check-signup.ts
```

При успехе в терминале будет `role: 'member'`: вы не передали `role`, подставилось значение по умолчанию. Полный скрипт — на странице [ручная валидация](./validate).

Email можно отсечь и через `rule.string().match(...)`, но у отдельной `rule.email()` точнее текст ошибки и OpenAPI. Когда id ресурса должен быть UUID, не оставляйте голый `rule.string()` — нужен `rule.uuid()`.

## Найти фабрику по задаче

| Что нужно | Сначала сюда |
| --- | --- |
| Имя пользователя, заметка, поисковая строка | [`rule.string()`](./rules/string) |
| Пагинация, количество, автоинкрементный id | [`rule.int()`](./rules/int) |
| Сумма, коэффициент (дробь) | [`rule.decimal()`](./rules/decimal) или [`rule.number()`](./rules/number) |
| Переключатель, согласие с правилами | [`rule.boolean()`](./rules/boolean) |
| Email при регистрации, логин | [`rule.email()`](./rules/email) |
| Callback URL, ссылка перехода | [`rule.url()`](./rules/url) |
| Id ресурса (UUID / ULID) | [`rule.uuid()`](./rules/uuid) · [`rule.ulid()`](./rules/ulid) |
| Время начала, слот записи | [`rule.date()`](./rules/date) |
| Фиксированный набор (роль, статус) | [`rule.enum()`](./rules/enum) · [`rule.literal()`](./rules/literal) |
| Вложенный объект в JSON body | [`rule.object()`](./rules/object) или литерал таблицы полей |
| Список тегов, пачка id | [`rule.array()`](./rules/array) |
| Массив с разным смыслом позиций (пара начало–конец, argv) | [`rule.tuple()`](./rules/tuple) |
| Мешок настроек с динамическими ключами | [`rule.record()`](./rules/record) |
| Способ оплаты / несколько форм Webhook | [`rule.oneOf()`](./rules/one-of) · [`rule.anyOf()`](./rules/any-of) |
| Аватар, вложение multipart | [`rule.file()`](./rules/file) + [загрузка файлов](/ru/web/attach) |
| Большие целые, хеш-строка, IP | [`rule.bigint()`](./rules/bigint) · [`rule.hash()`](./rules/hash) · [`rule.ip()`](./rules/ip) |
| Buffer / Uint8Array / поток | [`rule.buffer()`](./rules/buffer) · [`rule.uint8array()`](./rules/uint8array) · [`rule.stream()`](./rules/stream) |
| Пока совсем не ограничивать (переход) | [`rule.any()`](./rules/any) |

Если сумма и баланс чувствительны к точности, берите `rule.decimal()`. Для обычного счёта и пагинации достаточно `rule.int()`.

## Несколько примеров, где легко ошибиться выбором

Целое для пагинации. В query часто приходит строка `'2'`; по умолчанию она станет числом:

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
```

Переключатель. В формах часто `'true'` / `'1'`; `rule.boolean()` по умолчанию приводит их к логическому значению:

```typescript
import { rule } from '@aomex/common';

rule.boolean().default(false);
```

Вложенный профиль. В таблице полей можно писать голый объект — эффект тот же, что у ещё одного `rule.object(...)`:

```typescript
import { rule, schema } from '@aomex/common';

export const profileSchema = schema({
  name: rule.string().trim().length({ min: 1 }),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
    city: rule.string().optional(),
  },
});
```

Список тегов:

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string().trim());
```

Ровно один вариант (например id может быть числом или строкой UUID) — [oneOf](./rules/one-of):

```typescript
import { rule } from '@aomex/common';

rule.oneOf([rule.int(), rule.uuid()]);
```

Если на одном интерфейсе везде `rule.any()`, это годится только для временной стыковки. После проверки тип почти не помогает, OpenAPI тоже не описывает контракт.

## Группы фабрик (для справки)

**Текст и числа:** [string](./rules/string) · [number](./rules/number) · [int](./rules/int) · [bigint](./rules/bigint) · [decimal](./rules/decimal) · [boolean](./rules/boolean)

**Время и идентификаторы:** [date](./rules/date) · [email](./rules/email) · [url](./rules/url) · [uuid](./rules/uuid) · [ulid](./rules/ulid) · [ip](./rules/ip) · [hash](./rules/hash)

**Перечисления и литералы:** [enum](./rules/enum) · [literal](./rules/literal)

**Структура:** [object](./rules/object) · [record](./rules/record) · [array](./rules/array) · [tuple](./rules/tuple) · [buffer](./rules/buffer) · [uint8array](./rules/uint8array) · [stream](./rules/stream)

**Комбинаторы:** [oneOf](./rules/one-of) · [anyOf](./rules/any-of) · [allOf](./rules/all-of) · [any](./rules/any)

**Web:** [file](./rules/file)
