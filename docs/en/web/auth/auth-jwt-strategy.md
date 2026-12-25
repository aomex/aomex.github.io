---
outline: deep
---

# JWT strategy

A **JWT** (JSON Web Token) is text split into three parts by dots. The middle part is the claims (payload), for example user id and roles; the last part is the signature. After the server verifies the signature with the key, it can trust that those claims were not changed. The spec is [RFC 7519](https://datatracker.ietf.org/doc/html/rfc7519); an intro is [jwt.io Introduction](https://jwt.io/introduction). The request still often uses `Authorization: Bearer <token>`; the header format is on [MDN Authorization](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization).

Unlike [Bearer strategy](/en/web/auth/auth-bearer-strategy): a JWT is **self-contained**. After the signature checks out, the server does not need to look up a session in Redis every time. The cost: a ticket already issued stays valid until it expires, by default. To revoke one ticket immediately, you need a short expiry, refresh tokens, or your own denylist. Anyone can decode the payload and read it; do not put passwords in it. If you would rather delete any session on the server at any time, Bearer plus a stored session is usually simpler. How to choose is on [Authentication](/en/web/auth/).

The project must already `pnpm start`. From here you install, write login, and mount auth; locally you can: log in and get a JWT → call `/api/me` with the header and see identity JSON → get **401** with no header, a bad signature, or an expired token.

## Install the JWT package and set a secret

The JWT strategy lives in a separate package; the main package `@aomex/auth` is also required. In the **project root**:

```bash
pnpm add @aomex/auth @aomex/auth-jwt-strategy
```

A symmetric key (the same `secret` both issues and verifies) fits a monolith. In `.env` at the project root, write a long enough random string, for example:

```bash
JWT_SECRET=replace-with-a-random-string-at-least-32-chars
```

The scaffold start script reads `.env`. Do not commit production secrets.

## After verify, identity lands on ctx.auth.jwt

Create `src/auth.ts`. `onVerified` runs after a successful signature check: you can look up the store here and confirm the user still exists and is not banned; if not, return `false` (**401**). The object you return is placed on `ctx.auth.jwt` as-is — JWT has **no** `{ token, data }` layer, unlike Bearer.

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

export const auth = new Auth({
  strategies: {
    jwt: new AuthJwtStrategy({
      secret: process.env.JWT_SECRET ?? 'dev-only-change-me',
      onVerified: (payload: { sub: string; roles?: string[] }) => { // [!code focus:6]
        return {
          userId: String(payload.sub),
          roles: payload.roles ?? [],
        };
      },
      onAuthorize(level: number) {
        const identity = this.getIdentity();
        return identity.roles.includes('admin') || level <= 1;
      },
    }),
  },
});
```

`process.env.JWT_SECRET ?? 'dev-only-change-me'` is only so you can run locally first. Production must use a real environment variable, or anyone can forge tokens.

`onAuthorize` is written the same way as Bearer: as an instance method use `this.getIdentity()`, or take the argument first and return a check function. The convention here: `authorize('jwt', 1)` means a normal logged-in user is enough; for admin, pass a larger `level`, and the identity must include the `admin` role. If “JWT verified is enough,” you can omit `onAuthorize`.

Write the payload type on `onVerified`’s parameter (the `{ sub: string; roles?: string[] }` above). Then TypeScript can match issue and read.

## Login issues; private APIs verify the ticket

Create `src/routers/account.router.ts`. Do not mount `authenticate` on the login route. Issue with `auth.strategy('jwt').signature(payload, { expiresIn: '7d' })`: the second argument is jsonwebtoken sign options; `expiresIn` can be seconds or a string such as `'7d'` or `'2h'`. A ticket with no expiry stays valid forever; do not do that in production.

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth } from '@/auth';

const demoUser = {
  id: '1',
  email: 'ada@example.com',
  password: 'secret',
  roles: ['user'],
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:27]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, 'Wrong email or password');
    }

    const token = auth.strategy('jwt').signature(
      { sub: demoUser.id, roles: demoUser.roles },
      { expiresIn: '7d' },
    );
    ctx.send({ token });
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('jwt')],
});

privateRouter.get('/me', {
  mount: [auth.authorize('jwt', 1)],
  action: async (ctx) => {
    ctx.send({ userId: ctx.auth.jwt.userId, roles: ctx.auth.jwt.roles });
  },
});
```

Confirm `src/web.ts` already has `routers('./src/routers')`.

After success, read identity from `ctx.auth.jwt.userId`; do not write `ctx.auth.jwt.data.userId`. Coming from Bearer, this path is the easy one to get wrong.

| Strategy | What `ctx.auth[name]` is |
| --- | --- |
| Bearer | `{ token, data }`; the user is in `data` |
| JWT | The return value of `onVerified` itself |

JWT payload is only Base64, not encryption. The browser or logs can decode it. Put only identifiers and roles; do not put passwords or national id numbers.

## Success and 401 with curl

```bash
pnpm start
```

Log in:

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

On success you get `{ "token": "a three-part JWT" }`. Copy the middle part into [jwt.io](https://jwt.io); you can see `sub`, `roles`, `exp`, and also that the payload is not encrypted.

Call with the ticket:

```bash
curl -s http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>"
```

On success it looks like `{ "userId": "1", "roles": ["user"] }`.

Then try failures:

```bash
# no header → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# change the last character of the token → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>x"
```

Without [error format](/en/web/errors), a 401 body is often `Unauthorized`. If `onVerified` returned `false` (for example the user is gone), that is also 401. Wrong email or password on login is also 401; the body looks like `Wrong email or password`.

## Pin the algorithm and audience

Production should pin the algorithm, and check `audience` / `issuer` when needed, so you do not accept an unexpected algorithm or a ticket issued for someone else. `verifyOptions` must match issue time: if `signature` wrote `audience: 'api'`, write the same value here, or every request 401s.

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' }, // [!code highlight]
  onVerified: (payload: { sub: string; jti?: string; roles?: string[] }) => {
    if (payload.jti && isRevoked(payload.jti)) {
      return false;
    }
    return {
      userId: String(payload.sub),
      roles: payload.roles ?? [],
    };
  },
});
```

The matching issue must send the same `audience`; when you need a denylist, give each ticket a `jwtid`:

```typescript
auth.strategy('jwt').signature(
  { sub: demoUser.id, roles: demoUser.roles },
  { expiresIn: '7d', audience: 'api', jwtid: crypto.randomUUID() },
);
```

You implement `isRevoked` yourself (an in-memory Set or Redis). Denylist keys should use `jti`; on logout or password change, record that id and set an expiry so the set does not grow forever.

If verify suddenly 401s for everything, check whether the server clock has drifted badly: expiry uses the local clock.

## Take the ticket from a cookie or query

By default it still reads `Authorization` Bearer. If the SPA puts the JWT in a cookie, or you put it in query while debugging, add `tokenLoaders` (try left to right; first hit wins). Rules match Bearer: header must be two parts; query easily lands in logs.

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' },
  tokenLoaders: [ // [!code focus:4]
    { type: 'header', key: 'authorization' },
    { type: 'cookie', key: 'access_token' },
  ],
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

Cookie writes still need [CSRF](/en/web/security/csrf). If the browser login state should keep only an opaque session id in the cookie, use [Session strategy](/en/web/auth/auth-session-strategy).

## Asymmetric keys, and rotating an old key

When several services verify tickets and the issuer keeps the private key, switch to `publicKey` + `privateKey`; do not also write `secret`. Issue and verify must name the same algorithm, for example `RS256`.

```typescript
import { readFileSync } from 'node:fs';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

const jwt = new AuthJwtStrategy({ // [!code focus:8]
  publicKey: readFileSync('public.pem'),
  privateKey: readFileSync('private.pem'),
  verifyOptions: { algorithms: ['RS256'] },
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});

const token = jwt.signature(
  { sub: '1' },
  { expiresIn: '7d', algorithm: 'RS256' },
);
```

After you replace `secret` or the public key, old tickets 401 by default. To give unexpired old tickets a transition, put the old key in `legacySecretOrPublicKey` (an array, tried in order):

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  legacySecretOrPublicKey: [process.env.JWT_SECRET_OLD!], // [!code highlight]
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

After the transition, remove the old key config and old tickets stop working. Prefer finishing algorithm and rotation on this page. Only when how you take credentials is unusual and the built-in JWT strategy does not fit, see [Custom auth strategy](/en/advanced/auth-strategy).

When you generate OpenAPI, pass the same `WebApp` and the JWT Bearer scheme appears in the docs. See [Generate OpenAPI](/en/openapi/).
