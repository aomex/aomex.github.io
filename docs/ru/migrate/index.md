---
outline: deep
---

# Обзор миграции

Перенос с Express, Koa, NestJS, Fastify, Hono, Egg на aomex: **чистый бизнес** — запросы к БД, расчёт цен, вызовы сторонних SDK — чаще всего можно перенести как есть. Менять нужно **как стартует приложение, как регистрируются маршруты, как вход сначала валидируется, как пишется ответ**. Эта страница сначала даёт общую картину по всему фреймворку, затем выбирай соответствующую подстраницу и сверяй код.

::: tip
Не обязательно «остановить всё и переписать репозиторий». Обычный путь: поднять новый проект со scaffold → сначала перенести один read-only эндпоинт → затем auth и write → в конце переключить трафик. Старый сервис может временно жить рядом.
:::

## Что ты получишь после переноса

- **Типы идут за mount**: после `query()` / `body()` / `params()` на маршруте поля в action сужаются; без mount нет надёжного `ctx.query`.
- **Валидация и OpenAPI из одного источника**: один и тот же `rule` и режет грязные данные, и участвует в [генерации OpenAPI](/ru/openapi/) — меньше отдельного Swagger-декоратора или ручного JSON Schema.
- **Один сервисный слой для Web и Console**: HTTP, команды и Cron делят [сервисный слой](/ru/core/service) и валидаторы; скриптам миграции не нужен отдельный DI.

## Сначала эти ментальные модели

Сопоставь понятия исходного фреймворка с aomex, чтобы сразу не искать по старой привычке «Module» или `app.use(express.json())`:

| Что ты привык                                               | В aomex                                                                        | Подробнее                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `app.listen` / `NestFactory` / конвенционный старт          | `new WebApp({ logger, language, proxyIP, mount })`                             | [Вход Web-приложения](/ru/web/)                                 |
| `app.get` / `@Controller` / `router.get`                    | `new Router()` + `routers('./src/routers')`                                    | [Маршруты API](/ru/web/router)                                  |
| DTO, ручной parse, Zod, class-validator, JSON Schema        | `src/schemas/*.schema.ts` + `query()` / `body()` / `params()` в mount маршрута | [schema](/ru/validators/schema) · [валидаторы](/ru/validators/) |
| Глобальный `app.use`, Guard, плагины, список Egg middleware | `WebApp.mount` / `Router({ mount })` / `mount` одной маршрута                  | [Middleware](/ru/core/middleware)                               |
| Инъекция Service / Provider / `ctx.service`                 | ленивый мешок `combineServices`; в бизнесе `import { services }`               | [Сервисный слой](/ru/core/service)                              |
| `res.json` / `ctx.body =` / `c.json` / `reply.send`         | `ctx.send`; отказ бизнеса — `ctx.throw`                                        | [Ограничение ответа](/ru/web/response)                          |
| Единый error JSON / Exception Filter                        | `formatError` снаружи routers                                                  | [Формат ошибок](/ru/web/errors)                                 |
| Обёртка ответа `{ code, data }`                             | `envelope` на уровне приложения                                                | [Envelope тела ответа](/ru/web/envelope)                        |

Та же модель middleware вешается и на [Console](/ru/console/) (команды, Cron, выгрузка OpenAPI). HTTP — только одна сцена: после Web часто удобнее оформить «прогрев кэша / выгрузку данных» commander’ом, чем поднимать ещё один Express-скрипт.

## Как лучше разложить каталоги

После scaffold каталоги, важные для миграции, примерно такие:

```text
src/
  web.ts                 # вход WebApp (listen)
  cli.ts                 # вход Console (команды / Cron)
  ws.ts                  # вход WebSocket (если выбран websocket)
  routers/               # *.router.ts, один Router на файл (аналог Controller / модуля маршрутов)
  channels/              # *.channel.ts, один Channel на файл (когда есть websocket)
  commanders/            # *.cmd.ts, один Commander на файл
  schemas/               # переиспользуемые поля query/body, *.schema.ts
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts, затем в mount
  configs/               # конфиг окружения
  models/                # *.model.ts (Drizzle / Mongoose)
  generated/             # сгенерированный клиент Prisma
```

