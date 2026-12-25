---
outline: deep
---

# CSRF protection

When the browser visits your site, it automatically sends that site’s cookies. If the user is already logged in, the login cookie is sent too. If an attacker’s page then makes the browser POST to your API, the server may think “this is the user acting” — that is cross-site request forgery (CSRF).

`@aomex/csrf` blocks this with a double-submit cookie: the server issues a cookie that frontend JavaScript **can read** (default name `csrfToken`); the frontend puts the same value in a request header on writes (default name `x-csrf-token`). Both sides must match before the request continues. The attacker’s page cannot read your site’s cookies, so it cannot build the matching header.

It almost always pairs with [Session](/en/web/auth/auth-session-strategy). If you only use headers such as `Authorization: Bearer <token>` and do not rely on cookie login state, you usually do not mount CSRF. If the HTTP server is not running yet, see [Web app entry](/en/web/). When the browser frontend and API are not the same origin, set up [CORS](/en/web/middleware/cors) first: with cookies you must set `credentials: true` and name `origin`.

## Install

In the project root:

```bash
pnpm add @aomex/csrf
```

When cross-origin requests also send cookies, install both:

```bash
pnpm add @aomex/cors @aomex/csrf
```

## Mount before routers

Parameterless `csrf()` already works:

- `GET` / `HEAD` / `OPTIONS` / `QUERY`: only issue or reuse the cookie; do not check the request header
- `POST` / `PUT` / `PATCH` / `DELETE` and other writes: require cookie and header to match, otherwise **403**

Put CSRF in `src/web.ts`’s `mount`, and put it before `routers('./src/routers')`:

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:5]
    cors({ origin: 'https://app.example.com', credentials: true }),
    csrf(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Same-site deploy (frontend and backend share an origin) can skip CORS; still mount CSRF. For local split ports, change CORS `origin` to your frontend URL, for example `http://localhost:5173`.

After start, send a GET with any HTTP client (opening the URL in the browser works too):

```bash
curl -i http://localhost:3000/
```

On success you should see:

- Response header `Set-Cookie: csrfToken=...`, and **no** `HttpOnly` (so frontend scripts can read it)
- Default `SameSite=Strict`, `Path=/`
- This GET itself returns the business status (for example 200); it is not 403 for a missing CSRF header

Then send a POST without the header:

```bash
curl -i -X POST http://localhost:3000/
```

You should see **403**. If this request had no valid cookie, the response may still include a newly issued `Set-Cookie` so the frontend can read it and retry. When language is `en-US`, the 403 body is usually an English CSRF failure message.

Must mount before `routers`. When validation fails and error handling runs, if CSRF sits later, the freshly issued `Set-Cookie` may never reach the browser, and the frontend stays without a token.

The middleware attaches `csrfToken` to `ctx` (the current token string). Later middleware and the route action on the same request can read `ctx.csrfToken`. CSRF reads only Header and Cookie, not the body, and does not interfere with `body()` on the route.

When cross-origin requests also send login cookies, CORS must set `credentials: true`, name `origin` explicitly, and allow `x-csrf-token` in `allowHeaders`. What a missed setting looks like is on [CORS](/en/web/middleware/cors).

## How the frontend sends it

First send any GET (or open the page) so the browser stores the `csrfToken` cookie. Then read the value with `document.cookie` (or your cookie helper). Writes add the `x-csrf-token` header with the same value as the cookie; if you also rely on login cookies, set `credentials: 'include'`.

The snippet below is browser code; do not paste it into `src/web.ts`:

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  if (!row) {
    return undefined;
  }
  return row.slice('csrfToken='.length);
}

