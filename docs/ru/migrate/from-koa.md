---
outline: deep
---

# Миграция с Koa

Onion-middleware и `ctx` в Koa ближе всего к aomex: `await next()` ты уже привык. При переносе важнее не «учить ctx заново», а:

- ответ через `ctx.send`, не через `ctx.body = …`
- валидация в mount маршрута, не `Number(ctx.query.page)` в action
- при навешивании полей на ctx пиши дженерик `middleware.web<{ … }>`, иначе типы не дойдут до action
- маршруты вешай через `routers('./src/routers')` по файлам вместо ручного списка `app.use(router.routes())`

Общая картина — [обзор миграции](/ru/migrate/). Если проекта aomex ещё нет — сначала [быстрая установка](/ru/starting/installation).

## Что сделаешь на этой странице

1. Заменишь `new Koa()` на `WebApp` с обязательными полями
2. Перенесёшь `@koa/router` в aomex `Router` + сканирование каталога
3. Сверишь уровни mount middleware и типы Props
4. Заменишь ручной parse на `query` / `body` / `params`
5. Сопоставишь `ctx.throw` / ответ и настроишь глобальный error envelope

## Вход приложения

Koa:

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

aomex:

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' }, // 本地；生产常用 mode: 'specify'
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Koa                           | aomex                                 | Пояснение                                                                         |
| ----------------------------- | ------------------------------------- | ---------------------------------------------------------------------------- |
| `app.proxy = true`            | `proxyIP`                             | `detect` удобен локально; в проде по числу прокси — `specify` + `header` + `hops`            |
| `koa-bodyparser` / `koa-body` | [body()](/ru/web/body) на маршруте           | объявляй по эндпоинту; лимит на весь сайт — `body.payload.maxSize`                                  |
| `app.on('error', …)`          | `app.on('error')` + по умолчанию в `logger` | внешний error JSON меняй через [formatError](/ru/web/errors), не только в событии error |
| свой SIGTERM                  | цепочка shutdown приложения                          | см. [вход Web-приложения](/ru/web/)                                                  |

`language` управляет **текстами фреймворка** при ошибках валидации и т.п., не бизнес-i18n — бизнес-строки см. [бизнес-интернационализацию](/ru/advanced/i18n).

## Регистрация маршрутов

`@koa/router`:

```typescript
import Router from '@koa/router';

const router = new Router({ prefix: '/users' });

router.get('/', async (ctx) => {
  ctx.body = [{ id: 1, name: 'Ada' }];
});

router.get('/:id', async (ctx) => {
  ctx.body = { id: ctx.params.id };
});

app.use(router.routes()).use(router.allowedMethods());
```

aomex — каждый файл экспортирует один `Router`, ответ только через `ctx.send`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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
```

Подключение к приложению:

```typescript
mount: [routers('./src/routers')],
```

| `@koa/router`                                     | aomex                                    |
| ------------------------------------------------- | ---------------------------------------- |
| опция `prefix`                                     | `Router({ prefix })`                     |
| `router.use(middleware)`                          | `Router({ mount: [...] })`               |
| одна строка `router.get(path, mw1, mw2, handler)`        | объект: `mount: [mw1, mw2]` + `action` |
| `allowedMethods()`                                | недопустимые методы обрабатывает фреймворк; отдельный слой не нужен   |
| несколько `app.use(a.routes()); app.use(b.routes())` | сканирование каталога или `routers([a, b])`           |

Подробнее — [маршруты API](/ru/web/router).

## Middleware: похоже, типы нужно объявить

Сигнатура всё ещё `(ctx, next)`, не забывай `await next()`. Главное отличие от Koa в инженерии: **дженерик Props** — если только присвоить поле без дженерика, в рантайме оно есть, TypeScript его «не видит».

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

Уровни mount vs Koa:

| Koa                             | aomex                           |
| ------------------------------- | ------------------------------- |
| `app.use(...)`                  | `WebApp.mount`                  |
| `router.use(...)`               | `Router({ mount: [...] })`      |
| `router.get(path, mw, handler)` | `mount` + `action` объекта маршрута |

Пример на весь сайт:

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middlewares/request-id';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(),
    withRequestId,
    routers('./src/routers'),
  ],
});
```

