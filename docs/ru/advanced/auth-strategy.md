---
outline: deep
---

# Своя стратегия аутентификации

[Bearer](/ru/web/auth/auth-bearer-strategy), [API Key](/ru/web/auth/auth-api-key-strategy), [JWT](/ru/web/auth/auth-jwt-strategy) и [Session](/ru/web/auth/auth-session-strategy) уже закрывают частые способы взять учётные данные: из заголовка `Authorization`, Cookie или `x-api-key`. Эта страница — для **первого раза, когда стратегию пишете сами**: шлюз уже проверил личность и только положил на запрос свой заголовок; или сертификаты устройств, своя подпись и похожее, что готовые стратегии прочитать не могут.

Вы всё равно хотите те же договорённости:

- Маршруты вешают `auth.authenticate` / `authorize`
- Не узнали личность — **401**; узнали, но прав не хватает — **403**
- Бизнес читает личность из `ctx.auth.имяСтратегии`
- Сгенерированный OpenAPI может нести security и 401

Cookie-сессии берите сразу из [стратегии Session](/ru/web/auth/auth-session-strategy); на этой странице их не переписывайте. Если нужно только повесить `user` на `ctx` и 401 / OpenAPI не важны, обычный [middleware](/ru/core/middleware) тоже заработает, но ветку без входа и документацию придётся писать самим. Как вешать `authenticate` / `authorize` — на странице [Аутентификация](/ru/web/auth/). Смена JWT на асимметричный ключ или ротация старого ключа остаётся на стратегии JWT; своя не нужна. См. конец этой страницы.

Проект уже должен уметь `pnpm start`. Дальше вы пишете стратегию и вешаете маршруты; локально можно: без `x-user-id` → **401**; заголовок есть, но роли не хватает → **403**; заголовок и роль верные → `/admin/dashboard` возвращает JSON.

## Поставьте основной пакет

Своя стратегия использует `Strategy` и `AuthError` из основного пакета; пакет JWT ставить не нужно. В **корне проекта**:

```bash
pnpm add @aomex/auth
```

## Сначала решите форму личности после узнавания

Сначала решите, что успешный съём учётных данных должен положить в `ctx.auth`. Пример этой страницы: шлюз ставит заголовок `x-user-id` в число, а бизнес хочет читать `{ userId: number }`.

В своей стратегии **что вернул `authenticate`, то и есть `ctx.auth.имяСтратегии`**. Вернули `{ userId: 1 }` — бизнес пишет `ctx.auth.gateway.userId`. Это отличается от `{ token, data }` у Bearer и `{ sessionId, data }` у Session — те две формы оборачивают готовые стратегии; вам не нужно ещё раз оборачивать слой `data`.

Второй параметр типа — список дополнительных аргументов, которые получит `authorize`. Например, имена ролей как `[string]`, тогда можно `.authorize('admin')`.

## Создайте файл стратегии

Создайте `src/auth/gateway.strategy.ts`. Вы наследуете `Strategy` и реализуете два метода:

- `authenticate(ctx)`: взять учётные данные из текущего запроса и превратить в личность. Нет или неверно: вернуть `false`, либо вернуть / бросить `AuthError`.
- `authorize(identity, ...args)`: первый аргумент — личность, которую только что вернул `authenticate`; дальше идут значения из `authorize('admin')` на маршруте.

Не бросайте здесь обычный `Error`, чтобы сказать «не вошёл»: это станет **500**, и клиент решит, что сервер упал. Не вошёл — `false` или `AuthError`.

```typescript
// src/auth/gateway.strategy.ts
import { Strategy, AuthError } from '@aomex/auth';
import type { WebContext } from '@aomex/web';

async function userHasRole(userId: number, role: string) {
  // Demo: пользователь 1 — admin, остальные нет. В проде — поиск в хранилище.
  return userId === 1 && role === 'admin';
}

export class GatewayStrategy extends Strategy<{ userId: number }, [string]> { // [!code focus:18]
  protected async authenticate(ctx: WebContext) {
    const header = ctx.request.headers['x-user-id'];
    const raw = Array.isArray(header) ? header[0] : header;
    if (!raw) {
      return false;
    }
    const userId = Number(raw);
    if (!Number.isFinite(userId) || userId <= 0) {
      return new AuthError('Неверный пользователь шлюза');
    }
    return { userId };
  }

  protected async authorize(identity: { userId: number }, role: string) {
    return userHasRole(identity.userId, role);
  }
}
```

Как возвраты ложатся на HTTP:

| `authenticate` вернул | Результат |
| --- | --- |
| Объект личности | Записывается в `ctx.auth`; запрос идёт дальше |
| `false` | Не вошёл → **401** |
| `AuthError` (вернули или бросили) | Отказ проверки с вашим текстом → **401** |

| `authorize` вернул | Результат |
| --- | --- |
| `true` | Пропуск |
| `false` или `AuthError` | **403** |

Готовые стратегии в `onAuthorize` могут звать `this.getIdentity()`. Своя стратегия должна брать первый аргумент `authorize`; не считайте, что у базового класса есть `getIdentity`.

`ctx.request.headers['x-user-id']` читает заголовок запроса. Нет заголовка — считаем, что не вошёл. Эта страница предполагает, что шлюз впереди уже гарантирует: этот заголовок нельзя подделать из публичного интернета. Если API открыт в публичный интернет, любой может сам добавить этот заголовок; входом это считать нельзя.

## Отдайте Auth; ключ — имя стратегии

