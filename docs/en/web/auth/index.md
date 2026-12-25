---
outline: deep
---

# Authentication

When an API receives a request, it often needs two answers first: **authentication** confirms “who sent this request,” and **authorization** confirms “may this person do this.” Not logged in, or invalid credentials, usually returns **401** (go log in). The person is recognized, but role or permission is not enough: usually **403** (switch account or ask an admin).

`@aomex/auth` gathers several common ways to take credentials into one `Auth` instance. Routes mount `authenticate` (check identity) and `authorize` (check permission); business code reads the recognized identity from `ctx.auth`. This page helps you pick a set by client type. After you pick, open the matching page and go from install through a curl or browser check. If the project cannot `pnpm start` yet, see [Quick install](/en/starting/installation). How to write routes and mount them on the app is in [API routes](/en/web/router).

## Pick a strategy by client

Different clients put credentials in different places. Match your client first, then open the page:

| What your client looks like | Which set | Where credentials usually sit | What the server also does |
| --- | --- | --- | --- |
| Mobile app, SPA with a separate API, or the server issues a random token | [Bearer](/en/web/auth/auth-bearer-strategy) | Header `Authorization: Bearer <token>` | Server stores token → user; can revoke at any time |
| Browser admin, same-site or trusted frontend, cookies sent automatically | [Session](/en/web/auth/auth-session-strategy) | `sessionId` in an HttpOnly cookie | User data lives in cache; logout deletes it |
| Open platform, partner scripts, machine to machine | [API Key](/en/web/auth/auth-api-key-strategy) | Header `x-api-key` (raw key) | One key maps to one app identity |
| Gateway or service verifies a signature, fewer DB lookups | [JWT](/en/web/auth/auth-jwt-strategy) | Also often `Authorization: Bearer <jwt>` | The token carries claims; revoke needs extra work |
| User clicks “Sign in with Google / GitHub” | [OAuth2 client](/en/web/auth/oauth2-client) | Redirect to the provider, then after callback you issue one of the sets above | This package is **not** an Auth strategy |

The same project can register several sets, for example Bearer for user APIs and API Key for the open platform. Then the strategy name in `Auth` must match `authenticate('bearer')`, and you split different Router prefixes so one group of APIs does not mix two kinds of credentials.

Third-party login only recognizes the person from the provider. After a successful callback, you still issue Bearer / JWT yourself, or call Session’s `login`. Business APIs then keep using `authenticate`. SMS or email codes for register and password reset are not login strategies; see [OTP challenge](/en/web/security/otp-challenge).

## Packages for each strategy

Run the command for the strategy you picked, in the **project root**. The dedicated pages repeat the full command.

```bash
pnpm add @aomex/auth
# JWT separately:
# pnpm add @aomex/auth-jwt-strategy
# Session also needs cache (cross-origin cookies also need CORS / CSRF):
# pnpm add @aomex/cache
# pnpm add @aomex/cors @aomex/csrf
# Third-party authorization-code login:
# pnpm add @aomex/oauth2-client @aomex/cache
```

`@aomex/auth` already includes Bearer, Session, and API Key; import from subpaths: `@aomex/auth/bearer`, `@aomex/auth/session`, `@aomex/auth/api-key`. JWT is a separate package, `@aomex/auth-jwt-strategy`.

## Register strategies, then mount on routes

`Auth` is where strategies are registered: you put each strategy in `strategies`, and the key is the name you use later. `authenticate('bearer')` returns middleware — **mount is how you attach middleware or routes to the app**. After identity is checked, `ctx.auth.bearer` has data.

Do not mount `authenticate` on the login route itself: the user has no credentials yet, so it would always 401. After login succeeds, in the action take the strategy instance with `auth.strategy('name')`, then issue a token, or call Session’s `login`.

When a whole group of APIs must log in first, mount `authenticate` on the Router:

```typescript
const router = new Router({
  prefix: '/api',
  mount: [auth.authenticate('bearer')],
});
```

When one route also needs a higher role, mount `authorize` too. The type of the second argument comes from `onAuthorize` on that strategy (a number or a permission code both work). Mounting `authorize` without writing `onAuthorize` yields **403**.

When the same route must log in first, then check permission, you can chain and mount middleware once:

```typescript
router.post('/admin/reboot', {
  mount: [auth.authenticate('bearer').authorize(99)], // [!code highlight]
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

Mounting only `authorize` and forgetting `authenticate` first: runtime will not cover you the way types suggest — identity is not on `ctx.auth`, and the permission check does not match. Prefer the chain above, or `authenticate` then `authorize`.

The two snippets above only show mounting. Full paste-ready login, auth, and curl checks live on each dedicated page.

## Keep public APIs separate

| Where you mount | Fits |
| --- | --- |
| `Router.mount` | Every API in this group must log in |
| A single route’s `mount` | A few public or stricter authorization cases; when public APIs live in the same file |
| `WebApp.mount` | Almost the whole site must log in; health checks need a separate Router without auth |

Do not force public APIs into an authenticated Router. A separate Router without `authenticate` is easier to maintain than skip everywhere. Repeated `authorize(...)` can be pulled into a constant. When a health check should skip auth, you can also `.skip` the middleware; see [Middleware](/en/core/middleware).

Use **401** when not logged in, **403** when logged in but permission is not enough; do not collapse them into one meaning. When you generate [OpenAPI](/en/openapi/), pass the same `WebApp` that runs in production to `generateOpenapi({ app })` so security in the docs matches the real mounts. Operations that mount `authenticate` automatically get **401**; mounting `authorize` also adds **403**. If an outer [error format](/en/web/errors) is present, error shape follows the global envelope; otherwise the standard status text is used. If the route already wrote a `response()` for the same status, it is not overwritten.

When the protocol is unusual and the built-in strategies do not fit, see [Custom auth strategy](/en/advanced/auth-strategy). For cookie sessions, use Session; do not rewrite a set yourself.
