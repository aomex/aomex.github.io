---
outline: deep
---

# Обёртка тела ответа

Некоторые команды хотят, чтобы **успех и ошибка шли в одной JSON-обёртке** (например `{ success, data, statusCode }`), а внешний HTTP-код всегда был **200**. Настоящий бизнес-код пишется в body. Фронт разбирает одну структуру и не ветвится по HTTP-коду каждого интерфейса.

Опция `envelope` у `WebApp` как раз это делает: до передачи ответа клиенту исходные body и код состояния оборачиваются по объявленной вами структуре. В маршрутах по-прежнему обычные `ctx.send(201, …)` / `ctx.throw(400, …)`, в каждом action обёртку руками писать не нужно.

Без `envelope` HTTP-код тот, который вы записали через `send` / `throw`, body тоже без обёртки. Если сервер ещё не поднят и маршруты ещё не умеют `send` / `throw`, сначала смотрите [вход Web-приложения](/ru/web/) и [ограничение ответа](/ru/web/response). Лучше сначала повесить `formatError` по странице [формат ошибок](/ru/web/errors), тогда при отказе в `data` будет JSON, а не чистый текст. `envelope` импортируется из `@aomex/web` и пишется в том же `src/web.ts`, что и `WebApp`. При генерации OpenAPI передавайте **тот же** `app`, у которого настроен envelope, см. [генерация OpenAPI](/ru/openapi/).

## Включить обёртку во входе

Откройте `src/web.ts`. `envelope.content` описывает, какие ключи есть у обёртки. Ниже самый частый вариант: `success` — успех или нет, `statusCode` — исходный HTTP-код, `data` — исходный body.

Одновременно повесьте `formatError` перед `routers`.

```typescript
// src/web.ts
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:7]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
  },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Потом подготовьте два маршрута — успешный и ошибочный (можно в `src/routers/hello.router.ts`):

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(400, 'invalid id');
  },
});
```

После запуска:

```bash
curl -i -X POST http://localhost:3000/users
curl -i http://localhost:3000/users/0
```

У обоих ответов **HTTP-статус 200**. Первый body примерно такой:

```json
{ "success": true, "statusCode": 201, "data": { "id": 1 } }
```

Второй примерно такой:

```json
{
  "success": false,
  "statusCode": 400,
  "data": { "code": "ERROR", "message": "invalid id" }
}
```

Клиент должен смотреть `success` / `statusCode` в body, **нельзя смотреть только HTTP-код**. Исключение — редиректы и ответы без body, см. ниже «какие ответы остаются как есть».

Если включить только envelope и не повесить formatError, ошибочный `data` часто будет строкой чистого текста. Если клиент по-прежнему пишет «HTTP не 200 — ошибка», бизнес-отказ он примет за успех.

## content и description

| Опция | Обязательно | Что делает |
| --- | --- | --- |
| `content` | да | Структура JSON обёртки |
| `description` | нет | Пояснение в OpenAPI к тому 200-ответу, который получился после обёртки |

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
  },
  description: 'Единая бизнес-обёртка',
},
```

`content` может вкладывать обычные объекты. Каждый лист может быть только встроенным слотом ниже или `envelope.slot(...)`. Не пишите напрямую `rule.string()`: у такого правила нет «откуда взять значение в рантайме».

## Три встроенных слота

| Слот | Что подставляется в рантайме |
| --- | --- |
| `envelope.success` | Был ли исходный код меньше 400. Меньше 400 — `true` |
| `envelope.payload` | Тело ответа до обёртки (JSON-объект, строка или пусто) |
| `envelope.statusCode` | HTTP-код до обёртки. После записи внешний слой всё равно становится 200 |

Имена ключей обёртки выбираете вы. Если хотите `result` вместо `data`, повесьте `envelope.payload` на `result`:

```typescript
envelope: {
  content: {
    ok: envelope.success,
    result: envelope.payload, // [!code highlight]
  },
},
```

## В обёртке ещё версия или текущий путь

Если в обёртке нужны версия, текущий путь и подобные значения, используйте `envelope.slot(правило, функция значения)`. Первый аргумент — для OpenAPI; второй вызывается при реальной записи ответа.

Первый аргумент функции значения — `{ success, payload, statusCode }` (те же три встроенных слота). Второй — ctx текущего запроса, можно читать путь, заголовки и т.п.

Если нужна только константа, эти два аргумента можно не использовать:

```typescript
import { rule } from '@aomex/common';
import { envelope } from '@aomex/web';

