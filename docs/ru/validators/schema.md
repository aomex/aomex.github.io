---
outline: deep
---

# schema

Одни и те же поля (пользователь, заказ, пагинация) часто снова появляются в регистрации, логине, PATCH и тестах. `schema` собирает их в переиспользуемый блок; принято класть его в `src/schemas/xxx.schema.ts`. На маршруте пишете `body(schema)` / `query(schema)`, в тестах — `validate(input, schema)`, правила и тип `Validator.Infer` живут в одном месте.

Как писать отдельный `rule.xxx()`, см. [валидаторы](./). `optional` / `default` на полях по-прежнему из [общих цепочек](./chain); эта страница про методы самой schema.

## Сначала собрать schema пользователя

Создайте `src/schemas/user.schema.ts`:

```typescript
// src/schemas/user.schema.ts
import { schema, rule, type Validator } from '@aomex/common';

export const userSchema = schema({ // [!code focus:6]
  id: rule.int(),
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
  password: rule.string().length({ min: 8 }),
});

export type User = Validator.Infer<typeof userSchema>;
```

Аргумент `schema({ ... })` — таблица полей. Вложенный голый объект тоже попадёт внутрь, как будто внутри снова `rule.object(...)`:

```typescript
import { schema, rule } from '@aomex/common';

export const userWithProfileSchema = schema({
  name: rule.string(),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
  },
});
```

`Validator.Infer<typeof userSchema>` — тип объекта после проверки. Когда маршрут повесил ту же schema, `ctx.body` должен совпасть с этим типом.

Проверьте скриптом. Создайте `src/scripts/check-user-schema.ts` (полный вариант — на странице [ручная валидация](./validate)):

```typescript
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const user = await validate(
  {
    id: 1,
    name: ' Ada ',
    email: 'ada@example.com',
    password: 'correct-horse',
  },
  userSchema,
);

console.log(user);
```

В корне проекта выполните:

```bash
node --import tsx/esm src/scripts/check-user-schema.ts
```

При успехе `name` будет `'Ada'` без пробелов.

## Повесить на регистрацию

При регистрации клиент не должен передавать первичный ключ `id`. Сначала `omit('id')`, затем повесьте на `body()`. Откройте или создайте `src/routers/users.router.ts`:

```typescript
// src/routers/users.router.ts
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.post('/register', {
  mount: [body(userSchema.omit('id'))], // [!code highlight]
  action: async (ctx) => {
    ctx.send(201, {
      name: ctx.body.name,
      email: ctx.body.email,
    });
  },
});
```

После старта сервиса:

```bash
curl -i -X POST http://localhost:3000/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","password":"correct-horse"}'
```

При успехе статус **201**. Если нет `email` или пароль слишком короткий — **422**.

Если регистрация сразу пишет `body(userSchema)`, клиент обязан передать `id`, либо вы снова отбросите его в бизнесе — контракт и реализация легко разъедутся. Для создания выведите отдельную форму.

