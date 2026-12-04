---
outline: deep
---

# Bearer strategy

The common frontend pattern: `Authorization: Bearer <token>`. Server exchanges opaque token for user object; failure → **401**. Local verify without DB: [JWT strategy](/en/plugins/auth-jwt-strategy)—revocation and permission changes need extra work.

Configure `AuthBearerStrategy`: extract token, map in `onLoaded`; roles in `onAuthorize`; business reads `ctx.auth.bearer.data`, not the raw token string.

## Install

Bearer ships with `@aomex/auth` main package—subpath import.

```bash
pnpm add @aomex/auth
```

```typescript
import { AuthBearerStrategy } from '@aomex/auth/bearer';
```

## onLoaded and Router mount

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

Issue token on login (no `authenticate` on that route):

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

`signature` is an **opaque** random string (optional domain salt)—**not** JWT. Do not mount `authenticate` on login.

After auth:

```typescript
ctx.auth.bearer // { token: string; data: T }
```

`T` is the successful `onLoaded` return shape. `authorize('bearer', n)` follows your `onAuthorize`.

`onAuthorize` as instance method (`this.getIdentity()`) or curried—pick one; types follow the strategy.

```typescript
onAuthorize: (minRole: number) => {
  return (identity) => {
    return identity.role >= minRole;
  };
},
```

## Multiple token sources

`onLoaded` required: load from Redis/DB; `false` → **401**. Default reads `Authorization` Bearer (preferred); embed pages may add query / cookie / body—query and body leak to logs and Referer—avoid when possible. Omit `onAuthorize` when you only need login.

`tokenLoaders` shapes:

- `{ type: 'header', key: 'authorization' }` — `Bearer <token>` two-part only
- `{ type: 'body' | 'query' | 'cookie', key: 'access_token' }` — when headers are impossible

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

Cookie when browsers cannot send `Authorization` (mind HttpOnly / Secure):

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'cookie', key: 'access_token' }],
  onLoaded: async (token) => {
    const session = await cache.getSession(token);
    return session || false;
  },
});
```

JSON body token (legacy clients)—route needs `body()` first, key matches field name:

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'body', key: 'access_token' }],
  onLoaded: async (token) => {
    const session = await cache.getSession(token);
    return session || false;
  },
});
```

For OpenAPI, pass the same `WebApp` with `auth.authenticate('bearer')` to `generateOpenapi({ app })`. Entry: [Auth](/en/plugins/auth).

`onLoaded` `false` means unauthenticated—do not substitute business errors unless you want custom codes. Self-contained JWT: [JWT strategy](/en/plugins/auth-jwt-strategy)—do not verify JWT as opaque Bearer.

## Related

- [Auth](/en/plugins/auth)
- [JWT strategy](/en/plugins/auth-jwt-strategy)
- [Generate OpenAPI](/en/openapi/)