| Где обычно лежало в старом проекте               | Куда положить                                               |
| ------------------------------------------------ | ----------------------------------------------------------- |
| `routes/`, `controllers/`, `*.controller.ts`     | `src/routers/*.router.ts`                                   |
| DTO / `dto/`, Zod schema, классы class-validator | `src/schemas/*.schema.ts` (затем повесить `query` / `body`) |
| `services/`, `providers/`                        | `src/services/*.service.ts`                                 |
| Глобальные файлы middleware                      | `src/middleware/`, затем в `WebApp.mount`                  |
| Список middleware в `config/config.default.js`   | порядок массива `mount` в `web.ts`                          |

Клиенты Prisma / Drizzle / Mongoose: оставляй существующие schema; подключение см. [Prisma](/ru/orm/prisma) · [Drizzle](/ru/orm/drizzle) · [Mongoose](/ru/orm/mongoose). Ради смены фреймворка схему таблиц переписывать не нужно.

## Рекомендуемый порядок миграции (шаг за шагом)

Иди по этому порядку: у каждого шага есть проверяемая точка. Пропуск шагов часто упирается в «типов нет, в рантайме есть» или «валидация уехала в action».

### 1. Пустой проект и первый listen

```bash
pnpm create aomex
cd <project>
pnpm start
```

Scaffold уже несёт logger, language, shutdown и другие обязательные поля — меньше шансов забыть что-то, чем при голом `new WebApp`. Параметры и опции — [быстрая установка](/ru/starting/installation).

Точка проверки: браузер или curl доходят до health / примерного маршрута из scaffold.

### 2. Перенеси один самый простой read-only эндпоинт

Открой подстраницу своего фреймворка и оформи один **GET без auth и без сложного body** как `src/routers/xxx.router.ts`, убедись, что `mount: [routers('./src/routers')]` уже подключён.

Точка проверки: путь, статус и JSON совпадают со старым API (можно пока заглушить ответ без БД).

### 3. Перенеси валидацию в mount

Повесь на маршрут `query()` / `params()` (для POST — ещё `body()`), убери из action `Number(req.query.page)`, `parseInt`, ручные if.

Точка проверки: отсутствующий или неверный параметр даёт **422** и **не** заходит в action; на валидном запросе `ctx.query.page` уже number.

### 4. Подключи сервисный слой и write-эндпоинты

Вынеси работу с БД из action в `Service`, зарегистрируй через `combineServices`; затем перенеси POST/PATCH и auth.

Точка проверки: HTTP и одна Console-команда вызывают один и тот же метод `services.xxx`.

### 5. Middleware, auth, документация, shutdown

CORS / access log на весь сайт — в `WebApp.mount`; для группы приватных API — `auth.authenticate(...)` из [`@aomex/auth`](/ru/web/auth/) (не пиши middleware, который сам читает token); для внешней документации — OpenAPI. В проде дополнительно сверь `proxyIP`, `shutdown`, кластер — см. [мультипроцесс и масштабирование](/ru/advanced/cluster).

## Три уровня mount — не перепутай слой

