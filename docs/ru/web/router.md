---
outline: deep
---

# Маршруты API

Какой кусок бизнеса выполнить, когда пришёл конкретный URL и HTTP-метод, решают маршруты. В `src/routers` файлы разносятся по предметным областям, имя файла — `*.router.ts`, каждый файл экспортирует один `Router`, интерфейсы регистрируются через `get` / `post`. В конце в `mount` у [входа Web-приложения](/ru/web/) пишете `routers('./src/routers')`: фреймворк сканирует этот каталог и вешает экспортированные Router.

Если сервер ещё не поднят, сначала прогоните `src/web.ts` по странице [вход Web-приложения](/ru/web/). В `mount` входа должен быть `routers('./src/routers')`, иначе новые файлы маршрутов не загрузятся. `Router` и `routers` уже есть в `@aomex/web`, отдельный пакет не нужен. Demo на этой странице используют массив в памяти; запросы к базе кладите в [слой сервисов](/ru/core/service).

## Написать /users и открыть

Откройте `src/web.ts` и проверьте, что в `mount` есть эта строка (если нет — допишите):

```typescript
mount: [routers('./src/routers')],
```

Создайте `src/routers/user.router.ts`. Обязательно `export const router`, иначе сканер не узнает, что это маршрут.

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

router.get('/users', { // [!code focus:5]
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

`action` — это «что делает этот интерфейс». `ctx.send` пишет JSON клиенту, HTTP по умолчанию **200**.

Проект из генератора запускайте через `pnpm start`; собранный с нуля можно через `node --import tsx/esm --watch src/web.ts`. Затем:

```bash
curl http://localhost:3000/users
curl http://localhost:3000/users/count
```

Должны соответственно увидеть массив пользователей и `{ "count": 2 }`. Если 404, сначала проверьте: имя файла `*.router.ts`, экспортирован ли `router`, есть ли во входе `routers('./src/routers')`, перезапущен ли процесс.

Для тестов или feature flag можно не сканировать каталог, а отдать экземпляры Router прямо в `routers`:

```typescript
import { router as userRouter } from '@/routers/user.router.js';
import { router as postRouter } from '@/routers/post.router.js';

mount: [routers([userRouter, postRouter])],
```

Если в каталоге есть файлы, которые загружать не нужно, можно передать объект с `ignore`:

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    ignore: ['**/*.test.ts'],
  }),
],
```

По умолчанию файлы, которые начинаются с `.`, не сканируются. Если такие файлы тоже нужно повесить, поставьте `dot` в `true`:

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    dot: true,
  }),
],
```

Если файл лежит вне `src/routers` или экспортированное имя не экземпляр `router`, сканер его пропустит, запрос даст 404.

## Повесить проверку только на этот интерфейс

**mount** — это «middleware, который должен отработать до входа в action». mount на отдельном маршруте влияет только на этот интерфейс. Например сначала превратить id из пути в число, потом искать пользователя. query / body / params / response вешаются сюда. После установки у ctx в action появляются соответствующие поля.

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/users/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

При запросе `/users/1` поле `ctx.params.id` уже number. `/users/ab` на этапе проверки даст **422**, в action запрос не войдёт. Подробности параметров пути — на странице [параметры пути](/ru/web/params).

Другой маршрут в том же файле, без этого mount, этих полей не увидит.

## Добавить prefix всей группе путей

`Router({ prefix })` добавляет фиксированный префикс ко **всем** путям этого файла, чтобы не писать `/users` в каждом `router.get`. Позже смена `/v1` на `/v2` — правка одного аргумента конструктора.

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' }); // [!code highlight]

