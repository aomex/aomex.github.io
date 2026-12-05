---
outline: deep
---

# Миграция с Express

Сопоставь Express-стиль «`app.get` + `req` / `res` / `next`» с aomex: вход — `WebApp`, маршруты — файлы `Router`, валидация — в mount, ответ — `ctx.send`. Бизнес-функции (запросы к БД, расчёт цен) чаще всего можно просто `import` в action или убрать в [сервисный слой](/ru/core/service).

Общая картина и рекомендуемый порядок — в [обзоре миграции](/ru/migrate/). Если проекта aomex ещё нет — сначала [быстрая установка](/ru/starting/installation).

## Что сделаешь на этой странице

1. Заменишь `express()` + `listen` на `WebApp`
2. Перепишешь один `app.get` как action в `src/routers`
3. Заменишь ручной parse на `query()` / `body()` / `params()`
4. Переделаешь middleware `(req, res, next)` в `middleware.web`
5. Сопоставишь `res.json` / `next(err)` с `ctx.send` / `ctx.throw`

## Вход приложения

В Express обычно создают `app`, вешают глобальные middleware и делают `listen`:

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

В aomex — `new WebApp`. **logger, language, proxyIP обязательны** — без любого из них компилятор ошибётся. Маршруты подключаются через `mount`, а не разрозненными `app.use('/users', userRouter)`:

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

| Express                     | aomex                                               | Пояснение                                                              |
| --------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| `express.json()`            | [body()](/ru/web/body) на маршруте                     | Парсинг по эндпоинту; лимит размера на весь сайт — `body.payload.maxSize` у `WebApp` |
| `app.set('trust proxy', …)` | `proxyIP`                                           | Определяет `ctx.request.ip`; в проде не подменяй подделываемым detect               |
| `morgan` / свой access log  | [access log](/ru/plugins/access-log) и т.п., в `mount` | Порядок — до `routers`                                               |
| SIGTERM и своё завершение   | shutdown приложения + `onDestroy` у сервисов                         | См. [вход Web-приложения](/ru/web/) · [сервисный слой](/ru/core/service)          |

Локальный прогон:

```bash
node --import tsx/esm --watch src/web.ts
```

## Регистрация маршрутов

В Express обработчик можно повесить прямо на `app` или вынести в `express.Router()`:

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

В aomex принято: **один домен — один файл `*.router.ts`**, экспорт `Router`, затем `routers('./src/routers')` сканирует каталог (в тестах можно передать массив инстансов; подхватываются только `*.router.ts`):

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});
```

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger、language、proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

| Express                           | aomex                                                       |
| --------------------------------- | ----------------------------------------------------------- |
| `Router({ mergeParams })`         | path-параметры объявляй в `params()` **этого** маршрута                  |
| `router.route('/x').get().post()` | отдельно `router.get` / `router.post`                           |
| `app.use('/v1', v1Router)`        | `new Router({ prefix: '/v1' })` или несколько файлов с prefix              |
| fallback middleware на 404                    | несовпавший маршрут обрабатывает фреймворк; «ресурс не найден» в бизнесе — `ctx.throw(404)` |

Mount на уровне метода и маршрута, поля docs, отключение маршрута — см. [маршруты API](/ru/web/router).

## Чтение запроса: headers, IP, сырой query

При переносе middleware или логов сверь имена полей:

| Express                       | aomex (часто)                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------- |
| `req.method` / `req.url`      | `ctx.request.method` / поля пути (ориентируйся на типы)                         |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']`                                         |
| `req.ip`                      | `ctx.request.ip` (зависит от `proxyIP`)                                            |
| `req.query` (без валидации)         | бизнес-вход — `ctx.query` после `query()`; сырой широкий тип — `ctx.request.query` |
| `req.params`                  | `ctx.params` после `params()`                                           |
| `req.body`                    | `ctx.body` после `body()`                                               |

::: warning
Без `query()` / `body()` / `params()` не считай `ctx.request.*` уже провалидированным бизнес-входом — тип широкий, автоматического 400 не будет.
:::

## Валидация входа

Express сам не валидирует. Обычно пишут руками или вешают Zod / celebrate / express-validator:

```typescript
app.get('/users', async (req, res) => {
  const page = Number(req.query.page) || 1;
  const size = Math.min(Number(req.query.size) || 10, 50);
  res.json({ page, size, items: [] });
});

app.post('/users', async (req, res) => {
  const username = String(req.body?.username ?? '');
  if (username.length < 2) {
    res.status(400).json({ message: 'username invalid' });
    return;
  }
  res.status(201).json({ username });
});
```

В aomex правила вешай на mount маршрута; после прохождения типы сужаются, при ошибке автоматически **400**, **в action не заходят**:

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:14]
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

