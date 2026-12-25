---
outline: deep
---

# Миграция с Egg

Egg (и похожие конвенционные enterprise-фреймворки) организует приложение через соглашения о каталогах, `exports` Controller, `config.*.js` и объекты расширений фреймворка. При переносе на aomex:

| Egg                                | aomex                                             |
| ---------------------------------- | ------------------------------------------------- |
| загрузка фреймворка + конвенционный старт                | явный `new WebApp` + `listen`                      |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts` (путь и action в одном файле) |
| `config.middleware = ['a','b']`    | массивы `WebApp.mount` / `Router.mount`              |
| `ctx.service.user`                 | `import { services }` + `await services.user`     |
| `ctx.body = …`                     | `ctx.send`                                        |
| `app/schedule`                     | Console + [Cron](/ru/console/cron)                |
| плагин Egg вешает возможности на `ctx`            | пакеты `@aomex/*`, проектный middleware или Service               |

Общая картина — [обзор миграции](/ru/migrate/). Если проекта aomex ещё нет — сначала [быстрая установка](/ru/starting/installation).

## Что сделаешь на этой странице

1. Заменишь конвенционный старт и список middleware в `config` явным entry
2. Соберёшь `router.js` + Controller в файлы Router
3. Заменишь `ctx.service` на `combineServices`
4. Сопоставишь валидацию и `ctx.body` с mount / `ctx.send`
5. Сверишь плагины, расписание и мультипроцесс

## Как сопоставить каталоги

| Egg                        | Рекомендация aomex                                              |
| -------------------------- | ------------------------------------------------------- |
| `app.js` / старт фреймворка        | `src/web.ts`, `src/cli.ts`                              |
| `config/config.default.js` | опции `WebApp` + [переменные окружения](/ru/core/env) + `.env`       |
| `app/router.js`            | регистрация путей внутри каждого файла Router                              |
| `app/controller/**`        | `src/routers/**`                                        |
| `app/service/**`           | `src/services/**`                                       |
| `app/middleware/**`        | `src/middleware/**`, затем в mount                      |
| `app/extend/context.js`    | `middleware.web<{…}>` или declare module (глобальные расширения — осторожно) |
| `app/schedule/**`          | Console commander + [Cron](/ru/console/cron)            |
| `agent.js`                 | обычно не нужен; фоновые задачи — Console / отдельный процесс               |

## Вход приложения и конфигурация

Egg загружает конфиг сам; `listen` ты редко пишешь сам:

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

В aomex приложение создаёшь явно во входе:

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:10]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' }, // 生产按反代用 specify
  body: {
    payload: { maxSize: '1mb' },
  },
  mount: [withRequestId, routers('./src/routers')],
});

app.listen(Number(process.env.PORT) || 3000);
```

| Egg config                           | aomex                                              |
| ------------------------------------ | -------------------------------------------------- |
| `exports.middleware`                 | порядок массива `mount` (раньше = внешнее)                     |
| `exports.proxy`                      | `proxyIP`                                          |
| `bodyParser.jsonLimit`               | `body.payload.maxSize`                             |
| `exports.security.csrf`              | пакеты вроде [CSRF](/ru/web/security/csrf), вешай в mount по необходимости        |
| `exports.cors`                       | [CORS](/ru/web/middleware/cors)                           |
| `config.local.js` / `config.prod.js` | `.env` + чтение env в коде; см. [переменные окружения](/ru/core/env) |

Полный список полей — [вход Web-приложения](/ru/web/).

## Маршруты: router + Controller → файл Router

Обычно в Egg:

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
    ctx.throw(404, '用户不存在');
  }
  ctx.body = user;
};

exports.create = async (ctx) => {
  const user = await ctx.service.user.create(ctx.request.body);
  ctx.status = 201;
  ctx.body = user;
};
```

В aomex путь и обработчик — в одном файле; таблицу соответствия «router.js → controller» больше не ведёшь:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:12]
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
      return ctx.throw(404, '用户不存在');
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

`routers('./src/routers')` находит файлы — аналог автозагрузки каталога controller в Egg. См. [маршруты API](/ru/web/router).

::: warning
В Egg присвоение `ctx.body` уже отправляет ответ; в aomex нужен `ctx.send`. Одно только `ctx.body = …` по старой привычке не сработает.
:::

## Массив middleware → mount

Egg:

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

// config/config.default.js 里还可配 match / ignore
exports.requestId = {
  enable: true,
};
```

aomex: порядок пиши в `mount`; то, что нужно только группе URL, в глобальный не клади:

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

new WebApp({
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

Если логин нужен только для `/admin` — [`@aomex/auth`](/ru/web/auth/), не тащи имя Egg-middleware `auth` как есть в mount:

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

requestId, аудит и прочий не-login middleware — через `middleware.web`, см. [middleware](/ru/core/middleware). Стратегии — [аутентификация](/ru/web/auth/).

`match` / `ignore` в Egg соответствуют: разнести публичный / приватный Router или `.skip((ctx) => …)` у middleware (учти: skip не меняет тип Props).

## ctx.service → сервисный слой

Service в Egg по соглашению в `app/service`, в рантайме на `ctx.service`:

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

aomex:

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  protected override async onInit(): Promise<void> {
    // 预热连接…
  }

  async list(page: number) {
    return [{ id: 1, name: 'Ada', page }];
  }

  async find(id: number) {
    return { id, name: 'Ada' };
  }

  async create(input: { username: string }) {
    return { id: 1, ...input };
  }
}
```

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  {
    user: () => import('@/services/user.service'),
  },
  // { eager: ['user'] },
);
```

Магического `service` на ctx нет — явный `import { services }`. Lifecycle и eager — [сервисный слой](/ru/core/service).

## Валидация входа

В Egg часто пишут в controller руками или через egg-validate:

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

В aomex правила в mount; при ошибке автоматически **422**:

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

Повторное использование — в `src/schemas/*.schema.ts`. См. [валидаторы](/ru/validators/).

## Ответ и ошибки

| Egg                             | aomex                         |
| ------------------------------- | ----------------------------- |
| `ctx.body = data`               | `ctx.send(data)`              |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)`         |
| `ctx.throw(404)`                | `ctx.throw(404, '…')`         |
| `ctx.redirect`                  | `ctx.redirect`                |
| единый error middleware                  | [formatError](/ru/web/errors) |

## Плагины, расширения и расписание

| Egg                               | aomex                                               |
| --------------------------------- | --------------------------------------------------- |
| плагин `exports.xxx` на `ctx`/`app` | `@aomex/*`, проектный middleware или Service             |
| `app/extend/helper.js`            | обычные утилиты через `import`, на ctx вешать не обязательно                   |
| `app/extend/context.js`           | предпочтительно Props middleware; глобальный declare — только если поле действительно на всём сайте |
| `app/schedule`                    | [Cron](/ru/console/cron) на Console               |
| `egg-scripts` / кластер              | [мультипроцесс и масштабирование](/ru/advanced/cluster)                |

Команды и HTTP могут делить один мешок `services` — скрипты миграции и прогрев кэша удобно оформить как [команды Console](/ru/console/).

## Дальше

1. [Быстрая установка](/ru/starting/installation) — scaffold вместо конвенционных каталогов
2. [Вход Web-приложения](/ru/web/) — явный конфиг вместо списка в config
3. [Маршруты API](/ru/web/router) — вместо router.js + controller
4. [Сервисный слой](/ru/core/service) — вместо `ctx.service`
5. [Middleware](/ru/core/middleware) — вместо списка middleware и match/ignore
6. [Обзор миграции](/ru/migrate/)