router.get('/', {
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

Итоговый путь = prefix + путь при регистрации (лишние слэши схлопываются в один). Два маршрута выше на деле `/users` и `/users/:id`. Если при отладке 404, не смотрите только на `router.get('/:id')`: сначала склейте prefix в полный путь и откройте его.

## Группировка для документации

Когда OpenAPI группирует по предметной области или помечает интерфейс устаревшим, `docs` пишут соответственно на **конструкторе Router** и на **отдельном маршруте**. `tags` / `deprecated` на Router сливаются в каждый интерфейс этого файла.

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

`docs.summary` отдельного маршрута перекрывает заголовок группы по умолчанию. Если интерфейс не должен попадать в документацию, пишите `docs: { showInOpenapi: false }`. Группировка — на странице [Tags](/ru/openapi/tags); как сгенерировать всю документацию — на странице [генерация OpenAPI](/ru/openapi/).

## Общий вход и пагинация для всей группы

`Router({ mount: [...] })` вешает middleware на **все методы этого файла**. Когда вся группа требует входа, аудита или общей пагинации по умолчанию, используйте это, не повторяйте запись в каждом `router.get`.

Запрос сначала проходит mount уровня маршрутизатора, потом mount отдельного маршрута, и только потом входит в action.

```typescript
// src/routers/admin.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  prefix: '/admin',
  mount: [ // [!code focus:7]
    auth.authenticate('bearer'),
    query({
      page: rule.int().min(1).default(1),
      pageSize: rule.int().min(1).max(100).default(20),
    }),
  ],
});

router.get('/users', {
  action: async (ctx) => {
    const { page, pageSize } = ctx.query;
    ctx.send({ page, pageSize, items: [] });
  },
});
```

`auth` выше предполагает, что Bearer уже настроен по странице [аутентификация](/ru/web/auth/). Если входа ещё нет, сначала уберите строку `auth.authenticate('bearer')` и оставьте только `query(...)` — пагинацию всё равно можно проверить: откройте `/admin/users?page=2`, в ответе `page` будет `2`.

У action каждого маршрута этого файла будут `ctx.query.page` / `ctx.query.pageSize` (уже number). Если одному маршруту нужна другая пагинация, повесьте отдельный query в mount уровня метода.

::: warning
mount уровня маршрутизатора действует на **все** методы этого файла. Публичные интерфейсы и те, которым нужен вход, не складывайте в один Router: публичные вынесите в другой файл или перенесите на mount уровня метода.
:::

## Выключить недоделанный интерфейс переменной окружения

Когда **disabled** равен `true`, этот маршрут **не регистрируется** (не совпадает и в action не входит). Выключить недоделанный интерфейс переменной окружения надёжнее, чем оставлять в проде полупустую реализацию. По умолчанию `false`.

**docs** пишет пояснение этого маршрута в OpenAPI, например `summary`.

Вставьте весь блок ниже в `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:11]
  disabled: process.env['FEATURE_USERS'] !== '1',
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({ statusCode: 200, content: rule.array({ id: rule.int() }) }),
  ],
  docs: { summary: 'Список пользователей' },
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

Поставьте переменную `FEATURE_USERS` в `1` и запустите — тогда `/users` существует; если не ставить или поставить другое значение, запрос даст 404. Как писать `response()` — на странице [ограничение ответа](/ru/web/response).

Параметры пути можно повесить на тот же маршрут:

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Без params() значение в пути — строка, и `"1"` с `1` в бизнес-проверках легко перепутать.

## HTTP-методы {#http-methods}

Каждый `router.<метод>(путь, { ... })` привязывает один HTTP-глагол. Порядок регистрации на совпадение не влияет; статический путь (например `/users/count`) по-прежнему выигрывает у пути с параметром вроде `/users/:id`.

| Метод | Пояснение |
| --- | --- |
| `get` | `GET`. Когда браузер или клиент шлёт **HEAD**, используется тот же GET-маршрут |
| `query` | HTTP **QUERY** ([RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)): безопасный идемпотентный запрос с телом. Обычное чтение по-прежнему через `get` |
| `post` / `put` / `patch` / `delete` | POST / PUT / PATCH / DELETE |
| `all` | Все глаголы, которые поддерживает фреймворк |
| `customize` | Сами перечисляете, какие глаголы принимать |

Когда сложные фильтры кладут в тело, а запрос всё равно должен быть «только чтение, можно повторить», используйте `router.query`. Не запихивайте длинные условия в строку запроса GET и не выдавайте POST за запрос. Это не то же самое, что [строка запроса](/ru/web/query) в URL (middleware `query()`).

```typescript
// src/routers/search.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.query('/search', { // [!code focus:12]
  mount: [
    body({
      keyword: rule.string(),
      limit: rule.int().min(1).default(10),
    }),
  ],
  action: async (ctx) => {
    const { keyword, limit } = ctx.body;
    ctx.send({ keyword, limit, items: [] });
  },
});
```

Запрос QUERY **обязан** нести `Content-Type`, иначе сразу **400**. Проверка:

```bash
curl -X QUERY http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"keyword":"ada"}'

