---
outline: deep
---

# Формат ошибок

Когда интерфейс через `ctx.throw` отказывает в запросе, если ничего не настраивать, клиент получает **чистый текст** (например `Not Found`). Многие фронты хотят, чтобы отказ тоже был JSON, например `{ "code": "NOT_FOUND", "message": "..." }`.

`formatError` — middleware, который это делает: вешается на mount, `handler` решает итоговый JSON, `content` фиксирует форму полей, и этой формой может пользоваться OpenAPI. Форму ошибок меняйте здесь. Не меняйте тело ответа в `app.on('error')` — к тому моменту часто уже поздно.

Если сервер ещё не поднят или маршруты ещё не умеют `ctx.throw`, сначала смотрите [вход Web-приложения](/ru/web/), [маршруты API](/ru/web/router), [ограничение ответа](/ru/web/response). `formatError` импортируется из `@aomex/web`; `rule` — из `@aomex/common`. Язык текста при ошибке проверки идёт за [WebApp.language](/ru/web/#language). Если успех и ошибка ещё должны лежать в одной обёртке `{ success, data }`, а внешний HTTP всегда 200, см. [обёртка тела ответа](/ru/web/envelope). Перед обёрткой обычно сначала по этой странице сводят ошибки к JSON.

В проекте из генератора часто уже есть `src/middleware/format-error.md.ts`. Можно сверяясь с этой страницей править тот файл или с нуля повесить на `src/web.ts`, как ниже.

## Сначала посмотреть, как выглядит без настройки

Любой маршрут, который падает, например:

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(404, 'user not found');
  },
});
```

После запуска:

```bash
curl -i http://localhost:3000/users/0
```

Пока formatError **ещё не повешен**, статус 404, body — чистый текст. После установки тот же запрос станет JSON.

## Свести весь сайт к `{ code, message }`

Откройте `src/web.ts` и поставьте `formatError` **перед** `routers(...)`. Тогда throw в любом маршруте сначала пройдёт этот слой.

```typescript
// src/web.ts
import { rule } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web'; // [!code --]
import { formatError, routers, WebApp } from '@aomex/web'; // [!code ++]
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({ // [!code ++]
      content: { // [!code ++]
        code: rule.string(), // [!code ++]
        message: rule.string(), // [!code ++]
      }, // [!code ++]
      handler(err) { // [!code ++]
        return { // [!code ++]
          code: err.code ?? 'ERROR', // [!code ++]
          message: err.message, // [!code ++]
        }; // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Снова запросите `/users/0`:

```bash
curl -i http://localhost:3000/users/0
```

Статус по-прежнему 404, body примерно `{ "code": "ERROR", "message": "user not found" }`. У `ctx.throw(404, 'user not found')` нет бизнес-кода, поэтому `err.code` пустой и падает в ваш `'ERROR'`.

В `err`, который получает `handler`, чаще всего нужны такие поля:

| Поле | Смысл |
| --- | --- |
| `err.statusCode` | HTTP-код, например 404, 422 |
| `err.code` | Бизнес-код. Читается при `ctx.throw(403, { code: 'FORBIDDEN' })` |
| `err.message` | Текст, уже обработанный по правилам: если можно раскрыть — ваше пояснение, иначе стандартная короткая фраза этого кода |
| `err.expose` | Можно ли отдать детали клиенту. Для 4xx по умолчанию да, для 5xx по умолчанию нет |

Возвращаемое значение `handler` должно совпадать с `content`. Лишнее поле или недостающее — TypeScript выдаст ошибку.

::: warning
Не кладите в возвращаемое значение `handler` стек, SQL и внутренние пути. Если нужно записать лог — через [logger](/ru/core/logger), внутренние детали клиенту не отдавайте.
:::

## Что ещё можно настроить кроме handler

Всё пишется в `formatError({ ... })`.

| Опция | Обязательно | Что делает |
| --- | --- | --- |
| `handler` | да | По ошибке собирает body ответа |
| `content` | нет | Форма полей body. После записи возвращаемое значение handler должно совпасть; OpenAPI тоже может занять эту форму |
| `statusCodes` | нет | Обрабатывать только перечисленные 4xx / 5xx. Если не писать — все ошибочные статусы |
| `contentType` | нет | Медиатип в документации. Если не писать, при объектном `content` считается JSON |
| `description` | нет | Пояснение, которое попадёт в документацию |
| `example` | нет | Пример в документации |
| `headers` | нет | Форма заголовков ответа в документации |

`handler` обязателен, поэтому минимальный пример выше его уже содержит. `content` настоятельно рекомендуется писать, иначе типы и документация форму не зафиксируют.

Если обрабатывать только ошибку проверки (422), а остальные ошибки отдать внешнему слою, используйте `statusCodes`:

```typescript
formatError({
  statusCodes: [422], // [!code highlight]
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  handler(err) {
    return {
      code: err.code ?? 'VALIDATION',
      message: err.message,
    };
  },
}),
```

Статусы вне списка (например бизнес-`ctx.throw(403)`) пойдут во внешний formatError. Если внешнего тоже нет, клиент всё ещё может увидеть чистый текст по умолчанию. Можно так сверить: пусть какой-то маршрут при ошибке проверки даёт 422, а в бизнесе `ctx.throw(403)`, затем запросите по очереди. 422 должен пройти этот JSON; 403 без внешнего formatError останется чистым текстом.

Пояснение и пример для документации:

```typescript
formatError({
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  description: 'Единое тело ошибки',
  example: { code: 'ERROR', message: 'user not found' },
  contentType: 'json',
  handler(err) {
    return {
      code: err.code ?? 'ERROR',
      message: err.message,
    };
  },
}),
```

Чтобы статус ошибки попал в OpenAPI, на маршруте ещё нужно написать [response()](/ru/web/response), например `response({ statusCode: 422 })`. Один только formatError без объявления 422 на маршруте — в сгенерированной документации этот ошибочный ответ из ниоткуда не появится. Успешные статусы (2xx) и 204 форму ошибки не занимают. 401 / 403, которые объявляет middleware аутентификации, если content не писали руками, тоже могут занять эту форму, см. [аутентификация](/ru/web/auth/).

## Сменить имена полей только у /admin

Глобальный formatError задаёт форму по умолчанию на весь сайт. Если `/admin` должен стать `error` / `detail`, повесьте ещё один слой в mount соответствующего Router. Ближний к маршруту слой первым встречает throw, поэтому под `/admin` идёт внутренняя форма, остальные пути — внешняя.

```typescript
// src/routers/admin.router.ts
import { rule } from '@aomex/common';
import { formatError, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [
    formatError({ // [!code focus:12]
      content: {
        error: rule.string(),
        detail: rule.string().optional(),
      },
      handler(err) {
        return {
          error: err.code ?? 'ADMIN_ERROR',
          detail: err.message,
        };
      },
    }),
  ],
});

router.get('/ping', {
  action: async (ctx) => {
    ctx.throw(403, { code: 'FORBIDDEN' });
  },
});
```

Запрос `/admin/ping` должен показать `{ "error": "FORBIDDEN", "detail": "..." }`. throw на других путях по-прежнему глобальный `{ code, message }`.

Повесить внутренний formatError **после** глобальных `routers` бесполезно: запрос до этого слоя не дойдёт. Форму, нужную только группе, вешайте на этот Router.

## Как throw в маршруте

`ctx.throw` завершает текущий запрос и входит в обработку ошибки. Частые записи:

```typescript
ctx.throw(404);
ctx.throw(400, 'name required');
ctx.throw(403, { code: 'FORBIDDEN' });
```

Третья кладёт бизнес-код в объект. handler у formatError читает его из `err.code`.

По умолчанию 5xx не отдаёт клиенту ваш текст как есть (чтобы не утекли внутренности). Если пояснение этого 5xx можно раскрыть:

```typescript
ctx.throw(500, 'payment gateway timeout', { expose: true });
```

При `expose: true` в ответе появится написанный вами message. Не кладите туда SQL и пути на диске.

Если заодно нужны заголовки ответа, их можно положить в `headers` третьего аргумента. Если клиенту стоит повторить позже, добавьте `Retry-After`:

```typescript
ctx.throw(429, 'too many requests', {
  headers: { 'Retry-After': '30' },
});
```

Только `Set-Cookie` можно писать массивом строк, остальные заголовки — строкой или числом.

Запись `if (!user) { return ctx.throw(404); }` позволяет следующему коду считать `user` точно существующим.

Если formatError повесить после `routers`, throw из маршрута до него не дойдёт, клиент по-прежнему получит чистый текст. Если поля, которые вернул `handler`, не совпадают с `content`, проверка типов не пройдёт. Бизнес-отказ через `ctx.send(404, ...)`: после установки response() типы не сходятся, и это расходится с договорённостью «отказ идёт через throw».

Непогашенные исключения пишутся в logger, переданный во входе. Обычно не нужно слушать `app.on('error')` только ради лога. **Не меняйте там тело ответа.** См. [вход приложения · app.on('error')](/ru/web/#apponerror).

Если успех и ошибка ещё должны делить одну обёртку, а внешний HTTP всегда 200, дальше смотрите [обёртка тела ответа](/ru/web/envelope).
