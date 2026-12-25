---
outline: deep
---

# Миграция с Hono

Маршруты в [Hono](https://hono.dev/) можно писать цепочкой, в обработчике запрос и ответ идут через `c.json` / `c.req`. При переносе на aomex сначала сопоставьте эти имена:

| Hono | aomex |
| --- | --- |
| `new Hono()` + адаптер `serve` | `new WebApp` + `listen` (работает в процессе Node) |
| `app.get(path, handler)` | `Router` + `action` |
| `c.json` / `c.text` | `ctx.send` |
| `c.req.query` / `param` / `json` | `query` / `params` / `body` в mount, затем читать `ctx.*` |
| `c.set` / `c.get` | Middleware вешает поле на ctx |
| `app.route('/api', sub)` | Несколько `Router({ prefix })` или несколько файлов в каталоге |
| Middleware проверки Zod | `rule` + `query()` / `body()` |

aomex рассчитан на Node.js. Генератор и фреймворк требуют Node `>=26.13.0`. Он работает в процессе Node; краевые рантаймы вроде Cloudflare Workers, Deno Deploy, `Bun.serve` сюда не подходят. Если текущее приложение Hono крутится на краю, перенос означает смену рантайма и способа деплоя — сначала убедитесь, что сервер умеет Node, потом переносите маршруты.

В терминале выполните `node -v` и убедитесь, что на машине Node.js `>=26.13.0`. Затем создайте проект aomex по [быстрой установке](/ru/starting/installation), на главной должно быть `Hello World`, Docker оставьте запущенным. Старый сервис Hono лучше перевести на деплой в Node; если обязательно оставаться на краевом рантайме, шаги этой страницы так и не заработают. Генератор уже написал обязательные пункты в `src/web.ts`. Порядок по всему репозиторию — в [обзоре миграции](/ru/migrate/).

## Сначала убедиться, что это Node, потом поднять сервер через WebApp

В Node у Hono обычно так:

```typescript
import { Hono } from 'hono';
import { serve } from '@hono/node-server';

const app = new Hono();
app.get('/health', (c) => {
  return c.json({ ok: true });
});

serve({ fetch: app.fetch, port: 3000 });
```

На краю может быть `export default app`, а `fetch` отдаётся платформе. В aomex процесс вызывает `listen`:

```typescript
// Только для сопоставления. В работе правьте src/web.ts, который сгенерировал каркас.
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:5]
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Hono | aomex |
| --- | --- |
| `app.fetch` отдаётся рантайму | `app.listen(port)` или `app.http(...).listen(...)` из генератора |
| logger не обязателен | Обязательный [`Logger`](/ru/core/logger) |
| Middleware `app.use('*', …)` | `mount` у `WebApp` |
| Доверять ли прокси (зависит от рантайма) | `proxyIP` |

После `pnpm start` в терминале появляется `HTTP server is listening`, в браузере на главной `Hello World`. См. [вход Web-приложения](/ru/web/). Если Node ниже `26.13.0`, генератор или установка зависимостей упадут. Если оставить краевой `export default` без `listen`, на машине порт слушать некому.

## Цепочечные маршруты свернуть в файлы Router

Hono:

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

В aomex маршруты разносятся по файлам. Параметры пути и тело запроса уходят в mount. Обработчик обязан вызвать `ctx.send`; один только `return` данных ответ не отправит.

Создайте `src/routers/user.router.ts`:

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

router.get('/:id', { // [!code focus:6]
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

Проверка (обратите внимание: префикс `/api/users`):

```bash
curl -i http://localhost:3000/api/users
curl -i http://localhost:3000/api/users/1
curl -i http://localhost:3000/api/users/abc
curl -i -X POST http://localhost:3000/api/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

В `/api/users/1` поле `id` уже number; `abc` даёт 422; корректный POST — 201.

| Hono | aomex |
| --- | --- |
| `.basePath('/api')` | `Router({ prefix: '/api/…' })` или префикс в каждом файле |
| `app.route('/users', usersApp)` | Отдельный файл Router + свой prefix |
| Цепочка `.get().post()` на одном пути | Пишите `router.get` / `router.post` отдельно |
| Обработчик `return c.json(...)` | `ctx.send(...)` |

См. [маршруты API](/ru/web/router).

## `c.set` заменить полем на ctx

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

В aomex используются имена полей, а не строковые ключи `get` / `set`. Когда вешаете поле на ctx, пишите дженерик, иначе следующий action не сможет дополнить имя.

Создайте `src/middleware/request-id.md.ts`:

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

Откройте `src/web.ts` и перед `routers('./src/routers')` добавьте `withRequestId`:

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:3]
    routers('./src/routers'),
  ],
});
```

В работе вставляйте этот пункт в уже существующий массив `mount` генератора и не удаляйте CORS, формат ошибок и прочее. Если ctx расширен на весь сайт, оставьте `declare module '@aomex/web'`. См. [вход Web-приложения](/ru/web/) · [middleware](/ru/core/middleware).

Потом можно добавить отладочный маршрут и проверить, что поле читается. Создайте `src/routers/debug.router.ts`:

```typescript
// src/routers/debug.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