router.post('/', {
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

Path-параметры тоже сначала валидируй:

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:8]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Если пагинация общая для нескольких list-эндпоинтов — вынеси в `src/schemas/*.schema.ts` и `query(listQuerySchema)`. См. [query string](/ru/web/query) · [тело запроса](/ru/web/body) · [path-параметры](/ru/web/params) · [валидаторы](/ru/validators/).

Загрузка файлов в Express часто через multer; в aomex — [загрузка файлов attach](/ru/web/attach) (`rule.file()`), не накидывай ещё один multer на тот же маршрут.

## Middleware

В Express — `(req, res, next)`; ошибки часто через `next(err)`. В aomex — onion `(ctx, next)`: **обязательно `await next()`**, отказ бизнеса — `ctx.throw` / throw, не через `next(err)`.

Express:

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex — при навешивании полей на ctx объяви дженерик, иначе action не получит автодополнение:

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

На весь сайт (до `routers`):

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middlewares/request-id';
import { logger } from '@/services/logger.service';

const app = new WebApp({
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

Если группе ресурсов нужен логин — [`@aomex/auth`](/ru/plugins/auth) (не вешай самописный JWT / Express-middleware, который смотрит только кастомный заголовок):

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

| Куда вешать              | Когда                                        |
| ------------------- | ----------------------------------------------- |
| `WebApp.mount`      | CORS, access log, requestId, formatError          |
| `Router({ mount })` | вся группа `/admin` должна быть залогинена (пример выше)                     |
| `mount` одной маршрута  | свой body/query этой маршрута или `auth.authorize(...)` |

Уровни, `.skip`, слияние типов — [middleware](/ru/core/middleware). Стратегии — [аутентификация](/ru/plugins/auth).

::: warning
Не вставляй Express-middleware как есть через `mount: [expressCors()]` в aomex — сигнатура `req/res/next`, без слияния Props. Перепиши в `middleware.web` или в обёртке читай `ctx.request`, вызывай `ctx.send`. Официальные CORS / Helmet / сжатие — ставь соответствующие пакеты `@aomex/*`.
:::

## Ответ и ошибки

| Express                                    | aomex                                                          |
| ------------------------------------------ | -------------------------------------------------------------- |
| `res.json(data)`                           | `ctx.send(data)` (по умолчанию 200)                                   |
| `res.status(201).json(data)`               | `ctx.send(201, data)`                                          |
| `res.sendStatus(204)`                      | `ctx.send(204)`                                                |
| `res.type('html').send(html)`              | отправляй по возможностям [ограничения ответа](/ru/web/response); лучше явно указать статус и тип |
| `res.redirect(302, '/x')`                  | `ctx.redirect('/x')` (без статуса по умолчанию 302)                   |
| `next(err)` / `res.status(404).json(...)`  | `ctx.throw(404, 'не найдено')`                                     |
| центральный `app.use((err, req, res, next) => …)` | [formatError](/ru/web/errors)                                  |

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

Единый JSON envelope ошибок: вешай `formatError` **снаружи** `routers`, ближе к началу. Когда нужно ограничить успешное тело и отразить в OpenAPI — [response()](/ru/web/response).

## Асинхронность и распространение ошибок

В Express 4 async-throw часто требует обёртки или `express-async-errors`, иначе это необработанный rejection. В aomex action / middleware распространяют Promise; непойманное уходит в обработку ошибок приложения и в `logger`.

| Сценарий                 | Рекомендация                                           |
| -------------------- | ---------------------------------------------- |
| Ресурс не найден, недостаточно прав | `ctx.throw(404` / `403, '…')` |
| Провал валидации             | отдай `query`/`body`/`params`, не пиши 400 вручную     |
| Программная ошибка, сбой драйвера   | можно бросить Error — фреймворк запишет 5xx; стек клиенту не отдавай |

## Статика и CORS

| Express                    | aomex                                |
| -------------------------- | ------------------------------------ |
| `express.static('public')` | [статические файлы](/ru/plugins/serve-static) |
| пакет `cors`                  | [CORS](/ru/plugins/cors)        |

Вешай в `WebApp.mount` (или нужный Router), следи за порядком относительно `routers`.

## Вместе с Console

В Express-проектах часто есть `scripts/migrate.js`, отдельные `bin/`. В aomex это можно оформить как [команды Console](/ru/console/), **общие** с Web `services` / `schemas` — без двух наборов валидации и доступа к данным. Расписание — [Cron](/ru/plugins/cron).

## Дальше

1. [Вход Web-приложения](/ru/web/) — обязательные поля, порядок mount, shutdown, лимит body
2. [Маршруты API](/ru/web/router) — prefix, mount на уровне метода, docs
3. [Валидаторы](/ru/validators/) — как `rule.*` сужает типы
4. [Сервисный слой](/ru/core/service) — вынеси работу с БД из action
5. [Аутентификация](/ru/plugins/auth) — вместо самописного JWT middleware
6. Сопоставление с другими фреймворками — [обзор миграции](/ru/migrate/)
