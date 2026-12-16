---
outline: deep
---

# Ограничение ответа

В action маршрута ответ пишут через `ctx.send` / `ctx.throw` / `ctx.redirect`. Повесьте `response()` в mount, чтобы объявить допустимые коды и форму тела успеха — способ отправки не меняется, но типы этих трёх методов сужаются и попадают в OpenAPI. Объявили 200, а сделали `send(201)` — компилятор краснеет намеренно.

## Как записать ответ

Без кода статуса `ctx.send` даёт **200**; для 201, 204 и т.п. статус передают первым аргументом. Отказ бизнеса — через `ctx.throw` (только **4xx / 5xx**), не `throw new Error`: иначе публичные 4xx попадут в лог как 5xx. После `if (!user) { … }`, если дальше ещё нужен `user`, пиши `return ctx.throw(...)` — иначе типы не сузятся и ниже значение всё ещё может считаться пустым. Редирект — `ctx.redirect`: постоянный **301**, временный обычно **302** (если статус опущен — по умолчанию 302).

```typescript
router.get('/ping', {
  action: async (ctx) => {
    ctx.send('plain text'); // [!code highlight]
  },
});
```

```typescript
router.post('/users', {
  action: async (ctx) => {
    const user = await createUser(ctx.body);
    ctx.send(201, { id: user.id }); // [!code highlight]
  },
});
```

```typescript
router.delete('/sessions/current', {
  action: async (ctx) => {
    await revokeSession(ctx);
    ctx.send(204); // [!code highlight]
  },
});
```

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router();

router.get('/users/:id', {
  // [!code focus:12]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404); // [!code highlight]
    }
    if (!canView(ctx, user)) {
      return ctx.throw(403, { code: 'FORBIDDEN' });
    }
    ctx.send(user);
  },
});
```

```typescript
router.get('/old-profile', {
  action: async (ctx) => {
    ctx.redirect(301, '/profile'); // [!code highlight]
  },
});
```

| Код                 | Как обычно отправляют                       |
| ------------------- | ------------------------------------------- |
| `200`               | `send(body)` или `send(200, body)`          |
| Прочие 2xx          | `send(status, body)`                        |
| 204 и т.п. без body | `send(status)`                              |
| 3xx                 | `redirect(status, url)` (без статуса → 302) |
| 4xx / 5xx           | `throw(status, …)`                          |

`ctx.download(path)` отдаёт файл потоком; Promise завершается после окончания потока — удобно для временных файлов «скачал и удали». Постоянная отдача: [SSE](/ru/web/sse).

## Сужение типов через response()

Нет ресурса → `throw(404)`, успех → `send` — не смешивайте в `send(404)`. `response()` ограничивает компиляцию и документацию и **не** перепроверяет body `send` в рантайме.

```typescript
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/me', {
  // [!code focus:19]
  mount: [
    response({
      // [!code highlight]
      statusCode: 200,
      content: {
        id: rule.int(),
        name: rule.string(),
      },
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) {
      return ctx.throw(404, 'not found');
    }
    ctx.send({ id: user.id, name: user.name });
  },
});
```

После `content` для 200 `ctx.send({ id, name })` должен совпадать с выводом валидатора. После `response({ statusCode: 404 })` `ctx.throw(404, …)` — законный выход. **201** и прочие не-200 2xx в `send` требуют **явного статуса**; **204** — `ctx.send(204)` без `{}`. **3xx** — `ctx.redirect(status, url)`. `response()` можно вешать несколько раз: отдельно успех и ошибки.

## Создание ресурса 201

В REST «создано» часто дают **201**, в body — поля нового ресурса. Объявите `response({ statusCode: 201, content: ... })` и в action `ctx.send(201, body)`, чтобы тип и OpenAPI считали 201 законным выходом.

```typescript
import { body } from '@aomex/web';

