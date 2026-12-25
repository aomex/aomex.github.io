---
outline: deep
---

# Стратегия API Key

Канал «есть ключ — можно вызывать» для скриптов, партнёров и внутренних сервисов. `AuthApiKeyStrategy` читает **сырой** ключ из заголовка (или query/cookie по настройке) и мапит в идентичность приложения — **не** формат Bearer «две части». Вход пользователей — [Bearer](/ru/web/auth/auth-bearer-strategy) или [JWT](/ru/web/auth/auth-jwt-strategy).

Проверка `x-api-key` (или своего заголовка); в бизнесе `ctx.auth.apiKey`. Открытую платформу удобно вынести в отдельный префикс Router.

## Установка

С Bearer общий пакет `@aomex/auth`.

```bash
pnpm add @aomex/auth
```

```typescript
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
```

## Router открытой платформы

```typescript
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
import { Router } from '@aomex/web';

const auth = new Auth({
  strategies: {
    apiKey: new AuthApiKeyStrategy({
      onLoaded: async (key) => {
        const app = await clients.verify(key);
        if (!app) {
          return false;
        }
        return { appId: app.id, scopes: app.scopes };
      },
    }),
  },
});

const openApi = new Router({
  prefix: '/open',
  mount: [auth.authenticate('apiKey')], // [!code highlight]
});

openApi.get('/usage', {
  action: async (ctx) => {
    ctx.send({ appId: ctx.auth.apiKey.data.appId });
  },
});
```

С пользовательским Bearer стратегии независимы — разные Router.

После успеха:

```typescript
ctx.auth.apiKey // { key: string; data: T }
```

Тип доп. аргументов `authorize('apiKey', …)` как у Bearer — из вашего `onAuthorize`. Без `onAuthorize` обычно только «валидный ключ».

## Источники ключа и лимиты

`onLoaded` обязателен: проверка и возврат идентичности. По умолчанию заголовок `x-api-key`; цепочка header / query / cookie — `keyLoaders`. Доп. проверка scope — `onAuthorize`.

loader: **header** (сырое значение, имя в нижнем регистре), **query** (осторожно — в логах), **cookie**. **Из body ключ не читается**, чтобы не попасть в логи тела. В проде — header.

```typescript
new AuthApiKeyStrategy({
  keyLoaders: [ // [!code highlight]
    { type: 'header', key: 'x-api-key' },
    { type: 'query', key: 'api_key' },
  ],
  onLoaded: async (key) => {
    return lookup(key);
  },
});
```

При выдаче клиента платформы — `signature()` на стратегии (алгоритм и business id для изоляции), в БД — хеш:

```typescript
router.post('/open/clients', {
  action: async (ctx) => {
    const app = await createAppRecord(ctx.body);
    const rawKey = auth.strategy('apiKey').signature('sha256', app.id);
    await storeApiKeyHash(app.id, rawKey);
    ctx.send({ appId: app.id, apiKey: rawKey });
  },
});
```

По scope — `onAuthorize`, метод экземпляра или каррирование:

```typescript
new AuthApiKeyStrategy({
  onLoaded: async (key) => {
    return lookup(key);
  },
  onAuthorize(requiredScope: string) {
    const identity = this.getIdentity();
    return identity.scopes.includes(requiredScope);
  },
});

openApi.delete('/resources/:id', {
  mount: [auth.authenticate('apiKey').authorize('write')],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

С [@aomex/rate-limit](/ru/web/security/rate-limit) квота по ключу — после auth или чтение header вручную:

```typescript
rateLimit({
  id: (ctx) => { // [!code highlight]
    return ctx.auth.apiKey?.key ?? ctx.request.ip;
  },
});
```

OpenAPI добавит схему apiKey; `in` / `name` обычно от **первого** keyLoader.

::: warning
Утечка ключа = утечка прав: храните хеш, ротация. API Key не замена login пользователя — клиентским продуктам Bearer/JWT.
:::

Не смешивайте session и API Key в одной группе маршрутов: отдельный prefix + `authenticate('apiKey')`.

## См. также

- [Auth](/ru/web/auth/)
- [Bearer](/ru/web/auth/auth-bearer-strategy)
- [Ограничение запросов](/ru/web/security/rate-limit)