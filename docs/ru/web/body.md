---
outline: deep
---

# Тело запроса

Содержимое, которое шлют POST / PUT / PATCH, чаще всего JSON или форма, называют телом запроса (ещё body, request body). [HTTP QUERY](/ru/web/router#http-methods) с телом идёт тем же путём.

В mount маршрута повесьте `body()` и через [валидаторы](/ru/validators/) опишите поля. После успешной проверки тип `ctx.body` сужается. Неверная форма полей возвращает **422**; слишком большой пакет — **413** (лимит меняете в `body.payload` / `body.formData` на [входе Web-приложения](/ru/web/#body), JSON по умолчанию `'2mb'`). Если разбор загрузки не удался, код часто **400** или **413**, отдельно от 422 проверки полей. QUERY без `Content-Type` тоже даёт **400**.

Если сервер ещё не поднят, сначала смотрите [вход Web-приложения](/ru/web/) и [маршруты API](/ru/web/router). `body()` импортируется из `@aomex/web`, `rule` — из `@aomex/common`. Загрузка файлов — на странице [загрузка файлов](/ru/web/attach); эта страница сначала про JSON. Для разбора JSON не ставьте пакет вроде `body-parser`. Не читайте сами сырой поток запроса и не вызывайте `JSON.parse`: легко столкнуться с уже разобранным содержимым, и лимит размера не будет единым.

Частые Content-Type: `application/json`, `application/x-www-form-urlencoded`, `text/*`. Если в полях есть `rule.file()`, разбор идёт как `multipart/form-data`.

## Создать пользователя через JSON

Создайте `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:12]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      age: rule.int().min(0).max(150).optional(),
    }),
  ],
  action: async (ctx) => {
    const { username, age } = ctx.body;
    ctx.send(201, { username, age });
  },
});
```

`username` обязателен, длина от 2 до 32. `age` можно опустить; если передали, это должно быть целое от 0 до 150. После проверки `ctx.body.username` — string, `age` — `number | undefined`.

После запуска:

```bash
curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"ada","age":20}'

curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"a"}'
```

Первый: HTTP **201**, body примерно `{ "username": "ada", "age": 20 }`. Второй: `username` слишком короткий, **422**.

Без body() не считайте `ctx.body` уже проверенным вводом. Если клиент забыл `Content-Type: application/json`, фреймворк может не разобрать JSON-поля: обязательные дадут 422 или покажутся пустым объектом.

Если весь JSON больше прикладного `payload.maxSize`, будет **413** ещё до проверки полей. Правила полей отвечают за «форма верная», а не за «пакет слишком большой, чтобы разобрать».

## Сжать общий лимит JSON до 1mb

Публичные интерфейсы и webhook: если боитесь, что огромный JSON займёт память, ужесточите общий лимит в `src/web.ts`:

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:3]
    payload: { maxSize: '1mb' },
  },
  mount: [routers('./src/routers')],
});
```

JSON больше 1mb даст **413**. Значения по умолчанию подсвойств и лимиты formData — на странице [вход Web-приложения · body](/ru/web/#body). Можно заранее подготовить `too-big.json` больше 1mb и затем:

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d @./too-big.json
```

Должны увидеть **413**. Короткий корректный JSON по-прежнему идёт по правилам полей из прошлого раздела.

## Массив сразу в корне

Некоторые клиенты кладут в корень JSON массив (пачка id, список событий), а не `{ items: [...] }`. Передайте в `body()` `rule.array(...)`: после проверки `ctx.body` будет массивом.

Добавьте этот маршрут в `src/routers/user.router.ts`:

```typescript
router.post('/batch-delete', {
  mount: [body(rule.array(rule.int()))], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ deleted: ctx.body.length });
  },
});
```

```bash
curl -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '[1,2,3]'

curl -i -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '{"ids":[1,2,3]}'
```

Первый должен показать `{ "deleted": 3 }`. Второй: корень — объект, не массив, **422**.

## Один адрес принимает только одну форму

Один URL может получать JSON с ветвлением по `type`, но за раз должна быть ровно одна форма. `rule.oneOf([...])` требует, чтобы прошла **ровно одна**; если проходят две или ни одной — **422**. Подробности oneOf — на странице [rule.oneOf](/ru/validators/rules/one-of).

