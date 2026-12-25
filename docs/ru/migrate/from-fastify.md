---
outline: deep
---

# Миграция с Fastify

Fastify делает акцент на плагинах, JSON Schema и хуках жизненного цикла. При переносе на aomex:

| Fastify                            | aomex                                               |
| ---------------------------------- | --------------------------------------------------- |
| `fastify.get` / `route`            | `Router` + `action` + `ctx.send`                    |
| `schema.querystring` / `body` маршрута | `query()` / `body()` в mount + `rule`            |
| `preHandler` / `onRequest`         | middleware в том же или внешнем `mount`                           |
| `fastify-plugin` + `decorate`      | `middleware.web<{…}>` или [сервисный слой](/ru/core/service) |
| `setErrorHandler`                  | [formatError](/ru/web/errors)                       |
| дерево `register` плагинов                  | порядок `WebApp.mount` + каталог маршрутов                      |

Общая картина — [обзор миграции](/ru/migrate/). Если проекта aomex ещё нет — сначала [быстрая установка](/ru/starting/installation).

## Что сделаешь на этой странице

1. Поднимешь сервис через `WebApp` вместо `Fastify()` + `listen`
2. Перепишешь маршрут со schema на `rule` + mount
3. Сопоставишь `preHandler` с тремя уровнями mount
4. Перенесёшь decorate плагинов в middleware или services
5. Сопоставишь `reply.send` / обработку ошибок и OpenAPI

## Вход приложения

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

aomex:

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:8]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify                   | aomex                                                           |
| ---------------------- | --------------------------------------------------------------- |
| встроенный `logger: true`       | обязательный инстанс [`Logger`](/ru/core/logger) (scaffold уже создаёт)           |
| `trustProxy`              | `proxyIP` (в проде — `specify`)                                   |
| `register(plugin)`        | middleware / `routers` в `mount`; бизнес-плагины → пакет или локальный middleware |
| `prefix` в опциях register | `Router({ prefix })`                                            |
| хук `close`              | shutdown приложения + `onDestroy` у Service                                  |

См. [вход Web-приложения](/ru/web/).

## Регистрация маршрутов

Fastify поддерживает функции и объект `route`:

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

aomex — **возвращаемое значение не становится телом ответа само**, нужен `ctx.send`; schema — в mount:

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