curl -i -X QUERY http://localhost:3000/search \
  -d '{"keyword":"ada"}'
```

Первый должен дать 200, в JSON `keyword` равен `ada`, `limit` равен `10`. Второй без `Content-Type` должен дать **400**.

`customize` позволяет одному пути принимать несколько глаголов (например GET для проверки, POST для квитанции). Если написать `get` и `post` отдельно, получатся два маршрута, поддерживать неудобно. Часто нужно для сторонних webhook и health check с пробой:

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` принимает все глаголы, которые поддерживает фреймворк (`GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE`). Если путь один и mount / action одни и те же, регистрировать по одному не нужно:

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## Синтаксис пути (rou3) {#path-patterns-rou3}

Пути у `router.get` / `post` и подобных методов сопоставляются по **[rou3](https://www.npmjs.com/package/rou3)**. На каждый день хватает: статический сегмент, заполнитель `:name`, необязательный `?`, `+` / `*` которые съедают несколько сегментов, и регулярка на одном сегменте. Если путь недопустим, ошибка будет **в момент регистрации маршрута** (сообщение начинается с `rou3:`), а не на первом запросе.

Имя заполнителя — это имя поля в последующих `ctx.request.params` и [params()](/ru/web/params). params() вешают для проверки типа и диапазона; без него эти значения — строки.

### Статический путь и именованные параметры

Сначала пишите статический путь, потом на сегменте, где нужно значение, добавьте `:name`. **Статический сегмент выигрывает у параметра**, поэтому `/users/count` не заберёт `/users/:id`.

```typescript
router.get('/users', {
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

В одном пути может быть несколько заполнителей, ключи должны совпадать с `params({ ... })`. Добавьте этот маршрут в файл (сначала допишите import `params`):

```typescript
router.get('/users/:userId/posts/:postId', {
  mount: [
    params({
      userId: rule.int().min(1),
      postId: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { userId, postId } = ctx.params;
    ctx.send({ userId, postId });
  },
});
```

```bash
curl http://localhost:3000/users/1/posts/9
curl -i http://localhost:3000/users/ab/posts/9
```

В первом ответе оба поля — числа. Второй — **422**.

Лишний `/` в конце пути обычно всё равно совпадает (`/users/2/posts/5678/` то же, что без конечного слэша). Значения параметров URL-декодируются; если декодирование не удалось, остаётся исходная строка. Статический сегмент сравнивается с путём в адресе **как есть**: `admin`, закодированный как `/%61dmin`, не совпадёт с `/admin`.

### Необязательный сегмент `:name?`

Когда «есть id — взять одного, нет — вывести всех», после параметра ставят `?`:

```typescript
router.get('/users/:id?', {
  mount: [params({ id: rule.int().min(1).optional() })],
  action: async (ctx) => {
    if (ctx.params.id == null) {
      ctx.send(await listUsers());
      return;
    }
    ctx.send(await findUser(ctx.params.id));
  },
});
```

Замените `listUsers` / `findUser` своими функциями запроса. У `/users` нет `id`; у `/users/42` id есть; `/users/42/extra` даёт **404** (необязательность значит только «этого сегмента может не быть», хвост пути не съедается). Соответствующее поле в schema должно быть `.optional()`, иначе корректный запрос без этого сегмента на проверке станет 422.

### Многосегментный wildcard `:name+` / `:name*`

Когда нужно принять «весь хвост пути» (ключ объектного хранилища, вложенный путь документа), используйте эти формы, **предпочтительнее именованные**, чтобы их можно было отдать params():

| Запись | Совпадение | Совпавший параметр |
| --- | --- | --- |
| `/files/:path+` | Хотя бы один сегмент, например `/files/a/b` | `{ path: 'a/b' }` |
| `/files/:path*` | Ноль или больше сегментов, например `/files`, `/files/a/b` | Ключа нет, или `{ path: 'a/b' }` |

```typescript
router.get('/files/:path+', {
  mount: [params({ path: rule.string() })],
  action: async (ctx) => {
    ctx.send({ path: ctx.params.path });
  },
});
```

```bash
curl http://localhost:3000/files/a/b
curl -i http://localhost:3000/files
```

В первом ответе `path` равен `a/b`. `/files` для `:path+` даёт **404**. Если «сам каталог тоже должен попасть», смените на `:path*` и в schema пометьте поле `optional()`.

Одних `*` / `**` тоже хватит, чтобы совпало несколько сегментов, но имя параметра не сойдётся с `params({ path: ... })`. Для бизнес-маршрутов используйте `:name+` / `:name*`. Полный синтаксис — в [документации rou3](https://www.npmjs.com/package/rou3).

### Регулярка на одном сегменте

Если нужно, чтобы сегмент был только числом или с определённым расширением, ограничение пишут в скобках. В строке JavaScript обратный слэш нужно удвоить:

```typescript
router.get('/users/:id(\\d+)', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

```bash
curl http://localhost:3000/users/12
curl -i http://localhost:3000/users/ab
```

`/users/12` попадёт в этот маршрут; `/users/ab` даст **404** (маршрут вообще не совпал, до 422 от params дело не доходит). Регулярка решает только «совпадает ли этот маршрут»; бизнес-диапазоны вроде `min(1)` и UUID по-прежнему отдавайте params().

В одном сегменте можно выделить несколько имён, например имя файла и расширение. **Последний параметр съедает остаток** (включая точку посередине):

```typescript
router.get('/:file.:ext', {
  action: async (ctx) => {
    ctx.send(ctx.request.params);
  },
});
```

При запросе `/foo.json.html` увидите `{ "file": "foo", "ext": "json.html" }`. `/foo`, `/foo.` не совпадут. При генерации OpenAPI `:id`, `:path+`, `:id(\\d+)` сворачиваются в параметры пути вида `{id}` / `{path}`, см. [генерация OpenAPI](/ru/openapi/).

### Несколько путей с одной обработкой

Путь можно записать **массивом строк**: когда старый и новый URL живут вместе или есть алиасы, один и тот же mount / action вешается на несколько путей.

```typescript
router.get(['/users', '/user'], {
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

Пустой массив `[]` не регистрирует ни одного маршрута. При `disabled: true` вся группа не вешается.

### Как искать 404 при отладке

Недопустимые шаблоны вроде `/:` или незакрытых скобок в том же сегменте бросают ошибку при загрузке маршрутов на старте. Если запрос даёт 404, проверяйте в таком порядке:

1. Склеен ли `prefix`, получился ли полный путь.
2. Не перехватил ли его более конкретный статический путь.
3. Не записан ли wildcard без имени как `*`, из-за чего ключи params() не сходятся.
4. Нашёл ли файл `routers('./src/routers')`.

При сканировании каталога лучше класть туда только файлы Router: чем больше посторонних файлов, тем труднее понять, почему маршрут не повесился.

Фильтры списка и пагинация обычно идут через параметры после `?` в адресе, см. [строка запроса](/ru/web/query).