На Web-маршрутах, где можно повесить `body` / `query`, вешайте middleware. Язык сообщений следует `language` приложения: [Web](/ru/web/#language) · [Console](/ru/console/#language).

## Методы schema

`pick` / `omit` / `extend` / `partial` / `required` дают **новую** schema, исходная не меняется. Имя компонента OpenAPI тоже не переезжает в производную форму; чтобы попасть в библиотеку компонентов, каждой форме снова нужен `asName(...)`.

| Метод | Когда использовать |
| --- | --- |
| `schema({ ... })` | Впервые собрать поля в блок |
| `asName('User')` | В OpenAPI `components.schemas` нужен `$ref` |
| `pick('email', 'password')` | Логину достаточно двух полей |
| `omit('password')` | Внешний профиль, при регистрации нельзя передать `id` |
| `extend({ nickname: rule.string() })` / `extend(otherSchema)` | Добавить поля к уже существующей форме |
| `extend('name', (v) => { return v.trim(); })` | Изменить цепочку существующего поля (trim, optional, другой валидатор) |
| `partial()` / `partial('name')` | PATCH, черновики |
| `required()` / `required('name')` | Черновик становится финальной отправкой |

Ключи можно передавать по одному или массивом: `pick('id', 'name')` и `pick(['id', 'name'])` эквивалентны. `omit` / `partial` / `required` тоже принимают оба вида.

### asName(name)

Даёт этой schema имя компонента OpenAPI. Без вызова генератор часто разворачивает форму по содержимому. Имя не передаётся в результаты последующих `pick` / `omit` / `extend` / `partial` / `required`.

Замените `src/schemas/user.schema.ts` на:

```typescript
// src/schemas/user.schema.ts
import { schema, rule, type Validator } from '@aomex/common';

export const userSchema = schema({
  id: rule.int(),
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
  password: rule.string().length({ min: 8 }),
}); // [!code --]
}).asName('User'); // [!code ++]

export const publicUserSchema = userSchema.omit('password').asName('PublicUser'); // [!code ++]

export type User = Validator.Infer<typeof userSchema>;
```

После генерации OpenAPI (см. [генерация OpenAPI](/ru/openapi/)) в документе должны появиться компоненты `User` и `PublicUser`. Если имя дали только `userSchema`, а производной форме — нет, `PublicUser` сам не появится.

### pick / omit

`pick` оставляет только названные поля; `omit` убирает названные поля.

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('email', 'password');
userSchema.omit('password');
```

Маршрут логина можно повесить так:

```typescript
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.post('/login', { // [!code focus:8]
  mount: [body(userSchema.pick('email', 'password'))],
  action: async (ctx) => {
    ctx.send({
      email: ctx.body.email,
    });
  },
});
```

Тогда в `ctx.body` будут только `email` и `password`.

### extend

Добавить или перезаписать поля на существующей schema. При совпадении имени побеждает новый аргумент. Можно передать таблицу полей, другую schema или «имя поля + колбэк», чтобы переписать уже существующее поле.

Сначала добавьте поле. Создайте `src/schemas/account.schema.ts`:

```typescript
// src/schemas/account.schema.ts
import { schema, rule } from '@aomex/common';

export const accountSchema = schema({
  email: rule.email(),
  password: rule.string().length({ min: 8, max: 128 }),
}).asName('Account');

export const registerSchema = accountSchema.extend({
  nickname: rule.string().trim().length({ min: 1, max: 32 }), // [!code highlight]
});
```

Передать другую schema:

```typescript
import { schema, rule } from '@aomex/common';
import { accountSchema } from '@/schemas/account.schema';

const profileSchema = schema({ // [!code focus:5]
  nickname: rule.string().trim().length({ min: 1, max: 32 }),
});

export const registerSchema = accountSchema.extend(profileSchema);
```

Если у существующего поля нужно только добавить `trim`, сделать его `optional` или целиком заменить валидатор, используйте имя поля и колбэк. Аргумент колбэка — прежний валидатор этого поля, возвращаемое значение задаёт новый тип:

```typescript
import { userSchema } from '@/schemas/user.schema';

export const trimmedUserSchema = userSchema.extend('name', (v) => { // [!code highlight]
  return v.trim();
});

export const softNameSchema = userSchema.extend('name', (v) => {
  return v.optional();
});
```

Можно отображать только ключи, которые уже есть в schema; колбэк должен вернуть валидатор. Если после правки форма должна попасть в компоненты OpenAPI, снова вызовите `asName(...)`.

### partial / required

`partial()` делает поля опциональными — это удобно для PATCH: ключ, который не передали, в результате будет `undefined`, в бизнесе его можно пропустить. Без аргументов — все поля; можно назвать только несколько.

`required()` — обратная операция. Если у поля уже есть `default`, после ужесточения пропуск по-прежнему идёт в значение по умолчанию. Поля с `transform` тоже можно `partial()` / `required()`.

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('name', 'email').partial();
```

Маршрут PATCH:

```typescript
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.patch('/users', { // [!code focus:9]
  mount: [body(userSchema.pick('name', 'email').partial())],
  action: async (ctx) => {
    ctx.send({
      name: ctx.body.name,
      email: ctx.body.email,
    });
  },
});
```

При запросе `PATCH /users` с телом `{ "name": "Bea" }` поле `ctx.body.email` будет `undefined`.

Черновик обратно в финальную отправку:

```typescript
import { userSchema } from '@/schemas/user.schema';

const draftSchema = userSchema.partial();
draftSchema.required();
draftSchema.required('name', 'email');
```

Если для PATCH оставить полностью обязательную `userSchema`, клиенту придётся снова слать все поля, даже когда меняется одно.

## Пример списка: query пагинации

Когда несколько списков делят пагинацию, поля query удобно собрать в schema. Создайте `src/schemas/list-query.schema.ts`:

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
  q: rule.string().trim().optional(),
});
```

На маршруте:

```typescript
import { query, Router } from '@aomex/web';
import { listQuerySchema } from '@/schemas/list-query.schema';

export const router = new Router();

router.get('/users', { // [!code focus:10]
  mount: [query(listQuerySchema)],
  action: async (ctx) => {
    ctx.send({
      page: ctx.query.page,
      pageSize: ctx.query.pageSize,
      q: ctx.query.q,
    });
  },
});
```

У `page` / `pageSize` есть значения по умолчанию, клиент может их не слать. В логах «не передано» будет выглядеть как default. Ту же schema в скриптах и тестах — на странице [ручная валидация](./validate). Объекты, массивы, кортежи и «ровно один вариант» — [object](./rules/object) / [array](./rules/array) / [tuple](./rules/tuple) / [oneOf](./rules/one-of).