router.post('/users', {
  // [!code focus:15]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1 }),
    }),
    response({
      // [!code highlight]
      statusCode: 201,
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    const user = await createUser(ctx.body);
    ctx.send(201, { id: user.id, name: user.name });
  },
});
```

## Успешное удаление 204

Удаление без JSON → **204 No Content**. После `response({ statusCode: 204 })` правильный вызов — `ctx.send(204)`; не кладите `{}` в 204.

```typescript
import { params } from '@aomex/web';

router.delete('/users/:id', {
  mount: [
    params({ id: rule.int().min(1) }),
    response({ statusCode: 204 }), // [!code highlight]
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const ok = await deleteUser(ctx.params.id);
    if (!ok) {
      return ctx.throw(404);
    }
    ctx.send(204);
  },
});
```

## Редирект 3xx

Короткие ссылки, редирект после логина, перенос старых URL — **3xx** через `ctx.redirect(status, url)`, не руками `Location`. Повесьте `response({ statusCode: 302 })` (или другой 3xx), чтобы redirect стал типизированным законным выходом. Допустимые коды: **300 / 301 / 302 / 303 / 307 / 308** (устаревший 305 не входит).

```typescript
router.get('/go', {
  mount: [
    response({ statusCode: 302 }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.redirect(302, 'https://example.com');
  },
});
```

## Конверт списка с пагинацией

Списки часто отдают `{ total, items }` под 200, а не голый массив. Согласуйте `response({ statusCode: 200, content: { total, items: rule.array(...) } })` с [query()](/ru/web/query), чтобы клиент и OpenAPI видели одну форму.

```typescript
import { query } from '@aomex/web';

router.get('/users', {
  // [!code focus:22]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(1).max(50).default(20),
    }),
    response({
      // [!code highlight]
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
    const { total, items } = await listUsers({ page, size });
    ctx.send({ total, items });
  },
});
```

Чтобы коды ошибок попали в OpenAPI, объявите их здесь явно. Только валидационный 422 без формы полей часто совпадает с глобальным `formatError` (сам formatError не пишет слоты в доке — заимствует эта запись `response()`; только **4xx / 5xx**; успешные коды без `content` не получают error-конверт):

```typescript
response({ statusCode: 422 }),
```

Для SSE: `contentType: 'sse'` (или `text/event-stream`); `content` как **имя события → правило data** сужает `ctx.sse().send`. Подробности: [SSE](/ru/web/sse).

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

## Пропуск обёртки ответа

При сайте с [envelope](/ru/web/envelope) оставьте статус **голым**, добавив `skipEnvelope: true` на соответствующий `response()`. Затрагивается только этот `statusCode`; остальные на том же маршруте по-прежнему оборачиваются. Регистрируется и в рантайме, и в OpenAPI.

```typescript
router.get('/report.pdf', {
  // [!code focus:12]
  mount: [
    response({
      statusCode: 200,
      contentType: 'application/pdf',
      content: rule.string(),
      skipEnvelope: true, // [!code highlight]
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    ctx.send(await loadPdf());
  },
});
```

Страницы документации и сырой OpenAPI JSON можно также пометить через `ctx.response.skipEnvelope = true` в action (безусловный пропуск этой записи). На бизнес-маршрутах лучше опция выше, чтобы документация не пропускала статус.

Без `response()` `ctx.send` тоже работает; перед продом добавьте успех и типичные 422/404, иначе OpenAPI и типы пустые. Объявили 200, а в action `send(201)` — ошибка типов: поправьте код или объявление `response()`.

## Дальше

- [Формат ошибок](/ru/web/errors) (JSON 4xx/5xx вместе с response)
- [Обёртка ответа](/ru/web/envelope) (внешний HTTP 200, единое тело; `skipEnvelope`)
- [Тело запроса](/ru/web/body) / [Query](/ru/web/query) (симметричная сторона ввода)
- [Генерация OpenAPI](/ru/openapi/)
