---
outline: deep
---

# Обзор миграции

Если проект написан на Express, Koa, NestJS, Fastify, Hono или Egg, эта страница поможет перенести его на aomex. Запросы к базе, расчёт цен, вызовы сторонних API — чистая бизнес-логика в большинстве случаев переносится как есть. Меняется другое: как стартует приложение, как регистрируются маршруты, как сначала проверяется ввод и как записывается ответ.

Не обязательно останавливать сервис и переписывать весь репозиторий. Обычно генератором создают новый проект, сначала переносят один только читающий интерфейс, потом вход и пишущие интерфейсы, в конце переключают трафик. Старый сервис может какое-то время работать рядом. Построчное сопоставление для каждого исходного фреймворка — в дочерних статьях ниже. Если проекта aomex ещё нет, сначала создайте его по [быстрой установке](/ru/starting/installation) и убедитесь, что в браузере открывается `Hello World`. На машине нужен Node.js `>=26.13.0`, Docker тоже должен быть запущен.

## Сначала сопоставить старые слова с новыми

При переносе не ищите привычные входы вроде Module или `app.use(express.json())`. Сначала посмотрите таблицу:

| Привычное вам | В aomex | Подробнее |
| --- | --- | --- |
| `app.listen` / `NestFactory` / старт по соглашению | `new WebApp({ logger, language, proxyIP, mount })` и затем `listen` | [Вход Web-приложения](/ru/web/) |
| `app.get` / `@Controller` / `router.get` | `new Router()`, затем повесить через `routers('./src/routers')` | [Маршруты API](/ru/web/router) |
| DTO, ручной parse, Zod, JSON Schema | `src/schemas/*.schema.ts`, затем `query()` / `body()` / `params()` | [schema](/ru/validators/schema) · [валидаторы](/ru/validators/) |
| Глобальный `app.use`, Guard, плагины | `mount` у `WebApp`, `Router({ mount })`, `mount` отдельного маршрута | [Middleware](/ru/core/middleware) |
| Инъекция Service / `ctx.service` | Регистрация через `combineServices`, в бизнесе `import { services }` | [Слой сервисов](/ru/core/service) |
| `res.json` / `ctx.body =` / `c.json` | Успех — `ctx.send`; отказ по бизнесу — `ctx.throw` | [Ограничение ответа](/ru/web/response) |
| Единый JSON ошибок | `formatError` снаружи от routers | [Формат ошибок](/ru/web/errors) |
| Обёртка ответа `{ code, data }` | `envelope` на уровне приложения | [Обёртка тела ответа](/ru/web/envelope) |

Слова, которые встречаются впервые:

- **mount**: повесить middleware или маршрут на приложение. Чем ближе элемент к началу массива, тем раньше он встречает запрос.
- **Router**: место, где регистрируют группу HTTP-путей. На предметную область обычно один файл `*.router.ts`.
- **action**: функция, которая реально обрабатывает этот запрос.
- **ctx**: контекст этого запроса. Через него читают параметры и пишут ответ.

Тот же middleware можно повесить на [Console](/ru/console/). После переноса HTTP команды вроде «сбросить кэш», «выгрузить данные» часто яснее отдельного скрипта. После проверки на маршруте типы полей в бизнес-коде сужаются; если проверку не повесить, нет надёжного `ctx.query`. Одни и те же правила и отсекают грязные данные, и участвуют в [генерации OpenAPI](/ru/openapi/).

## Как разложить каталоги

После генерации каталоги, связанные с миграцией, примерно такие:

```text
src/
  web.ts                 # Вход WebApp (listen)
  cli.ts                 # Вход Console (команды / Cron)
  ws.ts                  # Вход WebSocket (если выбран websocket)
  routers/               # *.router.ts, один Router на файл
  channels/              # *.channel.ts (если есть websocket)
  commanders/            # *.cmd.ts
  schemas/               # Переиспользуемые таблицы полей query/body
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts, потом повесить в mount
  configs/               # Конфиги окружения
  models/                # *.model.ts (Drizzle / Mongoose)
  generated/             # Результат генерации Prisma
```