Если глобальный mount повесил поля на ctx, в entry ещё нужен `declare module '@aomex/web'`, иначе типы на всём сайте их не увидят — см. подсказку во [входе Web-приложения](/ru/web/). Спецстраница: [middleware](/ru/core/middleware).

::: tip
Если у тебя уже есть Koa-middleware «только читает header, пишет log, не ставит `ctx.body`», при переносе логики часто достаточно: имена полей (`ctx.request.headers`) + экспорт как `middleware.web`. По-настоящему трудоёмко — собрать разбросанную по action валидацию в `rule`.
:::

## Валидация входа: не parse в action

В Koa часто так:

```typescript
router.get('/', async (ctx) => {
  const page = Number(ctx.query.page) || 1;
  ctx.body = { page, items: [] };
});

router.post('/', async (ctx) => {
  const body = ctx.request.body as { username?: string };
  if (!body.username || body.username.length < 2) {
    ctx.throw(400, 'username invalid');
  }
  ctx.body = { username: body.username };
  ctx.status = 201;
});
```

Перенеси на валидаторы в mount:

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:12]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, keyword } = ctx.query;
    ctx.send({ page, keyword, items: [] });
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

Здесь `ctx.query.page` — number; `default(1)` при отсутствии параметра оставляет тип обязательным number. Без `query()` есть только более широкий `ctx.request.query` — не считай его доверенным входом.

| Нужда        | Документация                            |
| ----------- | ------------------------------- |
| query string      | [query string](/ru/web/query)     |
| JSON / форма | [тело запроса](/ru/web/body)        |
| `:id`       | [path-параметры](/ru/web/params)      |
| загрузка        | [загрузка файлов](/ru/web/attach)      |
| переиспользуемые поля  | [schema](/ru/validators/schema) |

## Ответ и ошибки

| Koa                                 | aomex                                       |
| ----------------------------------- | ------------------------------------------- |
| `ctx.body = data`                   | `ctx.send(data)`                            |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)`                       |
| `ctx.status = 204`                  | `ctx.send(204)`                             |
| `ctx.throw(404, 'msg')`             | `ctx.throw(404, 'msg')` (без изменений)             |
| `ctx.redirect('/x')`                | `ctx.redirect('/x')`                        |
| `ctx.set('X-Foo', '1')`             | заголовки через response API / middleware (по типам) |
| собирать JSON в `app.on('error')`         | предпочтительно [formatError](/ru/web/errors)          |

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

::: warning
Одно только `ctx.body = …` в aomex **не** отправит ответ по привычке из Koa. Единообразно переходи на `ctx.send` / `ctx.throw` / `ctx.redirect` — тогда типы и OpenAPI смогут следовать.
:::

Форму успешного тела для документации — [response()](/ru/web/response); обёртка `{ code, data }` на весь сайт — [envelope](/ru/web/envelope).

## Состояние, сессии, auth

`koa-session` и самописный JWT в Koa сопоставляй с [`@aomex/auth`](/ru/plugins/auth) (Bearer / Session / JWT / API Key), не продолжай `app.use` самописной проверки token:

```typescript
// src/middleware/auth.ts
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
import { auth } from '@/middleware/auth.js';

export const router = new Router({
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});
```

CORS, сжатие, Helmet, rate limit — соответствующие пакеты `@aomex/*`; подвешивание похоже на Koa `app.use(cors())`, но инстансы из пакетов aomex, а не произвольных Koa-middleware с npm.

## Сервисный слой

В Koa-проектах доступ к данным часто пишут прямо в файле маршрута или через `ctx.state`. После перехода на aomex лучше убрать в `Service` + `combineServices`, чтобы Console / Cron тоже могли `await services.user.find`:

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    // [!code focus:3]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

См. [сервисный слой](/ru/core/service).

## Дальше

1. [Вход Web-приложения](/ru/web/) — logger / language / proxyIP / shutdown
2. [Маршруты API](/ru/web/router) — mount на уровне метода и маршрута
3. [Валидаторы](/ru/validators/) — вместо ручного parse
4. [Middleware](/ru/core/middleware) — Props, skip, dependsOn
5. [Сервисный слой](/ru/core/service) — общее для Web / Console
6. [Обзор миграции](/ru/migrate/)