Если редактор не знает `ctx.requestId`, сначала проверьте, повешен ли этот middleware в `src/web.ts` и на месте ли `declare module`. Затем:

```bash
curl -i http://localhost:3000/debug
```

Должен вернуться JSON с `requestId`.

`app.use('/admin/*', authMiddleware)` сопоставляется с `Router({ prefix: '/admin', mount: […] })` — так яснее, чем длинный список шаблонов путей. Middleware, рассчитанный на Hono, нельзя класть в `mount` aomex: объект контекста другой.

## Ручной query или Zod заменить валидаторами

В Hono часто пишут руками или вешают `@hono/zod-validator`:

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

Список пользователей перепишите с проверкой. Можно создать отдельный `src/routers/users-page.router.ts` или вынести список с prefix `/users` в свой файл, чтобы не смешивать с примером `/api/users` выше. Ниже путь `/users`:

```typescript
// src/routers/users-page.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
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

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i 'http://localhost:3000/users?page=abc'
```

| Hono | aomex |
| --- | --- |
| `c.req.query('page')` | `query({ page: rule… })`, затем читать `ctx.query.page` |
| `c.req.param('id')` | `params({ id: rule… })`, затем читать `ctx.params.id` |
| `await c.req.json()` | `body({ … })`, затем читать `ctx.body` (разбор и проверку делает фреймворк) |
| `zValidator('json', schema)` | `body(schema)` или `body({ … })` |

См. [строка запроса](/ru/web/query) · [тело запроса](/ru/web/body) · [валидаторы](/ru/validators/).

## Как писать ответ и ошибку

| Hono | aomex |
| --- | --- |
| `c.json(data)` | `ctx.send(data)` |
| `c.json(data, 201)` | `ctx.send(201, data)` |
| `c.body(null, 204)` | `ctx.send(204)` |
| `c.text('…', 404)` | `ctx.throw(404, '…')` |
| `c.notFound()` | `ctx.throw(404, '…')` или оставить несовпавший маршрут фреймворку |
| `c.redirect('/x')` | `ctx.redirect('/x')` |

Запишите «взять пользователя по id» в проверяемом виде. Можно положить в `src/routers/users-page.router.ts`:

```typescript
import { params, query, Router } from '@aomex/web';
import { rule } from '@aomex/common';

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

Должны соответственно получиться 200, 404 и 422. Единый JSON ошибок — на странице [формат ошибок](/ru/web/errors). В `src/web.ts` генератора обычно уже повешен formatError.

## Вход, CORS, лимит запросов

Проверку входа делайте через [`@aomex/auth`](/ru/web/auth/). Не переносите в mount самописный bearer из Hono или схему `c.set('user')`. Генератор по умолчанию отмечает Bearer. Если при создании выбрали «нет»:

```bash
pnpm add @aomex/auth
```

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

CORS — на странице [CORS](/ru/web/middleware/cors), лимит запросов — на странице [лимит запросов](/ru/web/security/rate-limit).

## Бизнес убрать в слой сервисов

В Hono клиенты часто создают на верхнем уровне модуля. После переноса на aomex лучше убрать это в [слой сервисов](/ru/core/service), чтобы Console / Cron могли делить их.

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

Зарегистрируйте в `combineServices` в `src/services/index.ts`:

```typescript
user: () => import('./user.service.js'),
```

В маршруте:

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

Если список `/users` уже создан выше, достаточно поменять action на вызов `services.user.findAll()` и не создавать второй конфликтующий `GET /users`.

## JSX, RPC, клиент

| Возможность Hono | В aomex |
| --- | --- |
| JSX отдаёт HTML | API отдаёт JSON, страницы — отдельному фронту |
| RPC-клиент `hc` | Клиент из OpenAPI или ручной fetch. См. [генерация OpenAPI](/ru/openapi/) |
| Специализация краевых Streams | Пересмотрите под Node. Серверный push — [SSE](/ru/web/sse) |

Сначала перенесите JSON API, потом решайте, оставлять ли слой страниц в другом рантайме. Сопоставление с другими фреймворками — в [обзоре миграции](/ru/migrate/).
