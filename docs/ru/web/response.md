---
outline: deep
---

# Ограничение ответа

После обработки интерфейса результат нужно записать клиенту. Успех — `ctx.send`, отказ по бизнесу — `ctx.throw`, редирект — `ctx.redirect`, скачивание файла — `ctx.download`.

Если ещё нужно в TypeScript и OpenAPI ясно написать, «какие коды состояния может вернуть этот интерфейс и какой формы успешный body», дополнительно повесьте в mount маршрута `response()`. Он **не** проверяет ещё раз в рантайме то, что вы отправили через send, но сужает типы этих методов и пишет их в документацию интерфейса. Если объявили только 200, а в action стоит `send(201, ...)`, компилятор выдаст ошибку — так задумано.

Если сервер ещё не поднят или маршрутов ещё нет, сначала смотрите [вход Web-приложения](/ru/web/) и [маршруты API](/ru/web/router). `response()` импортируется из `@aomex/web`; правила полей успешного тела — `rule` из `@aomex/common`. Проверка входа: [строка запроса](/ru/web/query), [параметры пути](/ru/web/params), [тело запроса](/ru/web/body). Нужно ли сводить JSON ошибок к `{ code, message }` — на странице [формат ошибок](/ru/web/errors). Обёртка на весь сайт — на странице [обёртка тела ответа](/ru/web/envelope).

Без `response()` тоже можно вызывать `ctx.send`. Перед выкладкой лучше дописать успешные статусы и обычные 404 / 422, иначе в OpenAPI и типах ответ будет пустым.

## Сначала записать результат обратно

Если код состояния опустить, `ctx.send` по умолчанию **200**. 201, 204 и подобные пишите явно первым аргументом.

Отказ по бизнесу идёт через `ctx.throw`, код состояния только **4xx / 5xx**. Не заменяйте это на `throw new Error(...)`: такую ошибку проще принять за необработанную серверную. Если после `if (!user)` ещё нужен `user`, пишите `return ctx.throw(...)`, тогда дальше тип считает, что пользователь точно есть.

Редирект — `ctx.redirect`. Постоянный — **301**, временный чаще **302** (если передать только адрес и не писать код, по умолчанию 302).

Сначала зарегистрируйте все маршруты ниже в `src/routers/demo.router.ts`, чтобы сопоставить, как отправлять разные коды. Чтобы сначала прогнать, demo использует данные в памяти.

```typescript
// src/routers/demo.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/ping', {
  action: async (ctx) => {
    ctx.send('plain text');
  },
});

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.delete('/sessions/current', {
  action: async (ctx) => {
    ctx.send(204);
  },
});

router.get('/users/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const id = ctx.params.id;
    if (id !== 1) {
      return ctx.throw(404);
    }
    ctx.send({ id, name: 'Ada' });
  },
});

router.get('/old-profile', {
  action: async (ctx) => {
    ctx.redirect(301, '/profile');
  },
});
```

После запуска:

```bash
curl -i http://localhost:3000/ping
curl -i -X POST http://localhost:3000/users
curl -i -X DELETE http://localhost:3000/sessions/current
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/2
curl -i http://localhost:3000/old-profile
```

Сверьте: `/ping` — 200 чистый текст; POST `/users` — **201**; DELETE — **204** без JSON; `/users/1` — 200; `/users/2` — **404**; `/old-profile` — **301** и заголовок `Location`.

| Какой результат нужен | Как писать |
| --- | --- |
| 200 + body | `ctx.send(body)` или `ctx.send(200, body)` |
| Другой 2xx | `ctx.send(код состояния, body)` |
| 204 и подобные без body | `ctx.send(код состояния)` |
| Редирект 3xx | `ctx.redirect(код состояния, адрес)`; без кода по умолчанию 302 |
| 4xx / 5xx | `ctx.throw(код состояния, …)` |

Нет ресурса — `throw(404)`, успех — `send`. Не пишите `send(404, ...)` чтобы обозначить отказ: после установки `response()` 404 должен соответствовать `throw`.

`ctx.throw` ещё может нести текст или бизнес-код, подробности — на странице [формат ошибок](/ru/web/errors). Например `ctx.throw(403, { code: 'FORBIDDEN' })`.

## Отдать клиенту файл с диска

`ctx.download(путь к файлу)` потоково пишет файл с диска клиенту. По умолчанию как вложение (`Content-Disposition: attachment`). Если вторым аргументом передать `'inline'`, браузер попробует открыть файл, а не покажет диалог скачивания.

