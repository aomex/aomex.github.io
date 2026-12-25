---
outline: deep
---

# Миграция с Express

[Express](https://expressjs.com/) — распространённый HTTP-фреймворк для Node.js: пути регистрируете через `app.get`, в `(req, res, next)` читаете запрос и пишете ответ. На этой странице этот стиль сопоставляется с aomex: вход становится `WebApp`, маршруты разносятся по файлам `Router`, проверка уходит в mount, ответ пишется через `ctx.send`. Функции вроде запросов к базе и расчёта цен чаще всего можно вызывать прямо в action или убрать в [слой сервисов](/ru/core/service).

В каком порядке переносить весь репозиторий — в [обзоре миграции](/ru/migrate/).

Сначала создайте проект aomex по [быстрой установке](/ru/starting/installation), убедитесь, что `http://localhost:3000` показывает `Hello World`, Docker оставьте запущенным. Потом откройте старый проект Express и выберите самый простой GET как первую правку. Генератор уже написал logger, language, proxyIP в `src/web.ts`. Пока переносите, эти три пункта не удаляйте: без любого из них TypeScript выдаст ошибку, и сервис не поднимется.

## Вход приложения сопоставить с WebApp

В Express обычно создают `app`, вешают глобальный middleware и вызывают `listen`:

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

В aomex используете `new WebApp`. **logger, language, proxyIP обязательны.** Маршруты вешаются через `mount`, а не разрозненными вызовами `app.use('/users', userRouter)`.

Откройте сгенерированный `src/web.ts` — увидите похожую структуру (сколько middleware, зависит от опций при создании). При переносе маршрутов сначала проверьте, что в конце есть этот пункт:

```typescript
mount: [routers('./src/routers')],
```

Ниже минимальный вход для сопоставления, чтобы было видно три обязательных пункта. Файл генератора полнее; в повседневной работе правьте файл генератора и не перекрывайте им уже повешенные CORS, формат ошибок и другой middleware.

```typescript
// Только для сопоставления. В работе правьте src/web.ts, который сгенерировал каркас; этим файлом его не перекрывайте.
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

| Express | aomex | Пояснение |
| --- | --- | --- |
| `express.json()` | [body()](/ru/web/body) на маршруте | Разбор объявляется на интерфейсе. Общий лимит размера — `body.payload.maxSize` у `WebApp` |
| `app.set('trust proxy', …)` | `proxyIP` | Определяет `ctx.request.ip`. Локально можно `detect`; на проде по числу слоёв обратного прокси меняйте на `specify` |
| `morgan` / свой журнал доступа | [Журнал доступа](/ru/web/middleware/access-log) | Вешается в `mount`, по порядку перед `routers` |
| Процесс сам завершает работу по SIGTERM | Остановка приложения + освобождение сервисов | См. [вход Web-приложения](/ru/web/) · [слой сервисов](/ru/core/service) |

`language` управляет текстами фреймворка, например при ошибке проверки; многоязычность бизнеса на страницах — в [i18n приложения](/ru/advanced/i18n). `proxyIP: { mode: 'detect' }` удобен локально. Если на проде впереди Nginx и оставить detect, клиент может подделать заголовки проксирования, и IP в логах и антифроде будет неверным. Прод-запись — на странице [вход Web-приложения](/ru/web/). Пока `pnpm start` крутится, в браузере на главной по-прежнему `Hello World` — значит вход не сломан.

## Записать один GET как файл Router

Express может повесить обработчик прямо на `app` или вынести `express.Router()`:

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

В aomex на предметную область один файл `*.router.ts`, который экспортирует Router с именем `router`. `routers('./src/routers')` сканирует этот каталог. Если имя файла неверное или Router не экспортирован, путь не появится.

Создайте `src/routers/user.router.ts` и вставьте:

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});
```

`prefix: '/users'` соответствует `app.use('/users', users)` в Express. Путь `'/'` в файле в итоге даёт `/users`.

Если `pnpm start` крутится, после сохранения обычно будет перезагрузка. Откройте в браузере [http://localhost:3000/users](http://localhost:3000/users), должно быть:

```json
[{ "id": 1, "name": "Ada" }]
```

Можно и так:

```bash
curl -i http://localhost:3000/users
```

| Express | aomex |
| --- | --- |
| `Router({ mergeParams: true })` | Параметры пути объявляются в `params()` этого маршрута |
| `router.route('/x').get().post()` | Пишите `router.get` / `router.post` отдельно |
| `app.use('/v1', v1Router)` | `new Router({ prefix: '/v1' })` или несколько файлов с префиксом |
| Middleware «на 404 в конце» | Несовпавшие пути обрабатывает фреймворк. Если «этой записи нет» по бизнесу — `ctx.throw(404, '…')` |

Если написать `export const users = new Router()`, сканер это не узнает, `/users` даст 404. Без `ctx.send` клиент не получит JSON. Mount на уровне метода и маршрута, поля документации, временное отключение маршрута — на странице [маршруты API](/ru/web/router).

## На какой стороне ctx лежат поля запроса

При переносе middleware или логов ищите поля по таблице:

| Express | aomex |
| --- | --- |
| `req.method` / `req.url` | `ctx.request.method` / `ctx.request.url` |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']` |
| `req.ip` | `ctx.request.ip` (зависит от `proxyIP`) |
| `req.query` (без проверки) | Для бизнеса — `ctx.query` после `query()`. Сырое значение в `ctx.request.query` |
| `req.params` | `ctx.params` после `params()` |
| `req.body` | `ctx.body` после `body()` |

Если `query()` / `body()` / `params()` не повешены, не считайте `ctx.request.*` уже проверенным бизнес-вводом. Типы там широкие, и 422 сам не вернётся.

## Ручной разбор заменить проверкой на маршруте

Сам Express ничего не проверяет. Обычно пишут руками или вешают другую библиотеку:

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

В aomex правила вешаются на mount маршрута. После успешной проверки типы сужаются; при ошибке автоматически **422**, в action запрос не войдёт.

Замените весь файл `src/routers/user.router.ts` на:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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

Проверка:

```bash
curl -i 'http://localhost:3000/users'
curl -i 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=abc'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a"}'
```

Без параметров `page` равен `1`; `page=abc` даёт 422; корректный POST — 201; слишком короткое имя — 422.

Параметры пути тоже сначала проверяются. Добавьте в тот же файл маршрута:

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

И добавьте `params` в import в начале файла:

```typescript
import { body, params, query, Router } from '@aomex/web';
```

`/users/1` должен вернуть `{"id":1}`; `/users/abc` — 422.

Если несколько списков делят пагинацию, вынесите поля в `src/schemas/*.schema.ts` и пишите `query(listQuerySchema)`. См. [строка запроса](/ru/web/query) · [тело запроса](/ru/web/body) · [параметры пути](/ru/web/params) · [валидаторы](/ru/validators/). Загрузку файлов в Express часто делают через multer; в aomex — [загрузка файлов attach](/ru/web/attach) (`rule.file()`). Не вешайте multer поверх того же маршрута.

## Middleware Express переписать на `(ctx, next)`

Middleware Express — `(req, res, next)`, при ошибке часто вызывают `next(err)`. В aomex это `(ctx, next)`: если следующая логика должна продолжиться, обязательно `await next()`. Отказ по бизнесу — `ctx.throw`, больше не `next(err)`.

Express:

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex: когда вешаете поле на ctx, объявите имя и тип через дженерик, иначе следующий action не сможет дополнить имя.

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

Чтобы повесить на весь сайт, откройте `src/web.ts` и в существующий массив `mount` перед `routers('./src/routers')` добавьте `withRequestId`. Не удаляйте остальные пункты, которые уже положил генератор. Полное минимальное сопоставление:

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

После глобальной установки, если на ctx добавили поле, в `src/web.ts` оставьте `declare module '@aomex/web'` из генератора: иначе в рантайме `ctx.requestId` есть, а редактор его не знает. См. [вход Web-приложения](/ru/web/).

Если группе ресурсов нужен вход, используйте [`@aomex/auth`](/ru/web/auth/). Не оставляйте самописный JWT и не вешайте Express-middleware, который смотрит только свой заголовок. Генератор по умолчанию отмечает Bearer — тогда `@aomex/auth` уже установлен. Если при создании выбрали «нет», в корне проекта выполните:

```bash
pnpm add @aomex/auth
```

Чтобы сразу проверить curl, `onLoaded` ниже принимает захардкоженный токен разработки. После подключения настоящей таблицы пользователей замените на запрос к базе.

Если `src/middleware/auth.md.ts` уже есть, правьте по содержимому ниже; если нет — создайте:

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

Создайте `src/routers/admin.router.ts`:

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

Проверка:

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
```

Первый запрос должен дать 401, второй — 200 и объект пользователя.

| Куда вешать | Когда |
| --- | --- |
| `mount` у `WebApp` | CORS, журнал доступа, requestId, formatError |
| `Router({ mount })` | Вся группа `/admin` требует входа (пример выше) |
| `mount` отдельного маршрута | Свои body / query этого маршрута или `auth.authorize(...)` |

Не кладите Express-middleware как есть в `mount` aomex. Сигнатура `req/res/next`, типы тоже не сливаются. Перепишите в middleware aomex или в обёртке читайте `ctx.request` и вызывайте `ctx.send`. Официальные CORS / Helmet / сжатие ставятся соответствующими пакетами `@aomex/*`. Другие уровни — на странице [middleware](/ru/core/middleware). Стратегии — на странице [аутентификация](/ru/web/auth/).

## Как писать ответ и ошибку

| Express | aomex |
| --- | --- |
| `res.json(data)` | `ctx.send(data)` (по умолчанию 200) |
| `res.status(201).json(data)` | `ctx.send(201, data)` |
| `res.sendStatus(204)` | `ctx.send(204)` |
| `res.redirect(302, '/x')` | `ctx.redirect('/x')` (без кода состояния по умолчанию 302) |
| `next(err)` / `res.status(404).json(...)` | `ctx.throw(404, 'Не найдено')` |
| Центральный `app.use((err, req, res, next) => …)` | [formatError](/ru/web/errors) |

Запишите «взять пользователя по id» в виде, который можно вставить. Объедините функцию и маршрут с `src/routers/user.router.ts` (если `GET /:id` уже есть, замените этим фрагментом):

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

Должны соответственно получиться 200, 404 и 422. В `src/web.ts` генератора обычно уже повешен `formatError` (экспорт называется `globalErrorRewrite`). С ним ошибки становятся JSON; без него по умолчанию чистый текст. Единая обёртка — на странице [формат ошибок](/ru/web/errors). Если нужно ограничить успешное тело и записать его в OpenAPI, дополнительно повесьте [response()](/ru/web/response).

Ошибки, брошенные в асинхронной функции, aomex передаёт как Promise; непогашенные пишутся в `logger`. Ресурса нет, прав не хватает — `ctx.throw`. Ошибку проверки оставляйте `query` / `body` / `params`, руками 422 писать не нужно. Ошибку программиста можно бросить как `Error`: фреймворк запишет её как 5xx, но стек клиенту не возвращайте.

## Статические файлы, CORS и Console

| Express | aomex |
| --- | --- |
| `express.static('public')` | [Статические файлы](/ru/web/middleware/serve-static) |
| пакет `cors` | [CORS](/ru/web/middleware/cors) |

Генератор обычно уже вешает CORS. Всё кладите в `mount` у `WebApp` (или нужного Router) и ставьте перед `routers`.

В проектах Express часто есть `scripts/migrate.js` и отдельный `bin/`. В aomex это можно сделать [командами Console](/ru/console/), которые делят `services` / `schemas` с Web. Cron — на странице [Cron](/ru/console/cron). После переноса HTTP откройте ещё один терминал и выполните `pnpm aomex hello`, чтобы убедиться, что вход команд на месте. Сопоставление с другими фреймворками — в [обзоре миграции](/ru/migrate/).
