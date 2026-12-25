---
outline: deep
---

# API Key strategy

Scripts, partners, or internal services get a “bring the key, call the API” path. `AuthApiKeyStrategy` reads a **raw** key from headers (or configured query/cookie)—**not** two-part Bearer. End-user browser login: [Bearer](/en/web/auth/auth-bearer-strategy) or [JWT](/en/web/auth/auth-jwt-strategy).

Validate `x-api-key` (or custom header); after success use `ctx.auth.apiKey`. Open platforms often use a separate Router prefix from user login.

## Install

Shares `@aomex/auth` with Bearer.

```bash
pnpm add @aomex/auth
```

```typescript
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
```

## Open platform Router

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

Alongside user Bearer, use separate strategy names on separate Routers.

After success:

```typescript
ctx.auth.apiKey // { key: string; data: T }
```

Extra args to `authorize('apiKey', …)` follow your `onAuthorize` like Bearer. Without `onAuthorize`, you usually only check a valid key.

## Multiple key sources and rate-limit dimensions

`onLoaded` is required: verify key and return app identity. Default header only: `x-api-key`; use `keyLoaders` for header / query / cookie order. Add `onAuthorize` for scopes or plans.

Loaders: `header` (raw header value, lowercase key name), `query` (careful—logs), `cookie`. **No body loader**—keys must not land in body logs. Prefer header in production.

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

When issuing a new client, `signature()` on the strategy instance generates an opaque key (hash algorithm + business id for isolation), then store hashed:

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

Scope checks via `onAuthorize`—instance method or curried like Bearer:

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

With [@aomex/rate-limit](/en/web/security/rate-limit), quota dimension by key—authenticate first or read header yourself:

```typescript
rateLimit({
  id: (ctx) => { // [!code highlight]
    return ctx.auth.apiKey?.key ?? ctx.request.ip;
  },
});
```

OpenAPI injects apiKey scheme; `in` / `name` usually from the **first** keyLoader.

::: warning
Leaked key = leaked access: store hashes, support rotation, not long-lived plaintext. API Key is not a consumer login replacement—products use Bearer/JWT.
:::

Do not mix user session and API Key on the same route group—open prefix + `authenticate('apiKey')` is clearer.

## Related

- [Auth](/en/web/auth/)
- [Bearer strategy](/en/web/auth/auth-bearer-strategy)
- [Rate limit](/en/web/security/rate-limit)