При переносе middleware чаще всего ошибаются так: «auth на весь сайт закрыл и health». Запомни три уровня:

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(), // 全站
    withRequestId, // 全站
    routers('./src/routers'), // 路由入口，一般靠后
  ],
});
```

| Уровень                | Зачем                    | Пример                                                             |
| ---------------------- | ------------------------ | ------------------------------------------------------------------ |
| `WebApp.mount`         | Нужно на каждом HTTP     | CORS, access log, formatError, requestId                           |
| `Router({ mount })`    | Нужно на всей группе URL | на `/admin` повесить `auth.authenticate('bearer')` (`@aomex/auth`) |
| `mount` одной маршрута | Только эта               | уникальный для неё `body()`, или `auth.authorize(...)`             |

`routers(...)` ставь после логики, которой нужно «уже попасть в маршруты»; `formatError` — **снаружи** routers, иначе не поймает `ctx.throw` с маршрутов. Подробнее: [middleware](/ru/core/middleware) · [формат ошибок](/ru/web/errors).

## Вход: сначала валидация, потом бизнес

Независимо от исходного фреймворка после миграции старайся так:

1. В mount объяви `query` / `body` / `params` (или `attach` для загрузки).
2. В action читай только `ctx.query` / `ctx.body` / `ctx.params`, не бери невалидированный `ctx.request.query` как бизнес-вход.
3. Поля, общие для нескольких эндпоинтов, вынеси в `src/schemas/*.schema.ts`.

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:10]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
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

При ошибках: провал валидации — **422**; слишком большой JSON — может быть **413** (`body.payload.maxSize` на уровне приложения). См. [query string](/ru/web/query) · [тело запроса](/ru/web/body).

## Ответ и ошибки: пиши явно

aomex **не** превращает `return` из action в тело ответа автоматически (в отличие от части стилей Nest / Fastify / Hono). Успех — `ctx.send`, отказ бизнеса — `ctx.throw`:

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router();

router.get('/users/:id', {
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

| Сценарий          | Как писать                   |
| ----------------- | ---------------------------- |
| 200 JSON          | `ctx.send(data)`             |
| 201 создание      | `ctx.send(201, data)`        |
| 204 без тела      | `ctx.send(204)`              |
| 4xx / 5xx клиенту | `ctx.throw(status, message)` |
| редирект          | `ctx.redirect(url)`          |

Публичные 4xx — через `ctx.throw`, чтобы `throw new Error` не ушёл в необработанный 5xx и грязные логи. Если после throw в ветке ещё есть `ctx.send(user)`, пиши `return ctx.throw(...)` — иначе типы часто не сузят `user` до «существует»; один `ctx.throw` без `return` оставляет «возможно пусто». Единый error envelope — [formatError](/ru/web/errors).

## Что обычно не нужно переписывать

- Модели Prisma / Drizzle / Mongoose и скрипты миграций (достаточно сменить подключение и генерацию)
- Чистые функции вне фреймворка, доменные расчёты, тонкие обёртки над сторонними SDK
- Фронт и мобильные клиенты (трогай только если меняешь base URL / договорённости кодов ошибок)

## Что обязательно менять

- Все HTTP-входы и способ регистрации маршрутов
- Сигнатуры middleware, завязанные на `req`/`res`/`@Req()`/`c.set`
- Разбросанный по handler’ам parse входа
- «Возвращаемое значение = ответ» → `ctx.send`
- Граф Module в Nest, конвенционная загрузка Egg — на явные файлы и порядок `mount`

## Выбери подстраницу по фреймворку

| Сейчас используешь | Подстраница                                    | Что особенно разберём                                                                     |
| ------------------ | ---------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Express            | [Миграция с Express](/ru/migrate/from-express) | `req`/`res`/`next(err)`, нет встроенной валидации, как обернуть сторонние middleware      |
| Koa                | [Миграция с Koa](/ru/migrate/from-koa)         | `ctx.body` → `ctx.send`, дженерик Props, сверка с `@koa/router`                           |
| NestJS             | [Миграция с NestJS](/ru/migrate/from-nestjs)   | Module/DI, DTO→`*.schema.ts`, Guard/Interceptor, Swagger                                  |
| Fastify            | [Миграция с Fastify](/ru/migrate/from-fastify) | JSON Schema, `preHandler`, упаковка плагинов                                              |
| Hono               | [Миграция с Hono](/ru/migrate/from-hono)       | цепочечный API, `c.json`, граница edge-рантайма и Node                                    |
| Egg                | [Миграция с Egg](/ru/migrate/from-egg)         | конвенционные каталоги, `router.js`+Controller, `ctx.service`, список middleware в config |

После выбора подстраницы auth, envelope, кластер, кастомные валидаторы и другие отдельные темы ведут по ссылкам на существующие страницы; колонка миграции отвечает за «как сопоставить старый стиль», а не переписывает целиком каждую спецстраницу.
