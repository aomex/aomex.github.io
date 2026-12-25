---
outline: deep
---

# Параметры пути

`42` в `/users/42` — параметр пути: он стоит внутри пути URL и указывает на «этот» ресурс. После того как маршрут записан как `/users/:id`, совпавший сегмент сначала появляется в `ctx.request.params` как **строка**.

В mount маршрута повесьте `params()` и через [валидаторы](/ru/validators/) проверьте тип и диапазон. После успешной проверки в бизнесе читайте `ctx.params`. Недопустимая форма возвращает **422**; форма верная, но такого человека в базе нет — тогда вы в action возвращаете **404**. Как писать шаблон пути (`:id`, необязательный сегмент, wildcard) — на странице [маршруты API · синтаксис пути](/ru/web/router#path-patterns-rou3). Если сервер ещё не поднят, сначала смотрите [вход Web-приложения](/ru/web/) и [маршруты API](/ru/web/router). `params()` импортируется из `@aomex/web`, `rule` — из `@aomex/common`, отдельный пакет не нужен.

## Превратить /users/:id в число

Создайте `src/routers/user.router.ts` (если файл уже есть, допишите этот маршрут):

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

function findUser(id: number) {
  return users.find((item) => {
    return item.id === id;
  });
}

router.get('/users/:id', { // [!code focus:15]
  mount: [
    params({
      id: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { id } = ctx.params;
    const user = findUser(id);
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

`:id` совпадает с любым куском текста, но это не значит, что это допустимый id. Диапазон и «целое ли» отдайте валидатору. Неверная форма — **422**, человека нет — **404**, иначе мониторинг посчитает «id написали неверно» как «ресурса нет».

Если после `if (!user)` ещё нужен `user`, пишите `return ctx.throw(...)`. Если только throw и не return, следующий код в типах всё ещё может считать `user` пустым.

После запуска сервера:

```bash
curl http://localhost:3000/users/1
curl http://localhost:3000/users/ab
curl http://localhost:3000/users/99
```

Первый вернёт JSON Ada. Второй: `ab` не целое, **422**. Третий: форма верная, но в списке нет, **404**. Если путь записан как `/user/1` (без s), маршрут вообще не совпадёт, тоже 404, но это «такого маршрута нет», params() не выполнится.

После `params({ id: rule.int().min(1) })` поле `ctx.params.id` — number. Имя в шаблоне маршрута и ключ в schema должны совпадать: маршрут пишет `:userId`, schema тоже должна писать `userId`. Без params() значение остаётся строкой, и `"42"` с `42` при сравнении легко перепутать.

::: warning
Не передавайте id ещё раз в query и не считайте query главнее. Если путь и query разошлись, кэш, права и логи не сойдутся.
:::

## UUID и несколько параметров на одном пути

Если внешний id — UUID, используйте `rule.uuid()`, чтобы произвольную строку не принять за допустимый первичный ключ. Что такое UUID и какие ещё формы бывают — на странице [rule.uuid()](/ru/validators/rules/uuid).

Вставьте весь блок ниже в `src/routers/user.router.ts` (можно заменить первый `/users/:id` этой страницы):

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: '550e8400-e29b-41d4-a716-446655440000', name: 'Ada' },
];

router.get('/users/:id', { // [!code focus:16]
  mount: [
    params({
      id: rule.uuid(),
    }),
  ],
  action: async (ctx) => {
    const user = users.find((item) => {
      return item.id === ctx.params.id;
    });
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

```bash
curl http://localhost:3000/users/550e8400-e29b-41d4-a716-446655440000
curl http://localhost:3000/users/1
```

Первый должен вернуть JSON Ada. Второй: `1` не UUID, **422**.

Если в одном пути несколько заполнителей, объявите все ключи в **одном** `params({ ... })`, имена должны совпадать с шаблоном маршрута:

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

Запрос `/users/1/posts/9`: в ответе оба поля — числа. `/users/ab/posts/9` даст **422**. Если пропустить один ключ, это значение не появится в `ctx.params`.

## Одна форма id на несколько маршрутов

Если `:id` повторяется в нескольких маршрутах, вынесите форму params в файл schema — так же, как переиспользуют body / query. Позже смена int на uuid — правка одного schema.

```typescript
// src/schemas/user-id-param.schema.ts
import { schema, rule } from '@aomex/common';

export const userIdParamSchema = schema({
  id: rule.uuid(),
});
```

```typescript
// src/routers/user.router.ts
import { params, Router } from '@aomex/web';
import { userIdParamSchema } from '@/schemas/user-id-param.schema';

export const router = new Router();

router.get('/users/:id', { // [!code focus:6]
  mount: [params(userIdParamSchema)],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Запрос с настоящим UUID, например `/users/550e8400-e29b-41d4-a716-446655440000`, должен дать 200; `/users/1` — 422.

После установки params() при генерации OpenAPI эти поля помечаются как параметры пути и обязательны (если у поля `optional()`, оно считается необязательным).

## Что делать, если у необязательного сегмента нет id

Когда маршрут записан как `:id?`, `:path*`, в результате совпадения **этого ключа может не быть**. Соответствующее поле в schema должно быть `.optional()` (или с `default`), иначе корректный запрос без этого сегмента на проверке станет 422.

Добавьте этот маршрут к `src/routers/user.router.ts` из первого demo этой страницы; в файле должны остаться `users` и `findUser`:

```typescript
router.get('/users/:id?', {
  mount: [params({ id: rule.int().min(1).optional() })], // [!code highlight]
  action: async (ctx) => {
    if (ctx.params.id == null) {
      ctx.send(users);
      return;
    }
    const user = findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

`/users` выводит всех; `/users/1` возвращает одного человека; `/users/ab` по-прежнему 422.

`:path+` значит хотя бы один сегмент, поле обычно обязательно. `:path*` допускает ноль сегментов, поле тоже через `optional()`. Как писать шаблон пути и кто выигрывает у статического пути — на странице [маршруты API · синтаксис пути](/ru/web/router#path-patterns-rou3).

Язык текста при ошибке проверки идёт за [WebApp.language](/ru/web/#language). Как объявить успешное тело и 404 — на странице [ограничение ответа](/ru/web/response).