Создайте `src/routers/event.router.ts`:

```typescript
// src/routers/event.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/events', {
  mount: [ // [!code focus:8]
    body(
      rule.oneOf([
        rule.object({ type: rule.literal('a'), a: rule.int() }),
        rule.object({ type: rule.literal('b'), b: rule.string() }),
      ]),
    ),
  ],
  action: async (ctx) => {
    ctx.send({ ok: true, body: ctx.body });
  },
});
```

```bash
curl -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","a":1}'

curl -i -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","b":"x"}'
```

Первый должен дать 200. Второй не совпадает ни с одной формой, **422**.

## Создание — полный набор полей, PATCH — необязательная версия

При создании поля часто все обязательны; при частичном обновлении клиент шлёт только изменяемые ключи. Вынесите поля в `src/schemas/post.schema.ts`: POST использует полную schema, PATCH — `.partial()`: все поля становятся необязательными, правила остаются общими.

```typescript
// src/schemas/post.schema.ts
import { schema, rule } from '@aomex/common';

export const createPostSchema = schema({
  title: rule.string(),
  content: rule.string(),
});
```

```typescript
// src/routers/post.router.ts
import { body, Router } from '@aomex/web';
import { createPostSchema } from '@/schemas/post.schema';

export const router = new Router();

router.post('/posts', { // [!code focus:13]
  mount: [body(createPostSchema)],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});

router.patch('/posts/:id', {
  mount: [body(createPostSchema.partial())],
  action: async (ctx) => {
    ctx.send({ id: ctx.request.params['id'], patch: ctx.body });
  },
});
```

Когда будете реально писать в базу, id из пути лучше ещё повесить на [params()](/ru/web/params). Выше, чтобы сначала прогнать, временно читается строка из `ctx.request.params`.

```bash
curl -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello","content":"world"}'

curl -X PATCH http://localhost:3000/posts/1 \
  -H 'Content-Type: application/json' \
  -d '{"title":"new"}'

curl -i -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello"}'
```

Первые два должны соответственно дать 201 и 200. Третий без `content`: POST должен дать **422**.

::: warning
После `partial()` пустой объект `{}` тоже проходит проверку. Если бизнесу нужно «изменить хотя бы одно поле», проверяйте это ещё в action. Если клиент забыл Content-Type, пустое body может стать `{}`; если все поля необязательные, будет похоже на «ничего не поменяли», но ответ успешный.
:::

## В запросе есть файл

Аватар и вложения в body() помечайте как `rule.file()`. После проверки из `ctx.body` берёте сведения о временном файле. Полные шаги, лимиты размера и типа — на странице [загрузка файлов](/ru/web/attach).

Создайте `src/routers/avatar.router.ts`:

```typescript
// src/routers/avatar.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/avatar', {
  mount: [ // [!code focus:6]
    body({
      name: rule.string(),
      avatar: rule.file().maxSize('2mb').mimeTypes('image/*'),
    }),
  ],
  action: async (ctx) => {
    const { name, avatar } = ctx.body;
    ctx.send({ name, size: avatar.size });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada' \
  -F 'avatar=@./logo.png'

curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada'
```

Первый должен дать 200, в JSON будут `name` и `size`. Второй без `avatar` — **422**.

| Запись | Результат |
| --- | --- |
| `{ avatar: rule.file() }` | Один файл, имя поля равно name в форме |
| `{ photos: rule.array(rule.file()).length({ max: 5 }) }` | Несколько файлов с одним именем поля, не больше 5 |
| `rule.file()` внутри вложенного объекта | Обычно не сходится с плоскими именами полей multipart, так не пишите |

`maxSize` на поле и прикладной `formData.maxFileSize` **берут более строгий**. Если появился 413, проверяйте оба слоя.

Если длинные условия фильтра перевели на POST + body(), в документации и политике кэша это нужно явно написать и больше не обещать наружу поведение GET.

Язык текста при ошибке проверки идёт за [WebApp.language](/ru/web/#language). Если форму успешного ответа нужно записать в OpenAPI, дополнительно повесьте [response()](/ru/web/response).
