---
outline: deep
---

# Стратегия API Key

**API Key** — ключ, который выдают скрипту, партнёру или внутреннему сервису: запрос несёт эту строку, и сервер узнаёт «какое это приложение», а не «какой конечный пользователь». Это не для человека, который жмёт вход в браузере. Вход конечного пользователя — [Bearer](/ru/web/auth/auth-bearer-strategy), [JWT](/ru/web/auth/auth-jwt-strategy) или [Session](/ru/web/auth/auth-session-strategy). Выбор — на странице [Аутентификация](/ru/web/auth/).

В отличие от Bearer: по умолчанию читается **голый ключ** из заголовка `x-api-key`; не пишите `Authorization: Bearer <key>`. Утечка ключа — это утечка прав приложения; храните хэш и поддерживайте ротацию. Общие заметки про свои заголовки — на [MDN HTTP headers](https://developer.mozilla.org/ru/docs/Web/HTTP/Headers).

Проект уже должен уметь `pnpm start`. Дальше вы ставите пакет, пишете маршруты открытой платформы и вешаете проверку; локально можно: выдать demo-приложению key → с заголовком вызвать `/open/usage` и увидеть личность приложения → без заголовка или с неверным key увидеть **401**.

## Поставьте основной пакет

API Key входит в `@aomex/auth`. В **корне проекта**:

```bash
pnpm add @aomex/auth
```

```typescript
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
```

## Превратите голый ключ в личность приложения

Создайте `src/auth.ts`. `onLoaded` обязателен: получив голый key, вы ищете его (в demo — Map) и возвращаете личность приложения. Если нет — верните `false`; результат **401**. Для своего текста 401 верните или бросьте `AuthError`.

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';

type AppIdentity = { appId: number; name: string; scopes: string[] };

/** Demo: голый key → приложение. В проде храните хэши и сравнивайте; открытый текст в хранилище не оставляйте */
export const apiKeys = new Map<string, AppIdentity>();

export const auth = new Auth({
  strategies: {
    apiKey: new AuthApiKeyStrategy({
      onLoaded: async (key) => { // [!code focus:6]
        const app = apiKeys.get(key);
        if (!app) {
          return false;
        }
        return app;
      },
    }),
  },
});
```

По умолчанию принимается только `x-api-key`. Имена заголовков без учёта регистра. Если клиент по ошибке написал `Authorization: Bearer ...`, эта стратегия прочитать не сможет и вернёт 401.

Если нужно только «есть ли валидный key», `onAuthorize` писать не обязательно. Чтобы ещё проверить scope права, добавьте на стратегию `onAuthorize`; форма как у Bearer; см. ниже.

## Повесьте проверку на маршруты открытой платформы

Создайте `src/routers/open.router.ts`. API открытой платформы кладите под отдельный префикс `/open` и вешайте `authenticate('apiKey')`. API входа пользователя остаются на другой стратегии и другом Router; не смешивайте их в одной группе.

Когда выдаёте нового клиента, через `signature('sha256', app.id)` на стратегии сгенерируйте непрозрачный key; сырую строку верните один раз при создании и запишите в своё хранилище. Demo заранее кладёт один key, чтобы первый curl сработал; настоящая консоль должна выдавать внутри API «создать приложение».

```typescript
// src/routers/open.router.ts
import { Router } from '@aomex/web';
import { apiKeys, auth } from '@/auth';

apiKeys.set('demo-open-key', {
  appId: 1,
  name: 'demo',
  scopes: ['read'],
});

export const router = new Router({ // [!code focus:13]
  prefix: '/open',
  mount: [auth.authenticate('apiKey')],
});

router.get('/usage', {
  action: async (ctx) => {
    ctx.send({
      appId: ctx.auth.apiKey.data.appId,
      name: ctx.auth.apiKey.data.name,
    });
  },
});
```

После успешной проверки `ctx.auth.apiKey` — это `{ key, data }`: `key` — сырая строка из запроса, `data` — то, что вернул `onLoaded`. Сведения о приложении читайте из `ctx.auth.apiKey.data`.

Убедитесь, что `src/web.ts` уже монтирует `routers('./src/routers')`. Если в том же проекте есть и пользовательский Bearer, держите оба имени в `strategies` и вешайте `authenticate('bearer')` / `authenticate('apiKey')` по назначению.

## Вызов с заголовком через curl

```bash
pnpm start
```

Пришлите demo key:

```bash
curl -s http://localhost:3000/open/usage \
  -H 'x-api-key: demo-open-key'
```

При успехе похоже на:

```json
{ "appId": 1, "name": "demo" }
```

Неудачи:

```bash
# нет заголовка → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage

# неверный key → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'x-api-key: wrong'

# Bearer по ошибке → 401 (стратегия API Key Bearer не разбирает)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'Authorization: Bearer demo-open-key'
```

Без [формата ошибок](/ru/web/errors) тело 401 часто `Unauthorized`. Если получили 404, проверьте, что файл маршрутов просканирован и префикс `/open`.

## Выдайте новый key при создании приложения

Админский API (его самого надо защитить входом администратора; здесь только показ выдачи):

```typescript
router.post('/open/clients', {
  action: async (ctx) => {
    const appId = 2;
    const rawKey = auth.strategy('apiKey').signature('sha256', appId); // [!code highlight]
    apiKeys.set(rawKey, { appId, name: 'partner', scopes: ['read'] });
    ctx.send({ appId, apiKey: rawKey });
  },
});
```

Вернувшийся `apiKey` сразу отдайте партнёру. Дальше списочные API не должны снова читать сырую строку. Прод-хранилище должно держать хэш; в `onLoaded` хешируйте входящий key тем же способом, потом ищите.

Если вставить этот POST в уже защищённый Router `/open`, вызывающей стороне тоже нужен валидный `x-api-key`. Для настоящего админа откройте другой Router и повесьте пользовательский `authenticate`.

## Взять Key из query или Cookie

По умолчанию принимается только заголовок. Когда старый клиент может положить key только в URL или Cookie, напишите `keyLoaders` и пробуйте слева направо. Поддерживаются `header` / `query` / `cookie`. **Из body Key читать нельзя**, чтобы ключ не попал в логи тела запроса. Query легко попадает в access log и Referer; в проде по возможности не используйте.

```typescript
new AuthApiKeyStrategy({
  keyLoaders: [ // [!code focus:4]
    { type: 'header', key: 'x-api-key' },
    { type: 'query', key: 'api_key' },
  ],
  onLoaded: async (key) => {
    const app = apiKeys.get(key);
    return app ?? false;
  },
});
```

После правки query можно проверить так (только отладка):

```bash
curl -s 'http://localhost:3000/open/usage?api_key=demo-open-key'
```

Когда генерируете OpenAPI, `in` / `name` обычно берутся из **первого** `keyLoader`. Поэтому в проде заголовок ставьте первым в массиве.

## Ещё один заслон по scope

У demo-приложения только `read`. Чтобы на API удаления требовать `write`, добавьте `onAuthorize` в уже существующую стратегию `apiKey` в `src/auth.ts` (не заводите ещё один `Auth`) и на маршруте `authorize`:

```typescript
new AuthApiKeyStrategy({
  onLoaded: async (key) => {
    const app = apiKeys.get(key);
    return app ?? false;
  },
  onAuthorize(requiredScope: string) { // [!code highlight]
    const identity = this.getIdentity();
    return identity.scopes.includes(requiredScope);
  },
});
```

```typescript
router.delete('/resources/:id', {
  mount: [auth.authenticate('apiKey').authorize('write')], // [!code highlight]
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

У `demo-open-key` нет `write`, поэтому этот маршрут вернёт **403**. Повесить `authorize` без написанного `onAuthorize` тоже даёт 403.

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE \
  http://localhost:3000/open/resources/1 \
  -H 'x-api-key: demo-open-key'
```

## Лимит частоты по Key

Общесайтовый лимит по IP в проде сначала ставьте на Nginx. Чтобы делить корзины по «какой API Key», берите [@aomex/rate-limit](/ru/web/security/rate-limit) и следите, чтобы лимит шёл **после** проверки, иначе у `ctx.auth.apiKey` нет значения. Можно и не опираться на `ctx.auth`, а читать заголовок напрямую.

Сначала установите:

```bash
pnpm add @aomex/rate-limit @aomex/cache
```

Когда есть `cache`, общий с другими плагинами, повесьте лимит после проверки:

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { Router } from '@aomex/web';
import { cache } from '@/services/cache.service';
import { auth } from '@/auth';

export const router = new Router({
  prefix: '/open',
  mount: [ // [!code focus:10]
    auth.authenticate('apiKey'),
    rateLimit({
      store: cache,
      limit: 60,
      window: 60_000,
      id: (ctx) => {
        return ctx.auth.apiKey.key;
      },
    }),
  ],
});
```

Сверх лимита — **429**. `window` — миллисекунды или длительность вроде `'1 minute'`.

Утечка ключа — утечка прав: храните хэши, поддерживайте ротацию, сырую строку показывайте один раз при создании. API Key не заменяет вход конечного пользователя.
