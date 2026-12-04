---
outline: deep
---

# JWT strategy

Self-contained tokens: gateways or services verify locally with less Redis. Revocation usually needs short TTL, refresh tokens, or blocklists—do not put passwords in payload. To revoke arbitrary sessions anytime, [Bearer + stored session](/en/plugins/auth-bearer-strategy) is often simpler.

Install `@aomex/auth-jwt-strategy`, set secret and `onVerified`; Router mounts `authenticate('jwt')`; business reads `ctx.auth.jwt` (`onVerified` return value—not `{ token, data }`).

## Install

```bash
pnpm add @aomex/auth
pnpm add @aomex/auth-jwt-strategy
```

## secret and onVerified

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

Sign on login or refresh:

```typescript
const token = auth
  .strategy('jwt')
  .signature({ sub: user.id, roles: user.roles }, { expiresIn: '7d' });
```

## ctx.auth shape vs Bearer

| Strategy | Rough `ctx.auth[name]` shape |
| -------- | --------------------------- |
| Bearer   | `{ token, data }`           |
| JWT      | `onVerified` return object  |

JWT routes use `ctx.auth.jwt.userId`, not `ctx.auth.jwt.data.userId`. Migrating strategies—update read paths.

`authorize('jwt', level)` args follow `onAuthorize`.

::: warning
Do not put passwords in JWT payload—claims are decodable; identifiers and roles only.
:::

## Tighten verify and revocation

Production often pins algorithm and audience. Blocklist in `onVerified`: `false` → **401**.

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

Default token from `Authorization` Bearer. Cookie or query for SPA/debug—add **`tokenLoaders`** (first match wins):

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

Role gates still use `onAuthorize` with `this.getIdentity()`. Asymmetric keys and rotation: [Advanced: custom auth strategy](/en/advanced/auth-strategy).

Verify failures—check clock sync. Revocation: short `expiresIn` + refresh is common; blocklists are your own.

## Related

- [Auth](/en/plugins/auth)
- [Bearer strategy](/en/plugins/auth-bearer-strategy)
- [Generate OpenAPI](/en/openapi/)