envelope: {
  content: {
    meta: {
      ok: envelope.success,
      code: envelope.statusCode,
      version: envelope.slot(rule.string(), () => { // [!code highlight]
        return '1.0';
      }),
    },
    result: envelope.payload,
  },
},
```

Чтобы взять значение из текущего запроса, используйте второй аргумент `ctx`:

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
    path: envelope.slot(rule.string(), (_vars, ctx) => { // [!code highlight]
      return ctx.request.pathname;
    }),
  },
},
```

Возвращаемое значение функции должно соответствовать правилу из первого аргумента. Лишние поля — типы выдадут ошибку.

Откройте любой интерфейс: в body должно появиться поле вроде `"path": "/users"`.

## Как сочетать с formatError и response()

[formatError](/ru/web/errors) сначала сводит `ctx.throw` к единому JSON ошибок, потом этот JSON кладётся в обёртку как `envelope.payload`. Лучше настраивать вместе.

[response()](/ru/web/response) по-прежнему объявляет форму успешного / ошибочного body по **исходному** коду состояния. Обёртка не меняет, как action делает send / throw, меняется только итоговая внешняя оболочка. Бизнес-код продолжает писать `send(201)`, `throw(404)`, не переписывайте на «всегда send 200».

Если несколько кодов не нужно оборачивать, регистрируйте это на соответствующем `response({ skipEnvelope: true })`, см. ниже «экспортный интерфейс без обёртки».

Если какой-то middleware уже закодировал JSON в строку, а Content-Type — `application/json`, при обёртке строка сначала разбирается обратно в объект и кладётся в `data`, чтобы `data` не стала одним куском текста с экранированием.

## Какие ответы остаются как есть

Эти ответы **пишутся как есть**, без обёртки и без смены HTTP на 200:

| Случай | Почему |
| --- | --- |
| Редирект **3xx** | Редирект идёт по заголовку `Location`, нельзя превратить в JSON-обёртку |
| Статусы без body: **204 / 205 / 304** и подобные | У них самого body нет |
| **SSE** (`text/event-stream`) | События пушатся по одному, их нельзя свернуть в один JSON |
| Поток файла, Buffer | Скачивание или бинарные данные, JSON-обёртка не подходит |

Обычный JSON, строка, пустой body (включая 404 по умолчанию, когда маршрут не совпал) оборачиваются.

Если одновременно повешен [ETag](/ru/web/middleware/etag), после переписывания body обёрткой исходный ETag снимается, чтобы контрольное значение не разъехалось с содержимым после обёртки. Для интерфейсов с условным кэшем это проверьте или пропустите обёртку для этого выхода.

## Экспортный интерфейс без обёртки

Если envelope включён на весь сайт, а отдельный выход всё равно должен отдать исходный ответ (скачивание, совместимость со старым клиентом, HTML-страница документации), есть два способа.

**Для бизнес-маршрутов предпочтительнее `response({ skipEnvelope: true })`.** Пропускается только тот код состояния из этого объявления; остальные коды по-прежнему оборачиваются. Документация тоже регистрирует это.

```typescript
// src/routers/export.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/export.csv', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'text/csv',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send('id,name\n1,Ada\n');
  },
});
```

Этот маршрут: при успехе сразу отдаёт текст CSV; если проверка не прошла и дошло до 422, всё равно надевается общая обёртка.

```bash
curl -i http://localhost:3000/export.csv
```

При успехе должно быть тело CSV, а не обёртка `{ success, data }`.

На один маршрут можно несколько раз повесить `response()`, каждый сам решает, нужен ли `skipEnvelope`.

Страницы документации и прямая отдача OpenAPI JSON могут в action написать `ctx.response.skipEnvelope = true`: этот ответ не оборачивается независимо от итогового кода. Для бизнес-интерфейсов предпочтительнее `response({ skipEnvelope: true })`, тогда документация соответствует конкретному статусу.

```typescript
action: async (ctx) => {
  ctx.response.skipEnvelope = true;
  ctx.send({ openapi: '3.2.0' });
},
```

## При генерации OpenAPI передать тот же app

При вызове `generateOpenapi` или Console `openapi()` передавайте **тот же** `WebApp` (`app`), у которого уже настроен envelope. В результате исходные 2xx и 4xx / 5xx сворачиваются в структуру обёртки под HTTP **200** (успех и отказ часто делятся на две ветки, `success` соответственно `true` / `false`). Статусы без обёртки вроде 3xx, 204 и статусы, зарегистрированные с `skipEnvelope: true`, остаются как есть.

Если у одного интерфейса есть и «200 без обёртки», и успех / отказ, которые нужно обернуть, в документации у этого 200 JSON будут перечислены обе формы. `envelope.description` пишется в пояснение свёрнутого 200.

Если этот `app` не передать, документация всё ещё может писать «201 + исходный body», а на проде будет «200 + обёртка», и интеграция споткнётся. Подробности — на странице [генерация OpenAPI](/ru/openapi/).