| Где обычно в старом проекте | Куда положить |
| --- | --- |
| `routes/`, `controllers/` | `src/routers/*.router.ts` |
| DTO, схема Zod, классы проверки | `src/schemas/*.schema.ts`, затем повесить `query` / `body` |
| `services/`, `providers/` | `src/services/*.service.ts` |
| Глобальные файлы middleware | `src/middleware/`, затем повесить в `mount` у `WebApp` |
| Список middleware в конфиге | Порядок массива `mount` в `src/web.ts` |

Prisma / Drizzle / Mongoose могут оставить текущую схему таблиц; как подключить — [Prisma](/ru/orm/prisma) · [Drizzle](/ru/orm/drizzle) · [Mongoose](/ru/orm/mongoose). Из-за смены фреймворка таблицы переписывать не нужно.

## Переносить в таком порядке

У каждого шага есть проверка, которую можно увидеть глазами. Если перескакивать, часто получается так: в типах поля нет, а в рантайме оно есть, или грязные данные уже попали в action.

### 1. Создать пустой проект и сначала поднять сервер

```bash
pnpm create aomex
cd <project>
pnpm start
```

В браузере откройте `http://localhost:3000` — должно быть `Hello World`. Описание аргументов — в [быстрой установке](/ru/starting/installation).

### 2. Перенести самый простой только читающий интерфейс

Откройте дочернюю статью вашего текущего фреймворка и запишите один GET без входа и без сложного тела как `src/routers/xxx.router.ts`. Можно сначала вернуть захардкоженные данные, базу подключать сразу не обязательно.

Проверьте, что в `mount` у `src/web.ts` уже есть:

```typescript
mount: [routers('./src/routers')],
```

Путь, код состояния и JSON должны совпасть со старым интерфейсом.

### 3. Перенести проверку в mount

Повесьте на этот маршрут `query()` / `params()` (для POST ещё `body()`), удалите из action `Number(...)`, `parseInt` и ручные if.

Создайте или измените файл маршрута, например:

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:10]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
  },
});
```

При запросе `/users` в JSON `page` будет числом `1`; при `/users?page=abc` должен быть **422**, и в action запрос не войдёт.

### 4. Подключить слой сервисов и пишущие интерфейсы

Перенесите запросы к базе из action в Service и зарегистрируйте через `combineServices`; затем перенесите POST / PATCH и вход. Один HTTP-интерфейс и одна команда Console должны уметь вызвать один и тот же метод `services.xxx`.

### 5. Middleware, аутентификация, документация, остановка

CORS на весь сайт и журнал доступа положите в `mount` у `WebApp`. Группу интерфейсов, которым нужен вход, закрывайте `auth.authenticate(...)` из [`@aomex/auth`](/ru/web/auth/), а не самописным middleware, который читает token. Если нужна внешняя документация, подключите OpenAPI. Перед продом сверьте `proxyIP`, остановку и несколько процессов, см. [несколько процессов и масштабирование](/ru/advanced/cluster).

## На каком уровне вешать middleware

При переносе middleware чаще всего health check тоже оказывается за входом. Запомните три уровня:

```typescript
// src/web.ts（показан только порядок mount; logger / language / proxyIP генератор уже написал）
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

| Уровень | Что делает | Пример |
| --- | --- | --- |
| `mount` у `WebApp` | Проходит каждый HTTP-запрос | CORS, журнал доступа, formatError, requestId |
| `Router({ mount })` | Проходит вся эта группа URL | На `/admin` повесить `auth.authenticate('bearer')` |
| `mount` отдельного маршрута | Только этот маршрут | Свой `body()` этого маршрута или `auth.authorize(...)` |

