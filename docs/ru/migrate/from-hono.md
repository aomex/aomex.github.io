---
outline: deep
---

# Миграция с Hono

Цепочечные маршруты Hono и `Context` (`c.json` / `c.req`) легки. При переносе на aomex:

| Hono                             | aomex                                            |
| -------------------------------- | ------------------------------------------------ |
| `new Hono()` + адаптер `serve`    | `new WebApp` + `listen` (процесс Node)             |
| `app.get(path, handler)`         | `Router` + `action`                              |
| `c.json` / `c.text`              | `ctx.send`                                       |
| `c.req.query` / `param` / `json` | `query` / `params` / `body` в mount → `ctx.*` |
| `c.set` / `c.get`                | поля на ctx через `middleware.web<{ … }>`            |
| `app.route('/api', sub)`         | несколько `Router({ prefix })` или файлов в каталоге         |
| Zod validator middleware             | `rule` + `query()` / `body()`                    |

::: warning
aomex рассчитан на **Node.js** (scaffold требует Node `>=26.13.0`), а не на Cloudflare Workers, Deno Deploy, Bun.serve и прочий edge. Если твоё Hono-приложение крутится на edge, перенос = **смена рантайма и модели деплоя** — сначала подтверди инфраструктуру, потом переноси маршруты.
:::

Общая картина — [обзор миграции](/ru/migrate/). Если проекта aomex ещё нет — сначала [быстрая установка](/ru/starting/installation).

## Что сделаешь на этой странице

1. Подтвердишь, что рантайм — Node, затем поднимешь `WebApp`
2. Соберёшь цепочечные `app.get` в `src/routers`
3. Заменишь ручной `c.req.query` и Zod-middleware валидаторами
4. Переделаешь слоты `c.set` на дженерик Props
5. Сопоставишь ответ / ошибки и пояснишь, что JSX и RPC не в ядре

## Вход приложения

Hono на Node часто так:

```typescript
import { Hono } from 'hono';
import { serve } from '@hono/node-server';

const app = new Hono();
app.get('/health', (c) => {
  return c.json({ ok: true });
});

serve({ fetch: app.fetch, port: 3000 });
```

На edge может быть `export default app`. aomex — listen внутри процесса:

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Hono                     | aomex                            |
| ------------------------ | -------------------------------- |
| `app.fetch` отдаётся рантайму   | `app.listen(port)`               |
| нет обязательного logger            | обязательный [`Logger`](/ru/core/logger) |
| middleware `app.use('*', …)` | `WebApp.mount`                   |
| trust proxy (зависит от рантайма)     | `proxyIP`                        |

См. [вход Web-приложения](/ru/web/).

## Маршруты: цепочка → файл Router

```typescript
const app = new Hono().basePath('/api');

app.get('/users', (c) => {
  return c.json([{ id: 1, name: 'Ada' }]);
});

app.get('/users/:id', (c) => {
  return c.json({ id: c.req.param('id') });
});

app.post('/users', async (c) => {
  const body = await c.req.json<{ username: string }>();
  return c.json(body, 201);
});
```

В aomex — по файлам; путь и body в mount:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/api/users' });

router.get('/', {
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});

router.get('/:id', {
  // [!code focus:8]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { username: ctx.body.username });
  },
});
```

| Hono                            | aomex                                            |
| ------------------------------- | ------------------------------------------------ |
| `.basePath('/api')`             | `Router({ prefix: '/api/…' })` или общий внешний prefix |
| `app.route('/users', usersApp)` | отдельный файл Router + свой prefix                   |
| цепочка `.get().post()` на один path  | отдельно `router.get` / `router.post`                |
| handler `return c.json`         | `ctx.send` (не только `return` данных)               |

См. [маршруты API](/ru/web/router).

## Middleware и слоты переменных

Hono:

```typescript
app.use('*', async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  await next();
});

app.get('/debug', (c) => {
  return c.json({ requestId: c.get('requestId') });
});
```

В aomex — имя поля + дженерик (не строковые ключи `get/set`):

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

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:3]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

```typescript
router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

Если глобальный mount расширил ctx, в entry ещё нужен `declare module '@aomex/web'` — см. [вход Web-приложения](/ru/web/). Спецстраница: [middleware](/ru/core/middleware).

`app.use('/admin/*', authMiddleware)` соответствует `Router({ prefix: '/admin', mount: […] })` — удобнее длинной цепочки path-паттернов.

## Валидация входа

В Hono часто пишут руками или вешают `@hono/zod-validator`:

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

aomex:

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

// [!code focus:11]
router.get('/', {
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, keyword: ctx.query.keyword, items: [] });
  },
});
```

| Hono                         | aomex                                         |
| ---------------------------- | --------------------------------------------- |
| `c.req.query('page')`        | `query({ page: rule… })` → `ctx.query.page`   |
| `c.req.param('id')`          | `params({ id: rule… })` → `ctx.params.id`     |
| `await c.req.json()`         | `body({ … })` → `ctx.body` (парсинг + валидация фреймворка) |
| `zValidator('json', schema)` | `body(schema)` / `body({ … })`                |

См. [query string](/ru/web/query) · [тело запроса](/ru/web/body) · [валидаторы](/ru/validators/).

## Ответ и ошибки

| Hono                | aomex                              |
| ------------------- | ---------------------------------- |
| `c.json(data)`      | `ctx.send(data)`                   |
| `c.json(data, 201)` | `ctx.send(201, data)`              |
| `c.body(null, 204)` | `ctx.send(204)`                    |
| `c.text('…', 404)`  | `ctx.throw(404, '…')`              |
| `c.notFound()`      | `ctx.throw(404, '…')` или несовпавший маршрут |
| `c.redirect('/x')`  | `ctx.redirect('/x')`               |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

Единый error JSON — [формат ошибок](/ru/web/errors).

## Auth, CORS, rate limit

Проверку логина — через [`@aomex/auth`](/ru/web/auth/); не тащи в mount самописный bearer Hono / `c.set('user')`:

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false;
      },
    }),
  },
});
```

```typescript
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});
```

Другие частые возможности:

- [CORS](/ru/web/middleware/cors)
- [rate limit](/ru/web/security/rate-limit)

Не клади Hono-специфичные функции middleware прямо в `mount` aomex — типы Context другие.

## Сервисный слой

В Hono клиенты часто на top-level модуля или через простой DI. После перехода на aomex лучше убрать в [сервисный слой](/ru/core/service), чтобы Console / Cron делили то же:

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

## JSX / RPC / клиент

| Возможность Hono         | В aomex                                                             |
| ----------------- | -------------------------------------------------------------------- |
| JSX → HTML       | не ядро; API на JSON + отдельный фронт                                 |
| RPC-клиент `hc`   | генерируй клиент из OpenAPI или пиши fetch; см. [генерация OpenAPI](/ru/openapi/) |
| спец. edge Streams | оцени отдельно под Node и SSE aomex; см. [SSE](/ru/web/sse)               |

Сначала перенеси JSON API, потом решай, оставлять ли слой страниц на другом рантайме.

## Дальше

1. [Вход Web-приложения](/ru/web/) — как поднимать процесс Node
2. [Маршруты API](/ru/web/router) — вместо цепочечного `app.get`
3. [Валидаторы](/ru/validators/) — вместо ручного / Zod middleware
4. [Middleware](/ru/core/middleware) — Props вместо `c.set`
5. [Сервисный слой](/ru/core/service) — переиспользуемый бизнес
6. [Обзор миграции](/ru/migrate/)
