---
outline: deep
---

# Миграция с Egg

[Egg](https://www.eggjs.org/) и похожие фреймворки по соглашению собирают приложение через каталоги, экспортируемые Controller, `config.*.js` и объекты расширений фреймворка. При переносе на aomex сначала сопоставьте эти имена:

| Egg | aomex |
| --- | --- |
| Загрузка фреймворка + старт по соглашению | Явный `new WebApp` + `listen` |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts` (путь и обработчик в одном файле) |
| `config.middleware = ['a','b']` | Массив `mount` у `WebApp` или `Router` |
| `ctx.service.user` | `import { services }`, затем `await services.user` |
| `ctx.body = …` | `ctx.send` |
| `app/schedule` | Console + [Cron](/ru/console/cron) |
| Плагин вешает возможности на `ctx` | Пакеты `@aomex/*`, проектный middleware или Service |

Сначала создайте проект aomex по [быстрой установке](/ru/starting/installation), на главной должно быть `Hello World`, Docker оставьте запущенным. Потом откройте старый проект Egg и зафиксируйте самый простой запрос из `app/controller`. Генератор уже заменил старт по соглашению явными файлами. Сначала убедитесь, что `src/web.ts` поднимается, потом переносите Controller. Порядок по всему репозиторию — в [обзоре миграции](/ru/migrate/).

## Как сопоставить каталоги

| Egg | Рекомендация в aomex |
| --- | --- |
| `app.js` / старт фреймворка | `src/web.ts`, `src/cli.ts` |
| `config/config.default.js` | Опции `WebApp` + [переменные окружения](/ru/core/env) + `.env` |
| `app/router.js` | Пути регистрируются в каждом файле Router |
| `app/controller/**` | `src/routers/**` |
| `app/service/**` | `src/services/**` |
| `app/middleware/**` | `src/middleware/**`, затем повесить в mount |
| `app/extend/context.js` | Middleware вешает поля на ctx. Расширять объявление типов имеет смысл только для полей, нужных на весь сайт |
| `app/schedule/**` | Команды Console + [Cron](/ru/console/cron) |
| `agent.js` | Фоновые задачи через Console или отдельный процесс |

## Явный вход вместо списка middleware в config

Egg загружает конфиг силами фреймворка, `listen` вы почти не вызываете сами:

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

В aomex приложение создаётся явно во входе. Сгенерированный `src/web.ts` уже содержит обязательные пункты. По необходимости можно дописать лимит тела, например JSON на весь сайт не больше `1mb`. Откройте `src/web.ts` и в `new WebApp({ ... })` рядом с `mount` добавьте `body` (logger / language / proxyIP не удаляйте):

```typescript
body: {
  payload: { maxSize: '1mb' },
},
```

Полный минимальный вход для сопоставления ниже. В работе по-прежнему опирайтесь на файл генератора:

```typescript
// Только для сопоставления. В работе правьте src/web.ts, который сгенерировал каркас.
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:10]
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: { maxSize: '1mb' },
  },
  mount: [withRequestId, routers('./src/routers')],
});

app.listen(Number(process.env.PORT) || 3000);
```

Генератор на самом деле слушает `configs.http_port`, по умолчанию читает переменную окружения `PORT`, если её нет — `3000`.

| config Egg | aomex |
| --- | --- |
| `exports.middleware` | Порядок массива `mount`. Чем ближе к началу, тем раньше встречает запрос |
| `exports.proxy` | `proxyIP`. Локально можно `detect`, на проде меняйте на `specify` |
| `bodyParser.jsonLimit` | `body.payload.maxSize` |
| `exports.security.csrf` | При необходимости повесьте [CSRF](/ru/web/security/csrf) |
| `exports.cors` | [CORS](/ru/web/middleware/cors). Генератор обычно уже повесил |
| `config.local.js` / `config.prod.js` | `.env` + `src/configs/`. См. [переменные окружения](/ru/core/env) |

Если тело больше `maxSize`, клиент получит **413**, в action запрос не войдёт. Полный набор полей — на странице [вход Web-приложения](/ru/web/). После правки `pnpm start`: на главной по-прежнему должно быть `Hello World`.

## router.js и Controller свернуть в файл Router

В Egg обычно так:

```javascript
// app/router.js
module.exports = (app) => {
  const { router, controller } = app;
  router.get('/users', controller.user.index);
  router.get('/users/:id', controller.user.show);
  router.post('/users', controller.user.create);
};
```

```javascript
// app/controller/user.js
exports.index = async (ctx) => {
  const page = Number(ctx.query.page) || 1;
  ctx.body = { page, items: await ctx.service.user.list(page) };
};

exports.show = async (ctx) => {
  const user = await ctx.service.user.find(ctx.params.id);
  if (!user) {
    ctx.throw(404, 'Пользователь не найден');
  }
  ctx.body = user;
};

exports.create = async (ctx) => {
  const user = await ctx.service.user.create(ctx.request.body);
  ctx.status = 201;
  ctx.body = user;
};
```

В aomex путь и обработчик пишутся в одном файле, таблицу «router.js указывает на controller» больше не ведёте. `routers('./src/routers')` сам находит эти файлы.

Сначала напишите версию без базы, чтобы сразу проверить. Позже, в разделе про слой сервисов, замените на Service.

Создайте `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send({
      page: ctx.query.page,
      items: [{ id: 1, name: 'Ada' }],
    });
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    if (ctx.params.id !== 1) {
      return ctx.throw(404, 'Пользователь не найден');
    }
    ctx.send({ id: 1, name: 'Ada' });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { id: 1, username: ctx.body.username });
  },
});
```

В Egg присвоение `ctx.body` уже отправляет ответ. В aomex обязательно `ctx.send`. Одно только `ctx.body = …` по старому привычному способу не сработает.

Проверка:

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

Должны соответственно увидеть: список с `page: 2`, объект пользователя, 404, 422, 201.

Имя файла должно быть `*.router.ts`, и должен быть `export const router = new Router(...)`. Иначе сканер каталога маршрут не повесит, запрос даст 404. См. [маршруты API](/ru/web/router).

## Список middleware заменить массивом mount

Egg:

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

exports.requestId = {
  enable: true,
};
```

В aomex порядок пишется в `mount`. Логику, которая нужна только одной группе URL, не кладите на весь сайт.

Сначала сделайте requestId. Создайте `src/middleware/request-id.md.ts`:

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

Откройте `src/web.ts` и в существующий `mount` перед `routers('./src/routers')` добавьте `withRequestId`. Минимальное сопоставление:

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

Если вход нужен только для `/admin`, используйте [`@aomex/auth`](/ru/web/auth/). Не пишите в mount имя `auth` из конфига Egg как есть. Генератор по умолчанию отмечает Bearer. Если при создании выбрали «нет»:

```bash
pnpm add @aomex/auth
```

Сначала токен разработки, чтобы было удобно curl:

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

`match` / `ignore` из Egg можно заменить так: разнести публичный Router и закрытый Router; или добавить middleware `.skip(...)`. skip влияет только на то, выполнится ли эта проверка для запроса, и не убирает «уже вошёл» из типов. requestId, аудит и подобный middleware, не связанный со входом, оставляйте обычным middleware, см. [middleware](/ru/core/middleware). Стратегии — на странице [аутентификация](/ru/web/auth/).

## `ctx.service` заменить слоем сервисов

Service в Egg по соглашению лежит в `app/service` и в рантайме вешается на `ctx.service`:

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

В aomex нет свойства `service` на ctx. Нужно явно `import { services }`.

Создайте `src/services/user.service.ts`:

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async list(page: number) {
    return [{ id: 1, name: 'Ada', page }];
  }

  async find(id: number) {
    if (id === 1) {
      return { id, name: 'Ada' };
    }
    return null;
  }

  async create(input: { username: string }) {
    return { id: 1, ...input };
  }
}
```

Откройте `src/services/index.ts`, оставьте существующие ключи и добавьте:

```typescript
user: () => import('./user.service.js'),
```

Замените весь файл `src/routers/user.router.ts` на версию через слой сервисов:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    const items = await services.user.list(ctx.query.page);
    ctx.send({ page: ctx.query.page, items });
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.find(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'Пользователь не найден');
    }
    ctx.send(user);
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    const user = await services.user.create(ctx.body);
    ctx.send(201, user);
  },
});
```

Снова прогоните curl из прошлого раздела — результат должен совпасть. Методы `services.user` снаружи всегда вызывайте с `await`. Жизненный цикл — на странице [слой сервисов](/ru/core/service). Если продолжить писать `ctx.service.user`, будет ошибка типа или сбой в рантайме. Если сами сделать `new UserService()` и не зарегистрировать, при остановке фреймворк этот экземпляр не обработает.

## Проверку больше не писать в Controller

В Egg часто проверяют руками в controller или через плагин:

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

В aomex правила кладутся в mount, при ошибке автоматически 422. `query()` / `params()` / `body()` в файлах маршрутов выше уже так написаны. Если правило нужно в нескольких местах, вынесите в `src/schemas/*.schema.ts`:

```typescript
// src/schemas/user.schema.ts
import { rule, schema } from '@aomex/common';

export const listUsersSchema = schema({
  page: rule.int().min(1).default(1),
  keyword: rule.string().optional(),
});
```

На маршруте:

```typescript
mount: [query(listUsersSchema)],
```

См. [валидаторы](/ru/validators/) · [schema](/ru/validators/schema).

## Как сопоставить ответ и ошибку

| Egg | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)` |
| `ctx.throw(404)` | `ctx.throw(404, '…')` |
| `ctx.redirect` | `ctx.redirect` |
| Единый middleware ошибок | [formatError](/ru/web/errors) |

В `src/web.ts` генератора обычно уже повешен formatError. С ним внешнее тело `ctx.throw` становится JSON.

## Плагины, расширения и Cron

| Egg | aomex |
| --- | --- |
| Плагин вешает возможности на `ctx` / `app` | `@aomex/*`, проектный middleware или Service |
| `app/extend/helper.js` | Обычные утилиты, просто `import`, на ctx вешать не нужно |
| `app/extend/context.js` | Предпочтительнее вешать поля на ctx через middleware |
| `app/schedule` | [Cron](/ru/console/cron) на Console |
| `egg-scripts` / кластер | [несколько процессов и масштабирование](/ru/advanced/cluster) |

Команды и HTTP могут делить одну и ту же `services`. Скрипты миграции и сброс кэша удобно сделать [командами Console](/ru/console/). После переноса HTTP откройте ещё один терминал и выполните `pnpm aomex hello`, чтобы убедиться, что вход команд доступен. Сопоставление с другими фреймворками — в [обзоре миграции](/ru/migrate/).