`routers(...)` ставьте после логики, которой нужно «уже попасть в маршрут». `formatError` должен стоять снаружи от routers, иначе не поймает `ctx.throw` внутри маршрутов. Подробности: [middleware](/ru/core/middleware) · [формат ошибок](/ru/web/errors). Если повесить вход в самый верх общего `mount`, `/` и health check тоже станут 401.

## Сначала проверка ввода, потом бизнес

Из какого бы фреймворка вы ни пришли, после переноса старайтесь: в mount объявить `query` / `body` / `params` (для загрузки — `attach`); в action читать только `ctx.query` / `ctx.body` / `ctx.params`, не брать непроверенный `ctx.request.query` как бизнес-ввод; общие для нескольких интерфейсов поля вынести в `src/schemas/*.schema.ts`.

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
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

После запуска проверьте сами:

```bash
curl 'http://localhost:3000/users?page=2'
curl -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

Ошибка проверки поля — **422**; слишком большой JSON может дать **413** (в `WebApp` меняете `body.payload.maxSize`). См. [строка запроса](/ru/web/query) · [тело запроса](/ru/web/body).

## Ответ нужно записать явно

aomex не превращает `return` из action в тело ответа автоматически. Успех — `ctx.send`, отказ по бизнесу — `ctx.throw`.

Сначала положите в тот же файл функцию поиска, которую можно вставить, чтобы проверить локально (после подключения базы замените на настоящий запрос):

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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

Проверка:

```bash
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
```

Должны соответственно получиться 200 + JSON, 404 и 422.

| Сценарий | Как писать |
| --- | --- |
| 200 JSON | `ctx.send(data)` |
| 201 создание | `ctx.send(201, data)` |
| 204 без тела | `ctx.send(204)` |
| 4xx / 5xx клиенту | `ctx.throw(status, message)` |
| Редирект | `ctx.redirect(url)`, без кода состояния по умолчанию 302 |

Публичные 4xx пишите через `ctx.throw`. Если после `if (!user)` ещё нужен `user`, пишите `return ctx.throw(...)`, иначе тип не сузится. Единая обёртка ошибок — [formatError](/ru/web/errors). Если только `return` данные и не вызвать `ctx.send`, клиент не получит JSON, который вы считали уже отправленным.

## Что можно не переписывать, а что обязательно менять

Модели базы и скрипты миграций можно оставить — меняются только подключение и процесс генерации. Чистые функции, не связанные с фреймворком, предметные расчёты и тонкие обёртки над сторонними SDK тоже можно оставить. Фронт и мобильные клиенты трогайте, только если сменились base URL или договорённость по кодам ошибок.

Обязательно меняется: все HTTP-входы и способ регистрации маршрутов; middleware, завязанный на `req` / `res` / Context старого фреймворка; разбор ввода, размазанный по обработчикам; «возвращаемое значение и есть ответ» на `ctx.send`; Module в Nest и загрузка по соглашению в Egg — на явные файлы и порядок `mount`.

## Выберите статью по текущему фреймворку

| Сейчас используете | Статья | Какие отличия разобраны подробнее |
| --- | --- | --- |
| Express | [Миграция с Express](/ru/migrate/from-express) | `req` / `res` / `next(err)`, нет встроенной проверки, как переписать сторонний middleware |
| Koa | [Миграция с Koa](/ru/migrate/from-koa) | `ctx.body` на `ctx.send`, сопоставление с `@koa/router` |
| NestJS | [Миграция с NestJS](/ru/migrate/from-nestjs) | Module / DI, DTO на `*.schema.ts`, Guard |
| Fastify | [Миграция с Fastify](/ru/migrate/from-fastify) | JSON Schema, `preHandler`, плагины |
| Hono | [Миграция с Hono](/ru/migrate/from-hono) | Цепочечный API, `c.json`, только Node |
| Egg | [Миграция с Egg](/ru/migrate/from-egg) | Каталоги по соглашению, `router.js` + Controller, `ctx.service` |

После выбора статьи понятия вроде аутентификации, envelope и кластера открывайте по ссылкам внутри текста на уже существующие страницы.
