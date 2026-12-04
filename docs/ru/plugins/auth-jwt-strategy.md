---
outline: deep
---

# Стратегия JWT

Самодостаточный токен: шлюз или сервис проверяет подпись локально, меньше Redis. Отзыв — короткий TTL, refresh или blacklist; не кладите пароль в payload. Мгновенный отзыв любой сессии на сервере — чаще [Bearer + хранилище](/ru/plugins/auth-bearer-strategy).

Установите `@aomex/auth-jwt-strategy`, secret и `onVerified`; на Router `authenticate('jwt')`; в бизнесе `ctx.auth.jwt` — результат `onVerified`, не `{ token, data }`.

## Установка

```bash
pnpm add @aomex/auth
pnpm add @aomex/auth-jwt-strategy
```

## secret и onVerified

```typescript
import { Auth } from '@aomex/auth';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';
import { Router } from '@aomex/web';

const auth = new Auth({
  strategies: {
    jwt: new AuthJwtStrategy({
      secret: process.env.JWT_SECRET!,
      onVerified: (payload) => {
        // [!code highlight]
        return {
          userId: String(payload.sub),
          roles: (payload.roles as string[]) ?? [],
        };
      },
      onAuthorize(level: number) {
        const identity = this.getIdentity();
        return identity.roles.includes('admin') || level <= 1;
      },
    }),
  },
});

export const router = new Router({
  mount: [auth.authenticate('jwt')],
});

router.get('/me', {
  mount: [auth.authorize('jwt', 1)],
  action: async (ctx) => {
    ctx.send({ userId: ctx.auth.jwt.userId });
  },
});
```

Выдача при логине или refresh:

```typescript
const token = auth
  .strategy('jwt')
  .signature({ sub: user.id, roles: user.roles }, { expiresIn: '7d' });
```

## Форма ctx.auth и отличие от Bearer

| Стратегия | `ctx.auth[name]` |
| --------- | ---------------- |
| Bearer    | `{ token, data }` |
| JWT       | объект из `onVerified` |

В JWT-маршрутах — `ctx.auth.jwt.userId`, не `ctx.auth.jwt.data.userId`. При смене стратегии меняйте путь к полям.

Тип `authorize('jwt', level)` — из `onAuthorize`.

::: warning
Пароли и секреты в JWT payload не пишите — payload декодируется; только id и роли.
:::

## Жёсткая проверка и отзыв

В проде зафиксируйте algorithm и audience. Blacklist в `onVerified` — `false` → **401**.

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' }, // [!code highlight]
  onVerified: (payload) => {
    if (isRevoked(payload.jti)) {
      return false;
    }
    return {
      userId: String(payload.sub),
      roles: (payload.roles as string[]) ?? [],
    };
  },
});
```

По умолчанию token из `Authorization` Bearer. JWT в cookie или query — **`tokenLoaders`** (порядок попыток):

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' },
  tokenLoaders: [
    // [!code focus:3]
    { type: 'cookie', key: 'access_token' },
    { type: 'query', key: 'access_token' },
  ],
  onVerified: (payload) => {
    return { userId: String(payload.sub) };
  },
});
```

Роли — `onAuthorize` и `this.getIdentity()`. Асимметрия и ротация ключей — [Продвинутая: своя стратегия](/ru/advanced/auth-strategy).

При ошибках проверки — синхронизация часов. Отзыв: короткий `expiresIn` + refresh; blacklist — своя поддержка.

## См. также

- [Auth](/ru/plugins/auth)
- [Bearer](/ru/plugins/auth-bearer-strategy)
- [Генерация OpenAPI](/ru/openapi/)