Создайте `src/auth/index.ts` (если в проекте уже есть `src/auth.ts`, слейте `gateway` в тот же `strategies` и поменяйте путь import в маршруте ниже):

```typescript
// src/auth/index.ts
import { Auth } from '@aomex/auth';
import { GatewayStrategy } from './gateway.strategy';

export const auth = new Auth({
  strategies: {
    gateway: new GatewayStrategy(), // [!code highlight]
  },
});
```

Ключ `gateway` решает три вещи; во всех трёх должно быть одно и то же слово:

1. `auth.authenticate('gateway')`
2. `ctx.auth.gateway`
3. Схема OpenAPI, которую вы повесите позже (имя схемы может отличаться, но должно совпасть со способом съёма учётных данных)

## Повесьте на админские маршруты

Создайте `src/routers/admin.router.ts`. `/admin/dashboard` требует узнанного пользователя и роль `admin`. Публичные API вроде health check на этот Router не кладите.

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/auth/index';

export const router = new Router({
  prefix: '/admin',
  mount: [auth.authenticate('gateway')],
});

router.get('/dashboard', { // [!code focus:6]
  mount: [auth.authenticate('gateway').authorize('admin')],
  action: async (ctx) => {
    const userId = ctx.auth.gateway.userId;
    ctx.send({ userId });
  },
});
```

Router уже повесил `authenticate('gateway')`; цепочка на маршруте ещё раз — чтобы одновременно проверить роль. Можно и разделить: сначала проверка, потом `auth.authorize('gateway', 'admin')`. Повесить только `authorize` без предварительной проверки рантайм не подстрахует.

`ctx.auth.gateway.userId` уже number. Когда роли не хватает, фреймворк сразу отдаёт 403; в action ещё раз проверять `admin` не нужно (более тонкие бизнес-права — отдельно).

Убедитесь, что `src/web.ts` уже монтирует `routers('./src/routers')`.

## 401, 403 и 200 через curl

```bash
pnpm start
```

Каждый из трёх исходов ударьте один раз:

```bash
# 1. нет заголовка → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard

# 2. заголовок есть, но пользователь 2 не admin → 403
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 2'

# 3. пользователь 1 и admin → 200
curl -s http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 1'
```

При успехе тело шага 3 — `{ "userId": 1 }`. Заголовок `abc` или `0` идёт путём `AuthError`, **401**, тело похоже на `Неверный пользователь шлюза`. Без [формата ошибок](/ru/web/errors) обычные тела 401 / 403 часто `Unauthorized` / `Forbidden`.

Если шаг 1 вернул 404, проверьте, что файл маршрутов просканирован и префикс `/admin`.

## Добавьте security в OpenAPI

Рукописная стратегия по умолчанию только добавляет описание ответа **401** к операциям, которые повесили проверку. Если не объявить security scheme, Authorize в Swagger не совпадёт с вашим своим заголовком, и клиент, сгенерированный как Bearer, будет получать 401 снова и снова.

Перекройте `openapi()` в классе `GatewayStrategy` в `src/auth/gateway.strategy.ts`. Оставьте описание 401, которое уже написал базовый класс, потом добавьте security. В начало файла добавьте `import type { OpenApiInjector }`. Поля сверяйте с подсказками типов в редакторе:

```typescript
protected override openapi(): OpenApiInjector {
  const base = super.openapi();
  return {
    ...base,
    onDocument(document) {
      document.components ||= {};
      document.components.securitySchemes ||= {};
      document.components.securitySchemes['gatewayUser'] ||= {
        type: 'apiKey',
        in: 'header',
        name: 'x-user-id',
      };
    },
    onMethod(methodItem, opts) {
      base.onMethod?.(methodItem, opts);
      methodItem.security ||= [];
      methodItem.security.push({ gatewayUser: [] });
    },
  };
}
```

Перегенерируйте, как в [генерации OpenAPI](/ru/openapi/), затем откройте операцию: должны быть `gatewayUser` и 401 (если маршрут ещё повесил `authorize`, будет и 403).

Имя заголовка в документации должно совпасть с тем, что читает `authenticate`. С одной стороны читать `x-user-id`, с другой в security писать `Authorization` — при стыковке снова и снова будет 401.

## Когда оставлять готовые стратегии

| Сценарий | Что делать |
| --- | --- |
| Стандартные Bearer / JWT / API Key / Session | Готовая стратегия |
| Заголовок шлюза, личность из mTLS, своя подпись | Своя `Strategy` (эта страница) |
| Health check, статические страницы | Отдельный Router без проверки, или middleware `.skip`; см. [Middleware](/ru/core/middleware) |

## Смена ключа JWT по-прежнему на готовой стратегии

Своя стратегия решает, «откуда приходят учётные данные и как они выглядят». Переход JWT на RS256 или ещё какое-то время принимать старые билеты после смены ключа остаётся на [стратегии JWT](/ru/web/auth/auth-jwt-strategy); проверку подписи переписывать не нужно:

```typescript
import { readFileSync } from 'node:fs';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

new AuthJwtStrategy({ // [!code focus:9]
  publicKey: readFileSync('public.pem'),
  privateKey: readFileSync('private.pem'),
  verifyOptions: { algorithms: ['RS256'] },
  legacySecretOrPublicKey: [oldPublicKey],
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

При выдаче тоже передайте `{ algorithm: 'RS256' }`. Полные шаги (включая curl) — на странице JWT. Чтобы свернуть 401 / 403 в JSON, см. [формат ошибок](/ru/web/errors).
