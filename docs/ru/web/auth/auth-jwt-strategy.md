---
outline: deep
---

# Стратегия JWT

**JWT** (JSON Web Token) — текст, разделённый точками на три части. Средняя — claims (payload), например id пользователя и роли; последняя — подпись. После того как сервер проверил подпись ключом, можно считать, что claims не меняли. Спецификация — [RFC 7519](https://datatracker.ietf.org/doc/html/rfc7519); введение — [jwt.io Introduction](https://jwt.io/introduction). Запрос по-прежнему часто идёт как `Authorization: Bearer <token>`; формат заголовка — на [MDN Authorization](https://developer.mozilla.org/ru/docs/Web/HTTP/Headers/Authorization).

В отличие от [стратегии Bearer](/ru/web/auth/auth-bearer-strategy): JWT **самодостаточный**. После проверки подписи серверу не нужно каждый раз искать сессию в Redis. Цена: уже выданный билет по умолчанию действителен до истечения. Чтобы сразу отозвать один билет, нужны короткий срок, refresh-токены или свой чёрный список. Payload может расшифровать и прочитать кто угодно; пароли туда не кладите. Если хотите в любой момент удалить любую сессию на сервере, Bearer плюс сохранённая сессия обычно проще. Выбор — на странице [Аутентификация](/ru/web/auth/).

Проект уже должен уметь `pnpm start`. Дальше вы ставите пакет, пишете вход и вешаете проверку; локально можно: войти и получить JWT → с заголовком вызвать `/api/me` и увидеть JSON личности → без заголовка, с неверной подписью или истёкшим token увидеть **401**.

## Поставьте пакет JWT и задайте секрет

Стратегия JWT живёт в отдельном пакете; основной пакет `@aomex/auth` тоже нужен. В **корне проекта**:

```bash
pnpm add @aomex/auth @aomex/auth-jwt-strategy
```

Симметричный ключ (одна и та же строка `secret` и выдаёт, и проверяет) подходит монолиту. В `.env` в корне проекта напишите достаточно длинную случайную строку, например:

```bash
JWT_SECRET=замените-на-случайную-строку-не-короче-32-символов
```

Скрипт запуска скаффолда читает `.env`. Прод-секреты в репозиторий не коммитьте.

## После проверки личность попадает в ctx.auth.jwt

Создайте `src/auth.ts`. `onVerified` вызывается после успешной проверки подписи: здесь можно сходить в хранилище и убедиться, что пользователь ещё есть и не забанен; если нет — верните `false` (**401**). Объект, который вы вернули, кладётся в `ctx.auth.jwt` как есть — у JWT **нет** слоя `{ token, data }`, в отличие от Bearer.

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

export const auth = new Auth({
  strategies: {
    jwt: new AuthJwtStrategy({
      secret: process.env.JWT_SECRET ?? 'dev-only-change-me',
      onVerified: (payload: { sub: string; roles?: string[] }) => { // [!code focus:6]
        return {
          userId: String(payload.sub),
          roles: payload.roles ?? [],
        };
      },
      onAuthorize(level: number) {
        const identity = this.getIdentity();
        return identity.roles.includes('admin') || level <= 1;
      },
    }),
  },
});
```

`process.env.JWT_SECRET ?? 'dev-only-change-me'` нужен только чтобы сначала запуститься локально. В проде обязательна настоящая переменная окружения, иначе любой может подделать токены.

`onAuthorize` пишется так же, как у Bearer: как метод экземпляра используйте `this.getIdentity()`, либо сначала примите аргумент и верните функцию проверки. Здесь договорённость: `authorize('jwt', 1)` значит хватит обычного вошедшего пользователя; для админа передайте больший `level`, и в личности должна быть роль `admin`. Если «JWT проверен — достаточно», `onAuthorize` можно не писать.

На параметре `onVerified` явно напишите тип payload (выше `{ sub: string; roles?: string[] }`). Тогда TypeScript сойдётся при выдаче и чтении.

## Вход выдаёт билет; приватные API его проверяют

Создайте `src/routers/account.router.ts`. На маршрут входа не вешайте `authenticate`. Выдача — `auth.strategy('jwt').signature(payload, { expiresIn: '7d' })`: второй аргумент — опции подписи jsonwebtoken; `expiresIn` может быть числом секунд или строкой вроде `'7d'` или `'2h'`. Билет без срока действует вечно; в проде так не делайте.

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth } from '@/auth';

const demoUser = {
  id: '1',
  email: 'ada@example.com',
  password: 'secret',
  roles: ['user'],
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:27]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, 'Неверный email или пароль');
    }

    const token = auth.strategy('jwt').signature(
      { sub: demoUser.id, roles: demoUser.roles },
      { expiresIn: '7d' },
    );
    ctx.send({ token });
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('jwt')],
});

privateRouter.get('/me', {
  mount: [auth.authorize('jwt', 1)],
  action: async (ctx) => {
    ctx.send({ userId: ctx.auth.jwt.userId, roles: ctx.auth.jwt.roles });
  },
});
```

Убедитесь, что в `src/web.ts` уже есть `routers('./src/routers')`.

После успеха личность читайте из `ctx.auth.jwt.userId`; не пишите `ctx.auth.jwt.data.userId`. При переходе с Bearer этот путь проще всего ошибиться.

| Стратегия | Что такое `ctx.auth[имя]` |
| --- | --- |
| Bearer | `{ token, data }`; пользователь в `data` |
| JWT | Сам возврат `onVerified` |

Payload JWT — только Base64, не шифрование. Браузер или логи могут его разобрать. Кладите только идентификаторы и роли; пароли и номера удостоверений не кладите.

## Успех и 401 через curl

```bash
pnpm start
```

Вход:

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

При успехе вернётся `{ "token": "JWT из трёх частей" }`. Скопируйте среднюю часть в [jwt.io](https://jwt.io): видны `sub`, `roles`, `exp`, и видно, что payload не зашифрован.

Вызов с билетом:

```bash
curl -s http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>"
```

При успехе похоже на `{ "userId": "1", "roles": ["user"] }`.

Потом попробуйте неудачи:

```bash
# нет заголовка → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# изменить последний символ token → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>x"
```

Без [формата ошибок](/ru/web/errors) тело 401 часто `Unauthorized`. Если `onVerified` вернул `false` (например пользователя уже нет), это тоже 401. Неверный email или пароль на входе тоже 401; тело похоже на `Неверный email или пароль`.

## Зафиксируйте алгоритм и audience

В проде лучше зафиксировать алгоритм и при необходимости сверять `audience` / `issuer`, чтобы не принять неожиданный алгоритм или билет, выданный для кого-то другого. `verifyOptions` должен совпасть с моментом выдачи: если в `signature` написали `audience: 'api'`, здесь пишите то же значение, иначе каждый запрос даст 401.

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' }, // [!code highlight]
  onVerified: (payload: { sub: string; jti?: string; roles?: string[] }) => {
    if (payload.jti && isRevoked(payload.jti)) {
      return false;
    }
    return {
      userId: String(payload.sub),
      roles: payload.roles ?? [],
    };
  },
});
```

Соответствующая выдача тоже должна слать тот же `audience`; когда нужен чёрный список, каждой карточке дайте `jwtid`:

```typescript
auth.strategy('jwt').signature(
  { sub: demoUser.id, roles: demoUser.roles },
  { expiresIn: '7d', audience: 'api', jwtid: crypto.randomUUID() },
);
```

`isRevoked` реализуйте сами (Set в памяти или Redis). Ключи чёрного списка лучше брать из `jti`; при выходе или смене пароля запишите этот id и поставьте срок, чтобы множество не росло бесконечно.

Если проверка внезапно даёт 401 на всё, сначала посмотрите, не уехали ли сильно часы сервера: истечение смотрит на локальные часы.

## Взять билет из Cookie или query

По умолчанию по-прежнему читается `Authorization` Bearer. Если SPA кладёт JWT в Cookie, или при отладке вы кладёте его в query, добавьте `tokenLoaders` (слева направо; первое попадание побеждает). Правила как у Bearer: заголовок должен быть из двух частей; query легко попадает в логи.

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' },
  tokenLoaders: [ // [!code focus:4]
    { type: 'header', key: 'authorization' },
    { type: 'cookie', key: 'access_token' },
  ],
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

Изменяющие запросы с Cookie всё равно требуют [CSRF](/ru/web/security/csrf). Если вход в браузере должен хранить в Cookie только непрозрачный id сессии, берите [стратегию Session](/ru/web/auth/auth-session-strategy).

## Асимметричные ключи и ротация старого ключа

Когда несколько сервисов проверяют билеты, а выдающая сторона хранит закрытый ключ, перейдите на `publicKey` + `privateKey`; `secret` больше не пишите. Выдача и проверка должны назвать один и тот же алгоритм, например `RS256`.

```typescript
import { readFileSync } from 'node:fs';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

const jwt = new AuthJwtStrategy({ // [!code focus:8]
  publicKey: readFileSync('public.pem'),
  privateKey: readFileSync('private.pem'),
  verifyOptions: { algorithms: ['RS256'] },
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});

const token = jwt.signature(
  { sub: '1' },
  { expiresIn: '7d', algorithm: 'RS256' },
);
```

После смены `secret` или открытого ключа старые билеты по умолчанию все дают 401. Чтобы дать ещё не истёкшим старым билетам переход, положите старый ключ в `legacySecretOrPublicKey` (массив, пробуется по порядку):

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  legacySecretOrPublicKey: [process.env.JWT_SECRET_OLD!], // [!code highlight]
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

После перехода уберите конфигурацию старого ключа, и старые билеты перестанут работать. Алгоритм и ротацию лучше закрыть на этой странице. Только когда способ взять учётные данные необычный и готовая JWT-стратегия не подходит, смотрите [свою стратегию аутентификации](/ru/advanced/auth-strategy).

Когда генерируете OpenAPI, передайте тот же `WebApp`, и в документации появится схема JWT Bearer. См. [генерацию OpenAPI](/ru/openapi/).
