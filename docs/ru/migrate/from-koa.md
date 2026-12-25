---
outline: deep
---

# Миграция с Koa

[Koa](https://koajs.com/) обрабатывает HTTP через middleware-«луковицу» и `ctx`. Если вы уже привыкли к `await next()`, этот слой покажется знакомым. При переносе на aomex ответ пишется через `ctx.send`. Проверка уходит в mount маршрута. Когда вешаете поле на ctx, пишите дженерик. Маршруты вешаются по файлам через `routers('./src/routers')`, вместо ручного списка `app.use(router.routes())`.

Сначала создайте проект aomex по [быстрой установке](/ru/starting/installation), убедитесь, что на главной `Hello World`, Docker оставьте запущенным. Потом откройте старый проект Koa и выберите GET без входа. Генератор уже написал logger, language, proxyIP в `src/web.ts` — пока не удаляйте. Порядок по всему репозиторию — в [обзоре миграции](/ru/migrate/).

## Вход приложения сопоставить с WebApp

Koa:

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

Сгенерированный `src/web.ts` уже содержит обязательные пункты ниже. При переносе сначала проверьте, что в конце `mount` есть `routers('./src/routers')`:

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

| Koa | aomex | Пояснение |
| --- | --- | --- |
| `app.proxy = true` | `proxyIP` | `detect` удобен локально. На проде по числу слоёв обратного прокси используйте `specify` и явно укажите `header` и `hops` |
| `koa-bodyparser` / `koa-body` | [body()](/ru/web/body) на маршруте | Объявляется на интерфейсе. Общий лимит — `body.payload.maxSize` |
| `app.on('error', …)` | По умолчанию необработанные ошибки пишутся в `logger` | Чтобы сменить внешний JSON ошибок — [formatError](/ru/web/errors); не меняйте тело ответа только в событии error |
| Сами обрабатываете SIGTERM | Цепочка остановки приложения | См. [вход Web-приложения](/ru/web/) |

`language` управляет текстами фреймворка при ошибке проверки; многоязычность бизнеса — в [i18n приложения](/ru/advanced/i18n). После `pnpm start` на главной по-прежнему `Hello World` — значит вход поднимается.

## `@koa/router` свернуть в файл Router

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

В aomex каждый файл экспортирует один `Router`, ответ обязательно через `ctx.send`. Параметры пути сначала проверяются `params()`.

Создайте `src/routers/user.router.ts`:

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

router.get('/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Проверьте, что в `src/web.ts` уже есть:

```typescript
mount: [routers('./src/routers')],
```

Проверка:

```bash
curl -i http://localhost:3000/users
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/abc
```

Первые два должны дать 200 JSON; `/users/abc` — 422.

| `@koa/router` | aomex |
| --- | --- |
| опция `prefix` | `Router({ prefix })` |
| `router.use(middleware)` | `Router({ mount: [...] })` |
| один `router.get(path, mw1, mw2, handler)` | Объектная форма: `mount: [mw1, mw2]` + `action` |
| `allowedMethods()` | Неразрешённые методы обрабатывает фреймворк, ещё один слой не нужен |
| Несколько `app.use(a.routes())` | Сканирование каталога, или в тестах `routers([a, b])` |

Одно только `ctx.body = …` в aomex не отправит ответ так, как в Koa. Везде меняйте на `ctx.send` / `ctx.throw` / `ctx.redirect`. Подробности — на странице [маршруты API](/ru/web/router).

## Сигнатура middleware похожа, типы нужно объявить

Сигнатура по-прежнему `(ctx, next)`, не забывайте `await next()`. Главное отличие от Koa: если только присвоить поле ctx и не написать дженерик, в рантайме поле есть, а TypeScript всё ещё считает, что его нет.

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

| Koa | aomex |
| --- | --- |
| `app.use(...)` | `mount` у `WebApp` |
| `router.use(...)` | `Router({ mount: [...] })` |
| `router.get(path, mw, handler)` | `mount` + `action` объекта этого маршрута |

Откройте `src/web.ts`, перед `routers('./src/routers')` добавьте `withRequestId` и допишите import. Не удаляйте пункты, которые уже положил генератор. Минимальное сопоставление:

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:4]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

Если глобальный mount повесил поле на ctx, в `src/web.ts` оставьте `declare module '@aomex/web'`. См. [вход Web-приложения](/ru/web/). Отдельная страница про middleware: [middleware](/ru/core/middleware).

Если у вас уже есть middleware Koa, который «только читает header, пишет лог и не меняет тело ответа», при переносе обычно правят два места: чтение полей на `ctx.request.headers` и экспорт как middleware aomex. По-настоящему трудоёмко — собрать проверку, размазанную по action, в `rule`. Middleware Koa нельзя класть как есть в `mount` aomex. Официальные CORS, сжатие, Helmet, лимит запросов берите из соответствующих пакетов `@aomex/*`.

## Параметры больше не разбирать в action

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

Замените на валидаторы в mount. Список и создание в `src/routers/user.router.ts` поменяйте на:

```typescript
// Допишите эти import в src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

router.get('/', { // [!code focus:12]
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

Проверка:

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i 'http://localhost:3000/users?page=0'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

`default(1)` делает так, что даже без page тип всё равно обязательный number. Без `query()` есть только более широкий `ctx.request.query` — не считайте его надёжным вводом. `page=0` должен дать 422. Строка запроса — [строка запроса](/ru/web/query), JSON / форма — [тело запроса](/ru/web/body), `:id` — [параметры пути](/ru/web/params), загрузка — [загрузка файлов](/ru/web/attach), переиспользуемая таблица полей — [schema](/ru/validators/schema).

## Как сопоставить ответ и ошибку

| Koa | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)` |
| `ctx.status = 204` | `ctx.send(204)` |
| `ctx.throw(404, 'msg')` | `ctx.throw(404, 'msg')` (как было) |
| `ctx.redirect('/x')` | `ctx.redirect('/x')` |
| `ctx.set('X-Foo', '1')` | `ctx.response.setHeader(...)` (ориентируйтесь на подсказки типов в редакторе) |
| Сборка JSON в `app.on('error')` | Предпочтительнее [formatError](/ru/web/errors) |

Запишите «взять пользователя по id» в виде, который можно вставить. Слейте содержимое ниже в `src/routers/user.router.ts`, заменив прежний `GET /:id`:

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

Должны соответственно получиться 200, 404 и 422. Если форма успешного тела должна попасть в документацию — [response()](/ru/web/response). Если весь сайт оборачивается в `{ code, data }` — [envelope](/ru/web/envelope).

## Вход перевесить на `@aomex/auth`

`koa-session` и самописный JWT-middleware из Koa сопоставляются с [`@aomex/auth`](/ru/web/auth/) (Bearer / Session / JWT / API Key). Генератор по умолчанию отмечает Bearer. Если при создании выбрали «нет»:

```bash
pnpm add @aomex/auth
```

Чтобы сразу проверить, ниже принимается токен разработки `dev-token`. После подключения таблицы пользователей поменяйте `onLoaded`.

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

Должны соответственно получиться 401 и 200. Подробности стратегий — на странице [аутентификация](/ru/web/auth/).

## Запросы к базе убрать в слой сервисов

В проектах Koa доступ к данным часто пишут прямо в файле маршрута или в `ctx.state`. После переноса на aomex лучше убрать это в Service и зарегистрировать через `combineServices`, чтобы Console / Cron вызывали те же методы.

Сначала положите пример без базы, чтобы прогнать. Создайте `src/services/user.service.ts`:

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

Откройте `src/services/index.ts` и в уже существующий `combineServices({ ... })` добавьте строку (старые ключи оставьте, `passport` и прочее не удаляйте):

```typescript
user: () => import('./user.service.js'),
```

Потом поменяйте маршрут:

```typescript
// GET / в src/routers/user.router.ts
import { services } from '@/services';

router.get('/', {
  action: async (ctx) => { // [!code focus:4]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

Снова откройте `/users` в браузере — должен появиться массив пользователей. См. [слой сервисов](/ru/core/service). Если сами сделать `new UserService()` и не зарегистрировать, при остановке фреймворк этот экземпляр не обработает. В рабочем коде фабрика ленивой загрузки остаётся в виде `() => import('./user.service.js')`. Сопоставление с другими фреймворками — в [обзоре миграции](/ru/migrate/).
