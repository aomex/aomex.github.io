---
outline: deep
---

# Bearer strategy

**Bearer** is a common HTTP way to take credentials: the client writes `Authorization: Bearer <token>` on the request, the server takes the token after that, then maps it to “which user this is.” The spec is [RFC 6750](https://datatracker.ietf.org/doc/html/rfc6750); the header itself is explained on [MDN Authorization](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization).

In aomex this token is **opaque**: it does not carry user data. The server must look it up in cache or a database. Missing, no header, or a bad format all count as not logged in, and the response is **401**. If you want the token to carry claims so the server looks up less often, see [JWT strategy](/en/web/auth/auth-jwt-strategy); revoking a JWT at any time usually still needs a short expiry or a denylist. How to choose among strategies is on [Authentication](/en/web/auth/).

The project must already `pnpm start`. How to write routes is in [API routes](/en/web/router). From here you install, write login, and mount auth; locally you can: log in and get a token → call `/api/me` with the header and see your identity JSON → get **401** with no header or an invalid token.

## Install the main package

Bearer ships with `@aomex/auth`. In the **project root**:

```bash
pnpm add @aomex/auth
```

Import from the subpath:

```typescript
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';
```

## Map the token to a user

Create `src/auth.ts`. This demo uses an in-memory `Map` for “token → user” so you can run locally at once. A process restart empties the Map; in production switch to Redis or a database; see [Cache](/en/core/cache).

`onLoaded` is a required callback: after the strategy reads the token from the request, you turn it into a business identity. If the user is missing, return `false`; the framework responds **401**. To give the client a clear reason, return or throw `AuthError` (still 401, with your text).

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

type SessionUser = { userId: number; email: string; role: number };

/** Demo: token → user. Production should use Redis / a database */
export const sessions = new Map<string, SessionUser>();

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => { // [!code focus:7]
        const user = sessions.get(token);
        if (!user) {
          return false;
        }
        return user;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

`onAuthorize` checks role. The convention here: a larger number means more permission; `authorize('bearer', 10)` means at least 10. If “logged in is enough” and you do not check role, you can omit `onAuthorize`. As an instance method, use `this.getIdentity()` to take the object `onLoaded` returned.

You can also write “take the permission argument first, then return a check function” — pick one; types follow the form you chose:

```typescript
onAuthorize: (minRole: number) => {
  return (identity) => {
    return identity.role >= minRole;
  };
},
```

By default it reads only the `Authorization` header, and it must be `Bearer`, a space, then the token. Missing `Bearer`, or extra spaces, both 401.

## Login issues a token; private APIs verify it

Create `src/routers/account.router.ts`. Do not mount `authenticate` on the login route, or people without a token can never get in.

`signature('sha256', user.id)` generates a random token. The second argument can hold the user id for domain isolation; it is not a JWT. After issue, store the token in your `sessions` (or Redis), or the next `onLoaded` will not find it.

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth, sessions } from '@/auth';

/** Demo account. Production should look up the store and check a password hash; do not hard-code plaintext passwords */
const demoUser = {
  id: 1,
  email: 'ada@example.com',
  password: 'secret',
  role: 1,
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:35]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, 'Wrong email or password');
    }

    const token = auth.strategy('bearer').signature('sha256', demoUser.id);
    sessions.set(token, {
      userId: demoUser.id,
      email: demoUser.email,
      role: demoUser.role,
    });
    ctx.send({ token });
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('bearer')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.bearer.data);
  },
});

privateRouter.delete('/posts/:id', {
  mount: [auth.authorize('bearer', 10)],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

Confirm `src/web.ts` already mounts the route directory with `routers('./src/routers')`. The scaffold scans `*.router.ts`; both Routers take effect.

After a successful check, `ctx.auth.bearer` is `{ token, data }`: `token` is the raw string from the request, `data` is the object `onLoaded` returned. Read user data from `ctx.auth.bearer.data`; do not treat `ctx.auth.bearer` as the user.

`/posts/:id` requires `role >= 10`. The demo account’s `role` is 1, so this route returns **403** — on purpose, so you can see “logged in, but not enough permission.”

`/posts/:id` mounts `authorize` on its own. It depends on the Router already having run `authenticate('bearer')`. Mounting only `authorize` without authenticating first is not covered at runtime.

## Walk login and failures with curl

Start from the project root:

```bash
pnpm start
```

The terminal should show the server listening on port `3000` (if you changed `PORT`, change the URLs below too).

Log in first and keep the returned token:

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

On success you should see something like:

```json
{ "token": "a long hex string" }
```

Wrong email or password is **401**; the body looks like `Wrong email or password`. Without [error format](/en/web/errors), the body is plain text; with it, the body becomes the JSON you configured.

Then call your profile with the token (replace `<token>` with the value from the previous step):

```bash
curl -s http://localhost:3000/api/me \
  -H 'Authorization: Bearer <token>'
```

On success it looks like:

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

Try each of these failures once, so you can match symptoms later:

```bash
# no header → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# token only, no Bearer → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H 'Authorization: <token>'

# logged in but role is not enough → 403
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE http://localhost:3000/api/posts/1 \
  -H 'Authorization: Bearer <token>'
```

Without `formatError`, a 401 body is often `Unauthorized` and a 403 body is often `Forbidden`. If step 1 returns 404, check that the route file was scanned and that the prefix is `/api`.

## The token can also come from query or a cookie

By default only `Authorization: Bearer <token>` is accepted; that is the production first choice. Embedded pages, file downloads, and SSE sometimes cannot set that header; then add query / cookie / body in array order. The strategy tries left to right and stops at the first hit.

Query and body easily land in access logs, Referer, or proxy records; skip them when you can. A cookie scheme must set HttpOnly / Secure yourself, and writes still need [CSRF](/en/web/security/csrf).

In `src/auth.ts`, add `tokenLoaders` on the strategy:

```typescript
new AuthBearerStrategy({
  tokenLoaders: [ // [!code focus:4]
    { type: 'header', key: 'authorization' },
    { type: 'query', key: 'access_token' },
  ],
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

When you cannot send `Authorization`, but the browser can write a cookie:

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'cookie', key: 'access_token' }], // [!code highlight]
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

A few old clients put the token in some field of the JSON body. The app parses JSON by default, so `type: 'body'` can read it; the field name must match `key`:

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'body', key: 'access_token' }],
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

`type: 'header'` only accepts the two-part `Bearer <token>` form; do not put a raw token on `authorization`. For a raw key, use [API Key strategy](/en/web/auth/auth-api-key-strategy).

## On logout, delete this ticket

Revoking Bearer means “the server can no longer look up this token.” In the demo you can add a logout route: take the current token from `ctx.auth.bearer.token`, then delete it from the Map (or Redis). After that, the same token on `/me` returns 401.

```typescript
privateRouter.post('/logout', {
  action: async (ctx) => {
    sessions.delete(ctx.auth.bearer.token); // [!code highlight]
    ctx.send(204, null);
  },
});
```

`onLoaded` returning `false` means not logged in. Do not use a normal business exception instead, or it easily becomes 500 and the client thinks the server is down. For self-contained JWT, use [JWT strategy](/en/web/auth/auth-jwt-strategy); do not treat a JWT string as an opaque Bearer and look it up in a `Map`.

When you generate OpenAPI, pass the same `WebApp` that mounted `auth.authenticate('bearer')` to `generateOpenapi({ app })` so the Bearer security scheme appears in the docs. See [Generate OpenAPI](/en/openapi/).

A browser admin more often keeps the session in an HttpOnly cookie; see [Session strategy](/en/web/auth/auth-session-strategy).
