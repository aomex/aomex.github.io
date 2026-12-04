---
outline: deep
---

# HTTP-маршруты

В `src/routers` делите по доменам: в каждом файле экспортируйте `Router`, регистрируйте action через `get` / `post`; в `mount` `WebApp` — `routers('./src/routers')` одним вызовом.

```typescript
// src/routers/user.ts
import { Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

router.get('/users', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/count', {
  action: async (ctx) => {
    ctx.send({ count: users.length });
  },
});
```

Подключение к приложению:

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger, language, proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

Для тестов и флагов — конкретные экземпляры, без сканирования каталога:

```typescript
import { userRouter } from '@/routers/user';
import { postRouter } from '@/routers/post';

mount: [routers([userRouter, postRouter])],
```

Если в `mount` одного маршрута есть `query()` / `body()` / `params()` / `response()`, типы в `ctx` в action сужаются. **Mount уровня метода** — только этот endpoint; **уровня Router** — `Router({ mount: [...] })` на все методы файла.

```typescript
router.get('/users', {
  // [!code focus:11]
  mount: [
    middleware.web<{ tenant: string }>(async (ctx, next) => {
      // [!code highlight]
      ctx.tenant = ctx.request.headers['x-tenant'] as string;
      await next();
    }),
  ],
  action: (ctx) => {
    ctx.tenant;
  },
});

router.get('/users/:id', {
  action: (ctx) => {
    ctx.tenant; // в типах нет
  },
});
```

## prefix

`Router({ prefix })` добавляет префикс **ко всем** путям файла — не пишите `/users` в каждом `router.get`. Смена `/v1` → `/v2` или разбиение URL — один параметр конструктора.

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' }); // [!code highlight]

router.get('/', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Итоговый путь = prefix + uri при регистрации (лишние слэши нормализуются). При 404 смотрите полный путь с prefix, не только `router.get('/:id')`.

Для группировки OpenAPI по домену и пометки устаревших endpoint пишите `docs` на **конструкторе Router** и на **отдельном маршруте** (tags / deprecated уровня Router сливаются в каждую operation):

```typescript
export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/legacy-list', {
  docs: { deprecated: true, summary: 'Используйте /users' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

`docs.summary` на одном маршруте перекрывает заголовок группы; подробнее — [теги](/ru/openapi/tags).

## mount уровня Router

`Router({ mount: [...] })` вешает middleware на **все** методы файла: логин для группы, аудит, общие значения по умолчанию в query — удобнее, чем повтор в каждом `router.get`.

Когда всему файлу нужны login, аудит или единая пагинация по умолчанию — один раз в `Router({ mount })`:

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [ // [!code focus:4]
    auth.authenticate('bearer'),
    query({ page: rule.int().min(1).default(1), pageSize: rule.int().min(1).max(100).default(20) }),
  ],
});

router.get('/users', {
  action: async (ctx) => {
    const { page, pageSize } = ctx.query;
    ctx.send(await listUsers(page, pageSize));
  },
});
```

У каждого маршрута в этом файле в action будут `ctx.query.page` / `ctx.query.pageSize` (уже `number`); для другой пагинации на одном маршруте — mount уровня метода поверх или вместо.

Mount уровня Router действует на **все** методы файла. Публичные и защищённые endpoint не смешивайте в одном Router — вынесите публичное в другой файл или меняйте mount / skip на уровне метода.

## mount метода, docs, disabled

**Mount метода** — только этот маршрут: валидация (query / body / params / response), auth одного API. С mount Router — сначала Router, потом метод.

**disabled** — маршрут **не регистрируется** в runtime (нет match, нет action). Удобно выключить черновой API через env или флаг — безопаснее, чем отдавать 501 в проде.

**docs** — текст в OpenAPI (например `summary`). `Router({ docs: { tags } })` задаёт группу; docs маршрута перекрывает заголовок и описание; в контракт уходит вместе с [response()](/ru/web/response).

```typescript
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

router.get('/users', {
  // [!code focus:11]
  disabled: process.env['FEATURE_USERS'] !== '1', // [!code highlight]
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({ statusCode: 200, content: rule.array({ id: rule.int() }) }),
  ],
  docs: { summary: 'Список пользователей' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

Метаданные OpenAPI — [генерация OpenAPI](/ru/openapi/) · [теги](/ru/openapi/tags).

Один path-параметр:

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Без `params()` в `ctx.request.params` всё строки — легко перепутать `"1"` и `1`.

## HTTP-методы

Каждый `router.<method>(uri, { ... })` привязывает глагол HTTP; порядок регистрации на match не влияет, статические сегменты и литералы важнее `:param`.

| Метод | Смысл |
| --- | --- |
| `get` | `GET`; **HEAD** делит match с одноимённым `GET` |
| `query` | HTTP **QUERY** ([RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)): безопасный идемпотентный запрос с телом; обычное чтение оставляйте на `get` |
| `post` / `put` / `patch` / `delete` | Соответствующие глаголы |
| `all` | Все перечисленные выше |
| `customize` | Свой массив глаголов |

Сложные фильтры в теле, но вызов должен оставаться «только чтение, можно повторить» — берите `router.query`, не пихайте всё в querystring GET и не маскируйте запрос под POST:

```typescript
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.query('/search', {
  // [!code focus:14]
  mount: [
    body({
      keyword: rule.string(),
      limit: rule.int().min(1).default(10),
    }),
  ],
  action: async (ctx) => {
    const { keyword, limit } = ctx.body;
    ctx.send({ items: await search(keyword, limit) });
  },
});
```

У QUERY по RFC **обязателен `Content-Type`**, иначе фреймворк отдаёт **400**. С `body()` JSON / форма парсятся как обычно. Это не то же самое, что middleware [строки запроса](/ru/web/query) (`query()`).

`customize` — несколько глаголов на один путь (GET проверка, POST callback). Отдельные `get` / `post` — два маршрута и лишняя поддержка. Webhook, health с probe:

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` принимает **все** поддерживаемые глаголы (`GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE`) — один mount / action на путь без регистрации по одному:

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## Запись пути

При регистрации **литеральные** сегменты важнее `:param` — `/users/count` не съедается `/:id`. Имена в `:param` совпадают с полями `params()`. `uri` может быть **массивом строк**: один mount / action на несколько путей (алиасы, старый + новый URL).

```typescript
router.get(['/users', '/user'], {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

Пустой массив `[]` ничего не регистрирует; при `disabled: true` вся группа не вешается.

| Запись | Смысл |
| --- | --- |
| `/users/:id` | Именованный параметр `id` |
| `['/users', '/user']` | Несколько путей — один action |
| `/users/count` рядом с `/users/:id` | Литерал в приоритете; `:id` не возьмёт `count`; не надейтесь на порядок регистрации — пишите статику явно |

При glob-скане в каталоге держите только экспорты Router — проще искать «почему не зарегистрировалось».

## Дальше

- [Вход Web-приложения](/ru/web/): WebApp и глобальный mount
- [Строка запроса](/ru/web/query): фильтр и пагинация GET
- [Параметры пути](/ru/web/params), [тело запроса](/ru/web/body)