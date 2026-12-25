---
outline: deep
---

# Стратегия Bearer

**Bearer** — частый HTTP-способ взять учётные данные: клиент пишет в запрос `Authorization: Bearer <token>`, сервер берёт token после этого и превращает его в «какой это пользователь». Спецификация — [RFC 6750](https://datatracker.ietf.org/doc/html/rfc6750); сам заголовок описан на [MDN Authorization](https://developer.mozilla.org/ru/docs/Web/HTTP/Headers/Authorization).

В aomex этот token **непрозрачный**: он не несёт данные пользователя. Сервер обязан искать его в кэше или базе. Не найден, нет заголовка или формат неверный — всё это «не вошёл», ответ **401**. Если хотите, чтобы токен сам нёс claims и сервер реже ходил в хранилище, смотрите [стратегию JWT](/ru/web/auth/auth-jwt-strategy); отозвать JWT в любой момент обычно всё равно требует короткого срока или чёрного списка. Как выбрать среди стратегий — на странице [Аутентификация](/ru/web/auth/).

Проект уже должен уметь `pnpm start`. Как писать маршруты — в [маршрутах API](/ru/web/router). Дальше вы ставите пакет, пишете вход и вешаете проверку; локально можно: войти и получить token → с заголовком вызвать `/api/me` и увидеть JSON своей личности → без заголовка или с неверным token увидеть **401**.

## Поставьте основной пакет

Bearer входит в `@aomex/auth`. В **корне проекта**:

```bash
pnpm add @aomex/auth
```

Импорт с подпути:

```typescript
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';
```

## Превратите token в пользователя

Создайте `src/auth.ts`. Этот demo использует `Map` в памяти для «token → пользователь», чтобы сразу запуститься локально. Перезапуск процесса опустошает Map; в проде перейдите на Redis или базу, см. [кэш](/ru/core/cache).

`onLoaded` — обязательный колбэк: после того как стратегия прочитала token из запроса, вы превращаете его в бизнес-личность. Если пользователя нет, верните `false`; фреймворк ответит **401**. Чтобы дать клиенту ясную причину, можно вернуть или бросить `AuthError` (тоже 401, но с вашим текстом).

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

type SessionUser = { userId: number; email: string; role: number };

/** Demo: token → пользователь. В проде — Redis / база */
export const sessions = new Map<string, SessionUser>();

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => { // [!code focus:7]
        const user = sessions.get(token);
        if (!user) {
          return false;
        }
        return user;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

`onAuthorize` проверяет роль. Здесь договорённость: большее число — больше прав; `authorize('bearer', 10)` значит не меньше 10. Если «вошёл — достаточно» и роль не проверяете, весь `onAuthorize` можно не писать. Как метод экземпляра используйте `this.getIdentity()`, чтобы взять объект, который вернул `onLoaded`.

Можно писать и так: «сначала принять аргумент права, потом вернуть функцию проверки» — выберите одну форму; типы пойдут за выбранной записью:

```typescript
onAuthorize: (minRole: number) => {
  return (identity) => {
    return identity.role >= minRole;
  };
},
```

По умолчанию читается только заголовок `Authorization`, и это должно быть `Bearer`, пробел и token. Нет `Bearer` или лишние пробелы — оба случая 401.

## Вход выдаёт token; приватные API его проверяют

Создайте `src/routers/account.router.ts`. На маршрут входа не вешайте `authenticate`, иначе люди без token никогда не войдут.

`signature('sha256', user.id)` генерирует случайный token. Второй аргумент может нести id пользователя для изоляции доменов; это не JWT. После выдачи сохраните token в своём `sessions` (или Redis), иначе следующий `onLoaded` его не найдёт.

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth, sessions } from '@/auth';

/** Демо-аккаунт. В проде — поиск в хранилище и проверка хэша пароля; открытый пароль в код не пишите */
const demoUser = {
  id: 1,
  email: 'ada@example.com',
  password: 'secret',
  role: 1,
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:35]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, 'Неверный email или пароль');
    }

    const token = auth.strategy('bearer').signature('sha256', demoUser.id);
    sessions.set(token, {
      userId: demoUser.id,
      email: demoUser.email,
      role: demoUser.role,
    });
    ctx.send({ token });
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('bearer')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.bearer.data);
  },
});

