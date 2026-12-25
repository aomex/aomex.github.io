---
outline: deep
---

# API Key strategy

An **API Key** is a key issued to a script, a partner, or an internal service: the request carries this string, and the server recognizes “which app this is,” not “which end user.” It is not for a person clicking login in a browser. End-user login should use [Bearer](/en/web/auth/auth-bearer-strategy), [JWT](/en/web/auth/auth-jwt-strategy), or [Session](/en/web/auth/auth-session-strategy). How to choose is on [Authentication](/en/web/auth/).

Unlike Bearer: by default it reads the **raw key** from the `x-api-key` header; do not write `Authorization: Bearer <key>`. A leaked key is leaked app permission; store a hash, and support rotation. General notes on custom headers are on [MDN HTTP headers](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers).

The project must already `pnpm start`. From here you install, write open-platform routes, and mount auth; locally you can: issue a demo app key → call `/open/usage` with the header and see the app identity → get **401** with no header or an invalid key.

## Install the main package

API Key ships with `@aomex/auth`. In the **project root**:

```bash
pnpm add @aomex/auth
```

```typescript
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
```

## Map the raw key to an app identity

Create `src/auth.ts`. `onLoaded` is required: after you get the raw key, you look it up (the demo uses a Map) and return the app identity. If it is missing, return `false`; the result is **401**. For custom 401 text, return or throw `AuthError`.

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';

type AppIdentity = { appId: number; name: string; scopes: string[] };

/** Demo: raw key → app. Production should store hashes and compare; do not leave plaintext in the store */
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

By default only `x-api-key` is accepted. Header names are case-insensitive. If the client mistakenly writes `Authorization: Bearer ...`, this strategy cannot read it and returns 401.

If you only need “is there a valid key,” you do not write `onAuthorize`. To check a permission scope as well, add `onAuthorize` on the strategy; the form matches Bearer; see later.

## Mount auth on open-platform routes

Create `src/routers/open.router.ts`. Put open-platform APIs under a separate prefix `/open`, and mount `authenticate('apiKey')`. User login APIs keep another strategy and another Router; do not mix them in one group.

When you issue a new client, use `signature('sha256', app.id)` on the strategy to generate an opaque key; return the raw string once at create time, and write it into your store. The demo seeds one key so your first curl works; a real console should issue inside a “create app” API.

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

After a successful check, `ctx.auth.apiKey` is `{ key, data }`: `key` is the raw string from the request, `data` is what `onLoaded` returned. Read app info from `ctx.auth.apiKey.data`.

Confirm `src/web.ts` already mounts `routers('./src/routers')`. If the same project also has user Bearer, keep both names in `strategies`, and mount with `authenticate('bearer')` / `authenticate('apiKey')` as needed.

## Call with the header using curl

```bash
pnpm start
```

Send the demo key:

```bash
curl -s http://localhost:3000/open/usage \
  -H 'x-api-key: demo-open-key'
```

On success it looks like:

```json
{ "appId": 1, "name": "demo" }
```

Failures:

```bash
# no header → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage

# wrong key → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'x-api-key: wrong'

# Bearer by mistake → 401 (API Key strategy does not parse Bearer)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'Authorization: Bearer demo-open-key'
```

Without [error format](/en/web/errors), a 401 body is often `Unauthorized`. If you get 404, check that the route file was scanned and that the prefix is `/open`.

## Issue a new key when creating an app

Admin API (it should be protected with admin login; this only shows issuing):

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

Hand the returned `apiKey` to the partner immediately. List APIs later should not read the raw string again. Production storage should keep a hash; in `onLoaded`, hash the incoming key the same way, then look it up.

If you paste this POST into the authenticated `/open` Router, the caller also needs a valid `x-api-key`. For real admin use, open another Router and mount user-side `authenticate`.

## Take the key from query or a cookie

By default only the header is accepted. When an old client can only put the key in the URL or a cookie, write `keyLoaders` and try left to right. `header` / `query` / `cookie` are supported. **The key cannot be read from the body**, so the key does not land in request-body logs. Query easily lands in access logs and Referer; skip it in production when you can.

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

After the change you can verify query like this (debug only):

```bash
curl -s 'http://localhost:3000/open/usage?api_key=demo-open-key'
```

When you generate OpenAPI, `in` / `name` usually come from the **first** `keyLoader`. In production, put the header first in the array.

## Check scope as a second gate

The demo app only has `read`. To require `write` on a delete API, add `onAuthorize` to the existing `apiKey` strategy in `src/auth.ts` (do not start another `Auth`), and `authorize` on the route:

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

`demo-open-key` has no `write`, so this route returns **403**. Mounting `authorize` without writing `onAuthorize` also 403s.

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE \
  http://localhost:3000/open/resources/1 \
  -H 'x-api-key: demo-open-key'
```

## Rate limit by key

Site-wide IP limits in production belong on Nginx first. To bucket by “which API Key,” use [@aomex/rate-limit](/en/web/security/rate-limit), and make sure rate limit runs **after** auth so `ctx.auth.apiKey` has a value. You can also skip `ctx.auth` and read the header directly.

Install first:

```bash
pnpm add @aomex/rate-limit @aomex/cache
```

After you have a `cache` shared with other plugins, mount rate limit after auth:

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

Over the cap is **429**. `window` is milliseconds or a duration such as `'1 minute'`.

A leaked key is leaked permission: store hashes, support rotation, show the raw string only once at create time. An API Key does not replace end-user login.
