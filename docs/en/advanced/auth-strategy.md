---
outline: deep
---

# Custom auth strategy

[Bearer](/en/web/auth/auth-bearer-strategy), [API Key](/en/web/auth/auth-api-key-strategy), [JWT](/en/web/auth/auth-jwt-strategy), and [Session](/en/web/auth/auth-session-strategy) already cover common ways to take credentials: from the `Authorization` header, a cookie, or `x-api-key`. This page is for **the first time you write a strategy yourself**: a gateway already verified identity and only stuffed a custom header on the request; or device certificates, a homegrown signature, and similar, which the built-in strategies cannot read.

You still want the same conventions:

- Routes mount `auth.authenticate` / `authorize`
- Unrecognized identity is **401**; recognized but not enough permission is **403**
- Business code reads identity from `ctx.auth.strategyName`
- Generated OpenAPI can include security and 401

Cookie sessions should use [Session strategy](/en/web/auth/auth-session-strategy); do not rewrite them on this page. If you only need to hang a `user` on `ctx` and you do not care about 401 / OpenAPI, ordinary [middleware](/en/core/middleware) can run, but you write the logged-out branch and the docs yourself. How to mount `authenticate` / `authorize` is on [Authentication](/en/web/auth/). Switching JWT to an asymmetric key, or rotating an old key, stays on the JWT strategy; you do not need a custom one. See the end of this page.

The project must already `pnpm start`. From here you write the strategy and mount routes; locally you can: no `x-user-id` → **401**; header present but role not enough → **403**; header and role both right → `/admin/dashboard` returns JSON.

## Install the main package

A custom strategy uses `Strategy` and `AuthError` from the main package; you do not install the JWT package. In the **project root**:

```bash
pnpm add @aomex/auth
```

## Decide the identity shape after recognition

First decide what successful credential taking should put in `ctx.auth`. This page’s example: the gateway sets header `x-user-id` to a number, and you want business code to read `{ userId: number }`.

In a custom strategy, **whatever `authenticate` returns is `ctx.auth.strategyName`**. Return `{ userId: 1 }`, and business code writes `ctx.auth.gateway.userId`. That is different from Bearer’s `{ token, data }` and Session’s `{ sessionId, data }` — those two shapes are wrapped by the built-in strategies; you do not wrap another `data` layer.

The second type parameter is the extra argument list `authorize` receives. For example, write role names as `[string]`, then you can `.authorize('admin')`.

## Create the strategy file

Create `src/auth/gateway.strategy.ts`. You extend `Strategy` and implement two methods:

- `authenticate(ctx)`: take credentials from the current request and turn them into identity. Missing or invalid: return `false`, or return / throw `AuthError`.
- `authorize(identity, ...args)`: the first argument is the identity `authenticate` just returned; after that come the values from `authorize('admin')` on the route.

Do not throw a normal `Error` here to mean “not logged in”: that becomes **500**, and the client thinks the server is down. Not logged in uses `false` or `AuthError`.

```typescript
// src/auth/gateway.strategy.ts
import { Strategy, AuthError } from '@aomex/auth';
import type { WebContext } from '@aomex/web';

async function userHasRole(userId: number, role: string) {
  // Demo: user 1 is admin; others are not. Production should look up the store.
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
      return new AuthError('Invalid gateway user');
    }
    return { userId };
  }

  protected async authorize(identity: { userId: number }, role: string) {
    return userHasRole(identity.userId, role);
  }
}
```

How return values map to HTTP:

| `authenticate` returns | Result |
| --- | --- |
| Identity object | Written to `ctx.auth`; request continues |
| `false` | Not logged in → **401** |
| `AuthError` (returned or thrown) | Auth failure with your text → **401** |

| `authorize` returns | Result |
| --- | --- |
| `true` | Allowed |
| `false` or `AuthError` | **403** |

Built-in strategies can use `this.getIdentity()` in `onAuthorize`. Custom strategies should use `authorize`’s first argument; do not assume the base class has `getIdentity`.

`ctx.request.headers['x-user-id']` reads the request header. Missing header is treated as not logged in. This page assumes the gateway in front already guarantees this header cannot be forged from the public internet. If the API is exposed on the public internet, anyone can add this header; it cannot count as login.

## Hand it to Auth; the key is the strategy name

Create `src/auth/index.ts` (if the project already has `src/auth.ts`, merge `gateway` into the same `strategies`, and change the import path in the route below):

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

The key `gateway` decides three things; all three must use the same word:

1. `auth.authenticate('gateway')`
2. `ctx.auth.gateway`
3. The OpenAPI scheme you mount later (the scheme name can differ, but it must match how credentials are taken)

## Mount on admin routes

Create `src/routers/admin.router.ts`. `/admin/dashboard` requires a recognized user and the `admin` role. Public APIs such as health checks should not live on this Router.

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

The Router already mounted `authenticate('gateway')`; chaining it again on the route is so you can also check role. You can also split it: authenticate first, then `auth.authorize('gateway', 'admin')`. Mounting only `authorize` without authenticating first is not covered at runtime.

`ctx.auth.gateway.userId` is already a number. When the role is not enough, the framework returns 403; the action does not need to check `admin` again (finer business permissions are a separate matter).

Confirm `src/web.ts` already mounts `routers('./src/routers')`.

## See 401, 403, and 200 with curl

```bash
pnpm start
```

Hit each of the three outcomes:

```bash
# 1. no header → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard

# 2. header present, but user 2 is not admin → 403
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 2'

# 3. user 1 and admin → 200
curl -s http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 1'
```

On success, step 3’s body is `{ "userId": 1 }`. Header `abc` or `0` takes the `AuthError` path, **401**, and the body looks like `Invalid gateway user`. Without [error format](/en/web/errors), ordinary 401 / 403 bodies are often `Unauthorized` / `Forbidden`.

If step 1 returns 404, check that the route file was scanned and that the prefix is `/admin`.

## Add OpenAPI security

A handwritten strategy by default only adds a **401** response note to operations that mounted auth. If you do not declare a security scheme, Authorize in Swagger does not match your custom header, and a client generated as Bearer will keep getting 401.

Override `openapi()` on the `GatewayStrategy` class in `src/auth/gateway.strategy.ts`. Keep the 401 note the base class already wrote, then add security. Add `import type { OpenApiInjector }` at the top of the file. Follow the editor type hints for fields:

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

Regenerate as in [Generate OpenAPI](/en/openapi/), then open the operation: you should see `gatewayUser` and 401 (if the route also mounted `authorize`, you also see 403).

The header name in the docs must match what `authenticate` reads. Reading `x-user-id` on one side and writing `Authorization` in security on the other produces 401 over and over while you debug.

## When to keep the built-in strategies

| Scenario | What to do |
| --- | --- |
| Standard Bearer / JWT / API Key / Session | Use the built-in strategy |
| Gateway header, identity taken from mTLS, homegrown signature | Custom `Strategy` (this page) |
| Health checks, static pages | Separate Router without auth, or middleware `.skip`; see [Middleware](/en/core/middleware) |

## JWT key changes still use the built-in strategy

A custom strategy solves “where credentials come from, and what they look like.” Switching JWT to RS256, or still accepting old tickets for a while after a key change, stays on [JWT strategy](/en/web/auth/auth-jwt-strategy); you do not rewrite signature verification:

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

Issue with `{ algorithm: 'RS256' }` as well. Full steps (including curl) are on the JWT page. To fold 401 / 403 into JSON, see [error format](/en/web/errors).