privateRouter.delete('/posts/:id', {
  mount: [auth.authorize('bearer', 10)],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

Убедитесь, что `src/web.ts` уже монтирует каталог маршрутов через `routers('./src/routers')`. Скаффолд сканирует `*.router.ts`; оба Router вступят в силу.

После успешной проверки `ctx.auth.bearer` имеет форму `{ token, data }`: `token` — сырая строка из запроса, `data` — объект, который вернул `onLoaded`. Данные пользователя читайте из `ctx.auth.bearer.data`; не считайте `ctx.auth.bearer` целиком пользователем.

`/posts/:id` требует `role >= 10`. У демо-аккаунта `role` равен 1, поэтому этот маршрут вернёт **403** — нарочно, чтобы вы увидели «вошёл, но прав не хватает».

`/posts/:id` вешает `authorize` сам по себе. Он опирается на то, что Router уже выполнил `authenticate('bearer')`. Повесить только `authorize` без предварительной проверки рантайм не подстрахует.

## Пройдите вход и неудачи через curl

Запуск из корня проекта:

```bash
pnpm start
```

В терминале должно быть видно, что сервер слушает порт `3000` (если меняли `PORT`, поменяйте и адреса ниже).

Сначала войдите и сохраните вернувшийся token:

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

При успехе похоже на:

```json
{ "token": "длинная шестнадцатеричная строка" }
```

Неверный email или пароль — **401**; тело похоже на `Неверный email или пароль`. Без [формата ошибок](/ru/web/errors) тело — простой текст; с ним тело становится JSON, который вы настроили.

Потом с token откройте свой профиль (замените `<token>` значением с прошлого шага):

```bash
curl -s http://localhost:3000/api/me \
  -H 'Authorization: Bearer <token>'
```

При успехе похоже на:

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

Каждую из этих неудач попробуйте один раз, чтобы потом узнавать симптомы:

```bash
# нет заголовка → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# только token, без Bearer → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H 'Authorization: <token>'

# вошёл, но роли не хватает → 403
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE http://localhost:3000/api/posts/1 \
  -H 'Authorization: Bearer <token>'
```

Без `formatError` тело 401 часто `Unauthorized`, тело 403 часто `Forbidden`. Если шаг 1 вернул 404, сначала проверьте, что файл маршрутов просканирован и префикс `/api`.

## Token может прийти из query или Cookie

По умолчанию принимается только `Authorization: Bearer <token>`; это первый выбор для прода. Встроенные страницы, скачивание файлов и SSE иногда не могут поставить этот заголовок; тогда в порядке массива добавьте query / cookie / body. Стратегия пробует слева направо и останавливается на первом попадании.

Query и body легко попадают в access log, Referer или записи прокси; по возможности их не берите. Схема с cookie должна сама выставить HttpOnly / Secure, и изменяющие запросы всё равно требуют [CSRF](/ru/web/security/csrf).

В `src/auth.ts` добавьте стратегии `tokenLoaders`:

```typescript
new AuthBearerStrategy({
  tokenLoaders: [ // [!code focus:4]
    { type: 'header', key: 'authorization' },
    { type: 'query', key: 'access_token' },
  ],
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

Когда `Authorization` отправить нельзя, но браузер может записать Cookie:

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'cookie', key: 'access_token' }], // [!code highlight]
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

Немногие старые клиенты кладут token в какое-то поле JSON body. Приложение по умолчанию разбирает JSON, поэтому `type: 'body'` может его прочитать; имя поля должно совпасть с `key`:

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'body', key: 'access_token' }],
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

`type: 'header'` принимает только двухчастную форму `Bearer <token>`; голый token в `authorization` не кладите. Для голого ключа берите [стратегию API Key](/ru/web/auth/auth-api-key-strategy).

## При выходе удалите этот билет

Отзыв Bearer значит «сервер больше не может найти этот token». В demo можно добавить маршрут выхода: взять текущий token из `ctx.auth.bearer.token` и удалить его из Map (или Redis). После этого тот же token на `/me` даст 401.

```typescript
privateRouter.post('/logout', {
  action: async (ctx) => {
    sessions.delete(ctx.auth.bearer.token); // [!code highlight]
    ctx.send(204, null);
  },
});
```

`onLoaded`, вернувший `false`, значит не вошёл. Не заменяйте это обычным бизнес-исключением, иначе легко получится 500, и клиент решит, что сервер упал. Для самодостаточного JWT берите [стратегию JWT](/ru/web/auth/auth-jwt-strategy); не считайте строку JWT непрозрачным Bearer и не ищите её в `Map`.

Когда генерируете OpenAPI, передайте в `generateOpenapi({ app })` тот же `WebApp`, на котором повесили `auth.authenticate('bearer')`, тогда в документации появится схема безопасности Bearer. См. [генерацию OpenAPI](/ru/openapi/).

Админка в браузере чаще держит сессию в HttpOnly Cookie; см. [стратегию Session](/ru/web/auth/auth-session-strategy).