await fetch('/api/orders', {
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ sku: 'A1' }),
});
```

On success the POST returns the business result (for example 200). If you change the cookie name or header name, change the names the frontend reads too.

POST straight to an API when the browser has **no cookie yet**: you get 403, but the response often already includes a new cookie. After the frontend reads it, send once more. Do not print the token on the page for the user when you get 403.

## cookie

Configure the CSRF cookie name and attributes. Double-submit requires frontend scripts to read this cookie, so `httpOnly` is forced to `false`, and you will not see that field in the types.

If you omit it, the name is `csrfToken`; other attributes follow the framework `setCookie` defaults: `path: '/'`, `sameSite` Strict; HTTPS requests also get `Secure`. Without `maxAge`, this is a session cookie; after the browser tab closes, the browser decides whether to drop it.

Change the name first to match a frontend that already uses `XSRF-TOKEN`:

```typescript
csrf({
  cookie: { name: 'XSRF-TOKEN' },
  headerName: 'x-xsrf-token',
});
```

After the change, the GET `Set-Cookie` name should become `XSRF-TOKEN`. The frontend read and the request header must switch to the new names too, or writes 403.

The cookie object can also take these fields (all optional):

| Field | What it does | When to change |
| --- | --- | --- |
| `name` | Cookie name | The frontend contract is not `csrfToken` |
| `sameSite` | Whether cross-site requests send this cookie | Cross-site frontends often use `'lax'`; `'none'` also requires `secure: true` |
| `path` | Which paths the cookie applies to | When the API lives only under `/api`, you can write `'/api'` |
| `domain` | Which domain the cookie applies to | Write it only when subdomains share the cookie, for example `'.example.com'` |
| `maxAge` | Lifetime in seconds | When you want it kept after the browser closes |
| `expires` | Expiry `Date` | Same job as `maxAge`; usually write one |
| `secure` | Send only over HTTPS | Production HTTPS: keep the default or set `true` |
| `partitioned` | Partitioned cookie (CHIPS) | Consider only for cross-site embeds, and only if the browser supports it |
| `priority` | `'low'` / `'medium'` / `'high'` | Rarely needs a change |

Align SameSite, path, and lifetime with the business cookie:

```typescript
csrf({
  cookie: {
    name: 'csrfToken',
    sameSite: 'lax', // [!code highlight]
    path: '/',
    maxAge: 86400,
    secure: true,
  },
});
```

`maxAge: 86400` means 86400 seconds (one day). After the change, `curl -i` and check that `Set-Cookie` shows `SameSite=Lax`, `Max-Age=86400`, and still no `HttpOnly`.

When the frontend is on `https://app.example.com` and the API is on `https://api.example.com`, keeping the default `SameSite=Strict` may mean the browser never sends the CSRF cookie on cross-site requests, and writes 403. If `path` is `/api` but the frontend page is on `/`, scripts may not be able to read the cookie. `sameSite: 'none'` without `secure` makes the browser drop the cookie.

## headerName

Which request header the server reads the token from. Default `x-csrf-token`. Case-insensitive; `X-CSRF-Token` works too.

When the frontend or gateway already agreed on `x-xsrf-token`, use the same name. CORS `allowHeaders` must allow that header too.

```typescript
csrf({
  headerName: 'x-xsrf-token',
});
```

If the server changed the header name and the frontend still sends `x-csrf-token`, every write 403s. If you only changed CSRF and forgot CORS `allowHeaders`, browser preflight fails and it looks like CORS is broken.

## ignoreMethods

Lists HTTP methods that “only issue / reuse the cookie, do not check the header.” Default `GET`, `HEAD`, `OPTIONS`, `QUERY`. Case-insensitive.

Most sites keep the default. Use this to replace the whole default list only when you explicitly want “PUT also counts as a safe method” or “even GET must send the header.” Once you pass it, the defaults are not merged in.

Exclude PUT from the check (the cookie is still issued):

```typescript
csrf({
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT'],
});
```

Require cookie and header to match even on GET (tests or a special gateway). An empty array means every method is checked:

```typescript
csrf({
  ignoreMethods: [],
});
```

Then the first GET with no header also 403s, but the response still includes a newly issued cookie.

Putting `POST` in `ignoreMethods` to allow a webhook turns off CSRF for every write on the site. To allow a few paths, use `ignore` below. Passing `ignoreMethods: ['GET']` but omitting `HEAD` / `OPTIONS` can make preflight or HEAD suddenly 403.

## ignore

Decide per request whether to skip the check. Return `true` to skip; the cookie is still issued or reused. The function may be sync or return a Promise. If you omit it, nothing is skipped (safe methods are still handled by `ignoreMethods`).

Third-party payment callbacks and load-balancer health checks have no browser cookie and should not go through double-submit. Skip those entries by path; do not turn CSRF off globally.

```typescript
csrf({
  ignore: (ctx) => { // [!code focus:6]
    if (ctx.request.pathname.startsWith('/webhooks/')) {
      return true;
    }
    return ctx.request.pathname === '/health';
  },
});
```

After the skip, POST `/webhooks/pay` without a CSRF header should return the business result, not 403; the same POST to `/api/orders` should still 403.

If `ignore` is too wide (for example every POST returns `true`), the protection does nothing. Match on `pathname`, not the full URL that may include a query string, or `/health?from=lb` may fail to match and health checks 403.

## Read the current token in a route

After CSRF is mounted, a route action can read `ctx.csrfToken`. The frontend usually reads the cookie itself; if you server-render pages, you can also put the token in a hidden form field:

```typescript
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/csrf-token', {
  action: async (ctx) => {
    ctx.send({ csrfToken: ctx.csrfToken }); // [!code highlight]
  },
});
```

GET `/csrf-token` first; the value in the JSON should match the cookie. Writes still need cookie and header to match; this read-only API does not replace double-submit.

The full cookie-login path is in [Session strategy](/en/web/auth/auth-session-strategy). Security headers are in [Helmet](/en/web/security/helmet).