Возвращаемый Promise завершается, когда передача закончилась (всё отправили или соединение закрыли). Это удобно, чтобы «после скачивания удалить временный файл».

Добавьте этот маршрут в `src/routers/demo.router.ts`:

```typescript
router.get('/reports/today', {
  action: async (ctx) => {
    await ctx.download('./data/today.csv');
  },
});
```

Сначала положите в проект `./data/today.csv`, иначе клиент увидит ответ с ошибкой.

```bash
curl -i http://localhost:3000/reports/today
```

Должны увидеть заголовки скачивания вложения. Если файла нет, этого CSV не будет. Непрерывный поток событий — на странице [серверный push SSE](/ru/web/sse); не используйте download, чтобы пушить SSE.

## Объявить для /me статусы 200 и 404

Маршрут `/me` ниже: если пользователь найден — 200 и `{ id, name }`, иначе 404. Повесьте оба `response()`.

```typescript
// src/routers/me.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

let loggedIn = true;

router.get('/me', { // [!code focus:18]
  mount: [
    response({
      statusCode: 200,
      content: {
        id: rule.int(),
        name: rule.string(),
      },
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (!loggedIn) {
      return ctx.throw(404, 'not found');
    }
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

После запуска откройте `/me`: должно быть 200 и `{ "id": 1, "name": "Ada" }`. Смените в файле `loggedIn` на `false` и запросите снова — должно быть **404**.

После установки `content` для 200 вызов `ctx.send({ id, name })` должен совпасть с объявлением: нет поля, лишнее поле, неверный тип — редактор выдаст ошибку. После `response({ statusCode: 404 })` именно `ctx.throw(404, …)` становится разрешённым выходом отказа для этого маршрута в типах.

На один маршрут можно несколько раз повесить `response()`, отдельно для успеха и отказа. Один и тот же код состояния дважды не вешайте.

**201** и другие успешные статусы кроме 200 нужно явно писать в `send`. **204** — `ctx.send(204)`, не кладите ещё `{}`. **3xx** — `ctx.redirect`.

## Какие пояснения ещё можно писать на response()

`statusCode` обязателен. Остальное необязательно, добавляйте по необходимости:

| Опция | Что делает | Когда писать |
| --- | --- | --- |
| `content` | Форма body при успехе | Нужно сузить `ctx.send` и записать в OpenAPI |
| `contentType` | Медиатип в документации, например `'application/json'`, `'pdf'`, `'sse'` | Когда это не JSON / текст, который выводится по умолчанию; для SSE обязательно |
| `description` | Пояснение этого статуса в документации | Для тех, кто интегрируется |
| `example` | Пример значения в документации | Хотите, чтобы в Swagger сразу был образец |
| `headers` | Форма заголовков ответа (на каждый заголовок свой rule) | Нужно объявить свои заголовки в документации |
| `skipEnvelope` | При обёртке на весь сайт **только этот код состояния** отдаётся как есть | Скачивание CSV, PDF и т.п., см. ниже |

Если `contentType` не писать: объект или массив считаются JSON, обычная строка — текстом. Какие сокращения ещё можно писать, включая `'json'`, `'csv'`, `'pdf'`, смотрите по подсказкам типов.

Запись с пояснением и примером:

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
  description: 'Текущий пользователь',
  example: { id: 1, name: 'Ada' },
  headers: {
    'X-Request-Id': rule.string(),
  },
}),
```

Эти поля в основном попадают в OpenAPI и не меняют, как вы `send` в action. Чтобы реально отдать заголовок `X-Request-Id`, его всё равно нужно выставить в middleware или в action.

## При создании ресурса объявить 201

Успешное создание часто **201**, в body — id нового ресурса. В mount объявите `statusCode: 201`, в action обязательно `ctx.send(201, body)`.

Создайте `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, response, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:15]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1 }),
    }),
    response({
      statusCode: 201,
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send(201, { id: 1, name: ctx.body.name });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada"}'

curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":""}'
```

Первый при успехе даёт 201. Второй: `name` пустой, **422**. Если объявили 201, а написали `ctx.send({ id, name })` (по умолчанию 200), проверка типов не пройдёт.

## Успешное удаление — 204

Если удаление прошло и JSON возвращать не нужно, используйте **204**. После `response({ statusCode: 204 })` правильная запись — `ctx.send(204)`.

Создайте или измените `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, response, Router } from '@aomex/web';

export const router = new Router();

router.delete('/users/:id', {
  mount: [
    params({ id: rule.int().min(1) }),
    response({ statusCode: 204 }), // [!code highlight]
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (ctx.params.id !== 1) {
      return ctx.throw(404);
    }
    ctx.send(204);
  },
});
```

