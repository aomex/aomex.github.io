---
outline: deep
---

# Стратегия Bearer

Типичный фронт: `Authorization: Bearer <token>`. Сервер меняет непрозрачный token на объект пользователя; ошибка — **401**. Локальная проверка подписи и меньше обращений к БД — [JWT](/ru/plugins/auth-jwt-strategy); отзыв и смена прав обычно сложнее.

`AuthBearerStrategy`: извлечь token, в `onLoaded` — идентичность; в `onAuthorize` — роли; в бизнесе `ctx.auth.bearer.data`, не сырой token.

## Установка

Bearer в `@aomex/auth`, подпуть импорта:

```bash
pnpm add @aomex/auth
```

```typescript
import { AuthBearerStrategy } from '@aomex/auth/bearer';
```

## onLoaded и mount Router

```typescript
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';
import { Router } from '@aomex/web';

const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token, ctx) => {
        const row = await db.tokens.find(token);
        if (!row) {
          return false;
        }
        return { userId: row.userId, role: row.role };
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});

const router = new Router({ // [!code focus:10]
  mount: [auth.authenticate('bearer')], // [!code highlight]
});

router.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.bearer.data);
  },
});

router.delete('/posts/:id', {
  mount: [auth.authenticate('bearer').authorize(10)],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

Выдача token на логине (без authenticate):

```typescript
router.post('/login', { // [!code focus:13]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const user = await verifyPassword(ctx.body);
    if (!user) {
      return ctx.throw(401, 'invalid credentials');
    }

    const token = auth.strategy('bearer').signature('sha256', user.id); // [!code highlight]
    await saveSession(token, { userId: user.id, role: user.role });
    ctx.send({ token });
  },
});
```

`signature` — **непрозрачная** строка (не JWT). На `/login` не вешайте authenticate.

После успеха:

```typescript
ctx.auth.bearer // { token: string; data: T }
```

`T` — успешный возврат `onLoaded`. Тип аргумента `authorize('bearer', n)` — из `onAuthorize`.

`onAuthorize` — метод с `this.getIdentity()` или каррирование:

```typescript
onAuthorize: (minRole: number) => {
  return (identity) => {
    return identity.role >= minRole;
  };
},
```

## Несколько источников token

`onLoaded` обязателен: Redis/DB, `false` → **401**. По умолчанию только `Authorization` Bearer; embed без заголовка — query/cookie/body (query/body — риск логов и Referer). Без ролей `onAuthorize` можно опустить.

`tokenLoaders`:

- `{ type: 'header', key: 'authorization' }` — только `Bearer <token>` в двух частях
- `{ type: 'body' | 'query' | 'cookie', key: 'access_token' }` — компромисс без заголовка

```typescript
new AuthBearerStrategy({
  tokenLoaders: [ // [!code highlight]
    { type: 'header', key: 'authorization' },
    { type: 'query', key: 'access_token' },
  ],
  onLoaded: async (token) => {
    const session = await cache.getSession(token);
    return session || false;
  },
});
```

Token в cookie (HttpOnly / Secure):

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'cookie', key: 'access_token' }],
  onLoaded: async (token) => {
    const session = await cache.getSession(token);
    return session || false;
  },
});
```

Token в JSON body — сначала `body()`, имя поля совпадает:

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'body', key: 'access_token' }],
  onLoaded: async (token) => {
    const session = await cache.getSession(token);
    return session || false;
  },
});
```

OpenAPI: тот же `WebApp` с `auth.authenticate('bearer')` в `generateOpenapi({ app })`. Обзор: [Auth](/ru/plugins/auth).

`false` из `onLoaded` — неавторизован; JWT как Bearer не проверяйте — [JWT](/ru/plugins/auth-jwt-strategy).

## См. также

- [Auth](/ru/plugins/auth)
- [JWT](/ru/plugins/auth-jwt-strategy)
- [Генерация OpenAPI](/ru/openapi/)