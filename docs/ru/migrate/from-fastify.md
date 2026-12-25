---
outline: deep
---

# Миграция с Fastify

[Fastify](https://fastify.dev/) делает упор на инкапсуляцию плагинов, проверку через JSON Schema и расстановку жизненного цикла запроса по хукам. При переносе на aomex сначала сопоставьте эти имена:

| Fastify | aomex |
| --- | --- |
| `fastify.get` / `route` | `Router` + `action` + `ctx.send` |
| `schema.querystring` / `body` на маршруте | `query()` / `body()` в mount + `rule` |
| `preHandler` / `onRequest` | Middleware в `mount` того же уровня или снаружи |
| `fastify-plugin` + `decorate` | Middleware вешает поле на ctx или кладёт в [слой сервисов](/ru/core/service) |
| `setErrorHandler` | [formatError](/ru/web/errors) |
| Дерево плагинов `register` | Порядок `mount` у `WebApp` + каталог маршрутов |

Сначала создайте проект aomex по [быстрой установке](/ru/starting/installation), на главной должно быть `Hello World`, Docker оставьте запущенным. Порядок по всему репозиторию — в [обзоре миграции](/ru/migrate/). Потом откройте старый проект Fastify и выберите GET со schema. Генератор уже написал `src/web.ts`. При переносе сначала добавляйте файлы маршрутов и проверьте, что в конце `mount` по-прежнему `routers('./src/routers')`.

## Вход приложения сопоставить с WebApp

Fastify:

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

В aomex обязательно передайте экземпляр [`Logger`](/ru/core/logger). Генератор уже создал `src/services/logger.service.ts`. Ниже только для сопоставления, файл генератора не перекрывайте:

```typescript
// Только для сопоставления. В работе правьте src/web.ts, который сгенерировал каркас.
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:7]
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify | aomex |
| --- | --- |
| Встроенный `logger: true` | Обязательный экземпляр Logger (генератор уже создал) |
| `trustProxy` | `proxyIP`. Локально можно `detect`, на проде меняйте на `specify` |
| `register(plugin)` | Middleware в `mount` или `routers`. Переиспользуемое — пакет `@aomex/*` или локальный middleware |
| `prefix` при `register` | `Router({ prefix })` |
| Хук `close` | Остановка приложения + освобождение Service |

После `pnpm start` на главной по-прежнему `Hello World`. См. [вход Web-приложения](/ru/web/).

## Маршруты в файлы Router и явный send

Fastify умеет и возвращать значение, и объект `route`:

```typescript
app.get('/users', async () => {
  return [{ id: 1, name: 'Ada' }];
});

app.route({
  method: 'POST',
  url: '/users',
  schema: {
    body: {
      type: 'object',
      required: ['username'],
      properties: {
        username: { type: 'string', minLength: 2 },
      },
    },
  },
  handler: async (req, reply) => {
    reply.code(201);
    return req.body;
  },
});
```

aomex не превращает возвращаемое значение в тело ответа автоматически, нужен `ctx.send`. Проверка пишется в mount.

Создайте `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});

router.post('/', { // [!code focus:11]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      email: rule.email().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});
```

Проверка:

```bash
curl -i http://localhost:3000/users
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a"}'
```

Первые два должны пройти; слишком короткое имя — 422.

| Fastify | aomex |
| --- | --- |
| `return data` / `reply.send(data)` | `ctx.send(data)` |
| `reply.code(201).send(data)` | `ctx.send(201, data)` |
| Несколько методов на одном пути | Пишите `router.get` / `router.post` отдельно |
| Плагин, который инкапсулирует маршруты | Один файл `src/routers/*.router.ts` |

Если в action только `return` массив, клиент не получит JSON. См. [маршруты API](/ru/web/router).

## JSON Schema заменить валидаторами

Fastify проверяет в рантайме через JSON Schema, а типы TypeScript часто приходится писать ещё раз как interface. В aomex `rule` и проверяет, и выводит типы, и участвует в OpenAPI.

Строка запроса в Fastify:

```typescript
app.get('/users', {
  schema: {
    querystring: {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1, default: 1 },
        size: { type: 'integer', minimum: 5, maximum: 50, default: 10 },
      },
    },
  },
  handler: async (req) => {
    return { page: req.query.page, items: [] };
  },
});
```

Замените `GET /` в `src/routers/user.router.ts` на:

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

router.get('/', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(5).max(50).default(10),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, size, keyword } = ctx.query;
    ctx.send({ page, size, keyword, items: [] });
  },
});
```

```bash
curl -i 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=abc'
```

В корректном запросе `page` и `size` уже number; `page=abc` даёт 422.

| JSON Schema | `rule` в aomex |
| --- | --- |
| `type: 'integer'` | `rule.int()` |
| `type: 'number'` | `rule.number()` |
| `type: 'string', format: 'email'` | `rule.email()` |
| `minLength` / `maxLength` | `.length({ min, max })` |
| `minimum` / `maximum` | `.min` / `.max` |
| `default` | `.default(…)` |
| Необязательное свойство | `.optional()` |
| `type: 'object', properties` | `rule.object({ … })` или `schema({ … })` |
| `type: 'array'` | `rule.array(…)`. Корневой массив в теле — [тело запроса](/ru/web/body) |
| `oneOf` / `anyOf` | `rule.oneOf` / `rule.anyOf` |

Переиспользуемую таблицу полей кладите в `src/schemas/*.schema.ts`. См. [валидаторы](/ru/validators/) · [schema](/ru/validators/schema).

Параметры пути:

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Не забудьте добавить import `params` в начале файла. `/users/1` должен вернуть `{"id":1}`.

`schema.response` из Fastify сопоставляется с [response()](/ru/web/response): он ограничивает `ctx.send` и пишет это в OpenAPI, но сам ответ за вас не отправляет.

## Хуки заменить на mount

| Хук Fastify | Как в aomex |
| --- | --- |
| `onRequest` | Middleware ближе к началу mount у `WebApp` или Router |
| `preParsing` / `preValidation` | Обычно достаточно `body()` / `query()`, отдельный слой не нужен |
| `preHandler` (аутентификация, пользователь) | `mount` маршрута или Router |
| `preSerialization` / `onSend` | В middleware после `await next()`, либо envelope |
| `onResponse` | Журнал доступа и подобное, см. [журнал доступа](/ru/web/middleware/access-log) |
| `onError` / `setErrorHandler` | [formatError](/ru/web/errors) |

Если в `preHandler` проверяете вход, используйте [`@aomex/auth`](/ru/web/auth/). Не пишите руками чтение заголовка `authorization`. Генератор по умолчанию отмечает Bearer. Если при создании выбрали «нет»:

```bash
pnpm add @aomex/auth
```

Сначала токен разработки, чтобы сразу проверить:

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        if (token !== 'dev-token') {
          return false;
        }
        return { id: 1, name: 'Ada' };
      },
    }),
  },
});
```

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  prefix: '/admin', // [!code focus:3]
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});
```

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
```

Должны соответственно получиться 401 и 200. Подробности стратегий: [аутентификация](/ru/web/auth/) · [стратегия Bearer](/ru/web/auth/auth-bearer-strategy).

## decorate повесить на ctx или в слой сервисов

Fastify:

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

Поля, связанные с этим запросом, вешайте на ctx через middleware. Состояние входа — через `@aomex/auth` из прошлого раздела. Клиенты уровня процесса (база, Redis) кладите в [слой сервисов](/ru/core/service) или берите уже сгенерированные `cache` / `prisma`.

Пример номера запроса. Создайте `src/middleware/request-id.md.ts`:

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID(); // [!code focus:3]
  await next();
});
```

Затем в `mount` у `src/web.ts` перед `routers(...)` добавьте `withRequestId`. После глобальной установки оставьте в конце файла `declare module '@aomex/web'`.

Переиспользуемое, которое раньше оборачивал `fastify-plugin`: сделайте проектный `src/middleware` или отдельный пакет, экспортируйте функцию middleware и вызывайте её в `mount`. Форму `register` из Fastify сохранять не нужно. Плагины Fastify тоже нельзя класть как есть в `mount` aomex.

## Как писать ответ и ошибку

| Fastify | aomex |
| --- | --- |
| `return data` | `ctx.send(data)` |
| `reply.send(data)` | `ctx.send(data)` |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')` |
| `reply.redirect('/x')` | `ctx.redirect('/x')` |
| `setErrorHandler` | `formatError` |
| Форма ошибки проверки по умолчанию | Фреймворк возвращает 422. Внешняя обёртка — formatError и language |

Запишите «взять пользователя по id» в проверяемом виде. Слейте содержимое ниже в `src/routers/user.router.ts`:

```typescript
const findUser = async (id: number) => {
  if (id === 1) {
    return { id: 1, name: 'Ada' };
  }
  return null;
};

router.get('/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'Пользователь не найден');
    }
    ctx.send(user);
  },
});
```

```bash
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
```

Должны соответственно получиться 200, 404 и 422.

## Статика, лимит запросов, сжатие

| Экосистема Fastify | aomex |
| --- | --- |
| `@fastify/static` | [Статические файлы](/ru/web/middleware/serve-static) |
| `@fastify/cors` | [CORS](/ru/web/middleware/cors) |
| `@fastify/rate-limit` | [Лимит запросов](/ru/web/security/rate-limit) |
| `@fastify/compress` | [Сжатие](/ru/web/middleware/compress) |
| `@fastify/swagger` | [Генерация OpenAPI](/ru/openapi/) + пакеты UI документации |

Когда вешаете в `mount` у `WebApp`: CORS и логи ближе к началу, `routers` ближе к концу. Лимит по IP и сжатие на проде обычно лучше ставить на Nginx, а не в процессе Node. Правила проверки — на странице [валидаторы](/ru/validators/). Сопоставление с другими фреймворками — в [обзоре миграции](/ru/migrate/).