router.post('/', {
  // [!code focus:12]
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

| Fastify                            | aomex                               |
| ---------------------------------- | ----------------------------------- |
| `return data` / `reply.send(data)` | `ctx.send(data)`                    |
| `reply.code(201).send(data)`       | `ctx.send(201, data)`               |
| `method: ['GET','HEAD']`           | регистрируй отдельно или по API методов фреймворка      |
| плагин с маршрутами внутри                  | один файл `src/routers/*.router.ts` |

См. [маршруты API](/ru/web/router).

## JSON Schema → валидаторы

Fastify использует AJV + JSON Schema; типы часто дублируют отдельным TypeScript-интерфейсом. `rule` в aomex отвечает **и** за рантайм-валидацию, **и** за вывод типов, плюс участвует в OpenAPI.

Сопоставление query string:

```typescript
// Fastify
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

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

// [!code focus:13]
router.get('/', {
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

| JSON Schema                       | aomex `rule`                                           |
| --------------------------------- | ------------------------------------------------------ |
| `type: 'integer'`                 | `rule.int()`                                           |
| `type: 'number'`                  | `rule.number()`                                        |
| `type: 'string', format: 'email'` | `rule.email()`                                         |
| `minLength` / `maxLength`         | `.length({ min, max })` и т.п.                             |
| `minimum` / `maximum`             | `.min` / `.max`                                        |
| `default`                         | `.default(…)`                                          |
| необязательное свойство                          | `.optional()`                                          |
| `type: 'object', properties`      | `rule.object({ … })` или `schema({ … })`                |
| `type: 'array'`                   | `rule.array(…)`; корневой массив в теле — [тело запроса](/ru/web/body) |
| `oneOf` / `anyOf`                 | `rule.oneOf` / `rule.anyOf`                            |

Переиспользуемые поля — в `src/schemas/*.schema.ts`. См. [валидаторы](/ru/validators/) · [schema](/ru/validators/schema).

Path-параметры:

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

`schema.response` в Fastify соответствует [response()](/ru/web/response): ограничивает `ctx.send` и попадает в OpenAPI, но сам ответ не отправляет.

## Хуки → mount

| Хук Fastify                   | Как в aomex                                      |
| ------------------------------ | ------------------------------------------------- |
| `onRequest`                    | middleware ближе к началу `WebApp.mount` или Router mount       |
| `preParsing` / `preValidation` | обычно сразу `body()`/`query()`; редко нужно дробить дальше           |
| `preHandler` (auth, пользователь)   | `mount` маршрута / Router                          |
| `preSerialization` / `onSend`  | после `await next()`, или envelope                  |
| `onResponse`                   | access log и т.п.; см. [access log](/ru/web/middleware/access-log) |
| `onError` / `setErrorHandler`  | [formatError](/ru/web/errors)                     |

Проверку логина в `preHandler` делай через [`@aomex/auth`](/ru/web/auth/), не читай руками `authorization` / кастомный role-header:

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false; // false → 401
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
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});
```

Детали стратегий и `authorize` — [аутентификация](/ru/web/auth/) · [стратегия Bearer](/ru/web/auth/auth-bearer-strategy).

## Плагины и decorate

Fastify:

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

В aomex обычно два места:

1. **Поля запроса** → `middleware.web<{ … }>` на ctx (логин — через `@aomex/auth` из предыдущего раздела, не пиши ещё один набор)
2. **Клиенты уровня процесса** (DB, Redis) → [сервисный слой](/ru/core/service) или `registerLifecycle`

```typescript
import { middleware } from '@aomex/common';

export const withRequestId = middleware.web<{
  readonly requestId: string;
}>(async (ctx, next) => {
  // [!code focus:4]
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

Переиспользуемые возможности из `fastify-plugin`: сделай проектный `src/middleware` или отдельный npm, экспортируй фабрику middleware и вызывай в `mount` — форму обёртки Fastify `register` сохранять не нужно.

## Ответ и ошибки

| Fastify                     | aomex                                       |
| --------------------------- | ------------------------------------------- |
| `return data`               | `ctx.send(data)`                            |
| `reply.send(data)`          | `ctx.send(data)`                            |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')`                       |
| `reply.redirect('/x')`      | `ctx.redirect('/x')`                        |
| `setErrorHandler`           | `formatError`                               |
| форма ошибок валидации по умолчанию            | 422 фреймворка; внешний envelope — formatError / language |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';
import { services } from '@/services';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

## Статика, rate limit, сжатие

| Экосистема Fastify          | aomex                                |
| --------------------- | ------------------------------------ |
| `@fastify/static`     | [статические файлы](/ru/web/middleware/serve-static) |
| `@fastify/cors`       | [CORS](/ru/web/middleware/cors)             |
| `@fastify/rate-limit` | [rate limit](/ru/web/security/rate-limit)   |
| `@fastify/compress`   | [сжатие](/ru/web/middleware/compress)         |
| `@fastify/swagger`    | [генерация OpenAPI](/ru/openapi/) + UI-пакеты |

В `WebApp.mount` следи за порядком: CORS / лог ближе к началу, `routers` — ближе к концу.

## Дальше

1. [Валидаторы](/ru/validators/) — вместо двойного сопровождения JSON Schema
2. [Маршруты API](/ru/web/router) — вместо `route` / маршрутов внутри плагина
3. [Middleware](/ru/core/middleware) — вместо цепочки preHandler
4. [Сервисный слой](/ru/core/service) — вместо decorate клиентов процесса
5. [Генерация OpenAPI](/ru/openapi/) — вывод из rule / response
6. [Обзор миграции](/ru/migrate/)