```bash
curl -i -X DELETE http://localhost:3000/users/1
curl -i -X DELETE http://localhost:3000/users/99
```

Первый — **204** без JSON. Второй — **404**. Не делайте при 204 ещё `send` с `{}`.

## Короткие ссылки и старые адреса — 3xx

Короткие ссылки, редирект после входа, перенос старого адреса на новый — 3xx. В бизнесе пишите `ctx.redirect`, заголовок `Location` сами не собирайте. В mount повесьте соответствующий `response({ statusCode: 302 })` (или другой 3xx), иначе в типах redirect не попадёт в разрешённые выходы.

Можно писать коды **300 / 301 / 302 / 303 / 307 / 308**.

Создайте `src/routers/go.router.ts`:

```typescript
// src/routers/go.router.ts
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/go', {
  mount: [
    response({ statusCode: 302 }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.redirect(302, 'https://example.com');
  },
});
```

```bash
curl -i http://localhost:3000/go
```

Должны увидеть 302 и `Location` на `https://example.com`.

## Список возвращает `{ total, items }`

Список часто возвращает `{ total, items }`, а не голый массив. Объявите эту форму через `response()` и согласуйте с входной пагинацией [query()](/ru/web/query): фронт и OpenAPI видят одну и ту же структуру.

Замените список в `src/routers/user.router.ts` на:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:25]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(1).max(50).default(20),
    }),
    response({
      statusCode: 200,
      content: {
        total: rule.int(),
        items: rule.array({
          id: rule.int(),
          name: rule.string(),
        }),
      },
    }),
  ],
  action: async (ctx) => {
    const { page, size } = ctx.query;
    ctx.send({
      total: 1,
      items: [{ id: page, name: `page-${size}` }],
    });
  },
});
```

```bash
curl 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=0'
```

Первый должен дать 200, в body есть `total` и `items`. Второй: `page=0` должен дать **422**.

Чтобы статус ошибки попал в OpenAPI, его нужно явно объявить здесь. Если писать только код состояния без `content`:

```typescript
response({ statusCode: 422 }),
```

Если глобально повешен [formatError](/ru/web/errors), объявления **4xx / 5xx** без `content` займут форму ошибки у formatError. Успешные коды форму ошибки не занимают. Сам formatError не добавляет статусы ошибок в документацию: если маршрут не пишет `response({ statusCode: 422 })`, в сгенерированной документации 422 из ниоткуда не появится.

## Для push-интерфейса объявить таблицу событий

Для push-интерфейса `contentType` пишут `'sse'` или `'text/event-stream'`. `content` записывают как «имя события → правило data этого события», это сужает `ctx.sse().send`. Можно сочетать только со `statusCode: 200`. Полный demo — на странице [серверный push SSE](/ru/web/sse).

```typescript
response({
  statusCode: 200,
  contentType: 'sse', // [!code highlight]
  content: {
    ready: { ok: rule.boolean() },
    tick: rule.object({ n: rule.number() }),
  },
}),
```

## При обёртке на весь сайт один статус всё равно отдать как есть

Если на весь сайт настроен [envelope](/ru/web/envelope), а какой-то статус всё равно должен уйти **без обёртки** (например сразу PDF), добавьте на соответствующий `response()` `skipEnvelope: true`. Это влияет только на `statusCode` в этом объявлении; остальные статусы того же маршрута по-прежнему оборачиваются. Рантайм и OpenAPI учитывают эту запись вместе.

Создайте `src/routers/report.router.ts`:

```typescript
// src/routers/report.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/report.pdf', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'application/pdf',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    await ctx.download('./data/report.pdf', 'inline');
  },
});
```

Сначала положите в проект `./data/report.pdf`.

Страницы документации, прямая отдача OpenAPI JSON и подобные служебные ответы могут в action написать `ctx.response.skipEnvelope = true`: этот ответ целиком не оборачивается. Для бизнес-маршрутов предпочтительнее опция `skipEnvelope` выше, тогда документация зарегистрирует это на соответствующем статусе.

Если объявили 200, а в action `send(201)`, типы выдадут ошибку: либо смените код в send, либо смените объявление `response()`. `response()` в рантайме body не сверяет, поэтому в action всё равно сами следите, чтобы найденные данные совпали с объявлением.

Какой формы JSON клиент получает при отказе — на странице [формат ошибок](/ru/web/errors).
