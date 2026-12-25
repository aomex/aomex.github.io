---
outline: deep
---

# CORS

The frontend page runs at `http://localhost:5173`; the API is at `http://localhost:3000`. `curl` can fetch the JSON, but the page script in the browser cannot read it — the console often shows `blocked by CORS policy`. That is the browser same-origin policy: a script may read a response only from **its own origin** (same scheme, host, and port).

[CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) (Cross-Origin Resource Sharing) is how the server uses a set of `Access-Control-*` response headers to tell the browser: this origin may read this response. For POST, custom headers, and other “non-simple” requests, the browser first sends a **preflight** (OPTIONS) to ask whether that method and those request headers are allowed.

`cors()` from `@aomex/cors` writes those headers and handles preflight. Get a [Web app](/en/web/) running first. Without [API routes](/en/web/router), CORS headers can still be written; you only see 404.

In the project root:

```bash
pnpm add @aomex/cors
```

## Mount before routers, then inspect headers with curl

`mount` is the ordered list of middleware or routes on the app. Put `cors()` **before** `routers(...)`: success, 404, and validation 422 all get CORS headers. Mounted after routes, business errors have already ended; preflight and error bodies may miss headers, and the frontend only sees “CORS failed,” which hides the real 422.

Open `src/web.ts`, keep the existing `logger` / `language` / `proxyIP`, and only change the import and `mount`:

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

When local frontend and backend use different ports and **the request does not send cookies**, parameterless `cors()` reflects the request `Origin` into `Access-Control-Allow-Origin`, which is usually enough. Business code still calls `ctx.send`.

The scaffold uses `pnpm start`. If that script is missing, in the project root:

```bash
node --import tsx/esm --watch src/web.ts
```

Open another terminal and pretend the browser sent an Origin:

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

On success the response headers look like:

```http
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
```

Open the frontend page in the browser and call this API; Network for that request should also show `Access-Control-Allow-Origin`.

Simulate a preflight next:

```bash
curl -i -X OPTIONS \
  -H 'Origin: http://localhost:5173' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

On success the status is **204**, with `Access-Control-Allow-Origin` and `Access-Control-Allow-Methods`. OPTIONS without `Access-Control-Request-Method` is **not** a preflight; the request continues and often ends as 404.

When the browser reports a CORS error, first check that `cors()` is written before `routers('./src/routers')`. General mount-order rules are in [Middleware](/en/core/middleware).

When the request has no `Origin` (opening the URL from the terminal, or server-to-server calls), the middleware **does not** write `Access-Control-Allow-Origin`. `Origin: null` (sandboxed iframes and similar) never gets CORS. Parameterless `cors()` means any webpage can read your responses; that is fine for local debugging, **in production use an allowlist**.

## Cookie login must name which origins are allowed

`credentials` means whether this cross-origin request may send credentials (cookies, the `Authorization` header, client certificates). Default `false`. Frontend `fetch` must use `credentials: 'include'` (or XHR `withCredentials`); both sides must be on before cookies are sent.

When the frontend and API are **different origins** and you use cookie login such as [Session](/en/web/auth/auth-session-strategy), set this to `true`. If the token lives only in the `Authorization` header and you do not rely on cookies, the default is usually fine.

After `credentials: true`, you must set `origin` or turn on `allowLocalhost`, or the app will not start. You can no longer rely on parameterless reflection, and you cannot write `origin: '*'`. The spec and browsers reject “any origin + credentials.”

Replace `cors()` in `src/web.ts` with:

```typescript
// inside src/web.ts mount
cors(), // [!code --]
cors({ // [!code ++]
  origin: 'https://app.example.com', // [!code ++]
  credentials: true, // [!code ++]
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code ++]
  exposeHeaders: ['X-Request-Id'], // [!code ++]
}), // [!code ++]
```

```bash
curl -i -H 'Origin: https://app.example.com' http://localhost:3000/users
```

On success you get `Access-Control-Allow-Origin: https://app.example.com` and also `Access-Control-Allow-Credentials: true`. An Origin outside the list (for example `https://evil.example`) gets neither header, and page scripts cannot read the body.

`credentials` can also be a function. Returning `true` still requires allowed origins to be configured; missing config throws during the **request**:

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: (ctx) => { // [!code highlight]
    return ctx.request.pathname.startsWith('/api/');
  },
}),
```

Session also needs [CSRF](/en/web/security/csrf), and frontend `fetch` must use `credentials: 'include'`. Turning on CORS credentials without CSRF still lets another site borrow the browser’s login cookie for write requests. `allowHeaders` and `exposeHeaders` are covered later under “Which methods and headers preflight allows.”

## Which frontends may read: `origin`

`origin` decides what `Access-Control-Allow-Origin` is written as, that is, **which page origins may read your API**.

| How you write it | What happens if you omit it or write it this way | When to use |
| --- | --- | --- |
| No `origin`, and `allowLocalhost` off | Without credentials, reflect the request `Origin` | Local debugging, public APIs without cookies |
| String, one exact origin | Only that origin passes | Production has one frontend domain |
| String array | Only origins on the list pass | App and admin each have a domain |
| Pattern with `*` | Match using the wildcard rules below | Several environments share a parent domain |
| Function | Compute the allowed origin per request | The list lives in a database, or you split by path |
| `'*'` | Always `Access-Control-Allow-Origin: *` | Fully public, **no** credentials, read-only APIs |
| `''` | Explicitly turn CORS off | An environment must disable cross-origin |

Without `*`, each entry must match the browser Origin **as a whole string**: scheme, host, and port all have to line up; no path, no trailing `/`. `HTTPS://App.Example.com` or `https://app.example.com:443` does not match `https://app.example.com`, so the request is not allowed.

```typescript
cors({
  origin: 'https://app.example.com',
}),
```

On a match, the **request Origin** is reflected. On a miss, CORS headers are not written; the request still reaches the route. In the browser that looks like a CORS failure.

When the app and admin use different domains:

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

A suffix such as `https://app.example.com.evil.com` should not match. An empty array `origin: []` means no business origin passes; if `allowLocalhost` is also on, only local origins pass.

When the list must be computed per request, use a function. Return a concrete origin to allow it; `undefined` means do not enable CORS for this request; `''` means explicitly turn it off. The function may be `async`.

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
}),
```

With credentials on, do not “whoever sent the request, return that Origin.” The return value must be a canonical Origin; `HTTPS://app.example.com` will not grant CORS.

## Subdomain wildcards, literal `*`, and turning CORS off

When several frontends share a parent domain, a string or array may include `*`. `*` must **occupy a whole segment** (bounded by `.`, `/`, `:`, or the ends of the string), and it matches only a segment **with no dots**.

- `*.example.com` allows `https://app.example.com`, and also `http://bar.example.com:8080`.
- It **cannot** allow the apex `https://example.com`, and it **cannot** allow `https://a.b.example.com`. For two levels, write `*.*.example.com`.
- A pattern **without** `://` compares host only. A pattern **with** `://` also requires scheme and port.
- Glued forms such as `*example.com` or `ex*mple.com` never match.
- `origin: ['*']` is **not** “allow all,” and it never matches. To write a literal `*`, use the string `origin: '*'`, and credentials must stay off.

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  credentials: true,
}),
```

A wildcard string alone also works:

```typescript
cors({
  origin: '*.example.com',
  credentials: true,
}),
```

If the frontend is `https://example.com` and you only wrote `*.example.com`, preflight fails. Send the real Origin with `curl` and see whether the allow headers appear.

A fully public, cookie-free, read-only API can use `origin: '*'`; the request then does not need an Origin. Writing `*` with `credentials` on throws when the middleware is created. To turn CORS off in an environment, write `origin: ''`; even with `allowLocalhost` on, local origins are not allowed.

```typescript
cors({
  origin: '*',
}),
```

```typescript
cors({
  origin: '',
}),
```

## Local development: `allowLocalhost`

Production domains sit in `origin`, but the local frontend is `http://localhost:5173`. With `allowLocalhost` on, a host of `localhost`, `*.localhost`, `127.0.0.1`, or `::1`, and a scheme of `http:` or `https:`, is allowed on any port. Default `false`.

Turn on only this option and omit `origin`: only local origins pass; arbitrary outside sites are not reflected. This does not replace production `origin`. Turn it off in production:

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
}),
```

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

You should see `Access-Control-Allow-Origin: http://localhost:5173`. `https://evil.com` should not get that line. With `origin: ''`, or a function that returns an empty string, the local switch no longer applies.

## Which methods and headers preflight allows

### `allowMethods`

Preflight asks whether the upcoming method is allowed. `allowMethods` is written to `Access-Control-Allow-Methods`. Default `GET,HEAD,QUERY,PUT,POST,DELETE,PATCH`. An array or a comma-separated string both work. `allowMethods: undefined` means the preflight response **does not** include this header.

```typescript
cors({
  origin: ['https://app.example.com', 'https://admin.example.com'],
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

This only affects browser preflight. Preflight allowing DELETE does not make an unauthenticated delete API safe. Keep the default in general; write `undefined` only when you explicitly do not want to advertise a method list:

```typescript
cors({
  origin: 'https://app.example.com',
  allowMethods: undefined,
}),
```

### `allowHeaders`

Preflight also asks which request headers will be sent. `allowHeaders` is written to `Access-Control-Allow-Headers`. If you omit it, the browser’s `Access-Control-Request-Headers` from preflight is copied back as-is. Session + CSRF usually needs `Content-Type` and `x-csrf-token`; Bearer adds `Authorization`.

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: x-csrf-token' \
  http://localhost:3000/users
```

If you omit `x-csrf-token`, browser preflight fails, the real POST never goes out, and it looks like CSRF or login is broken.

### `exposeHeaders`

By default the browser lets page scripts read only a short list of safe response headers. If the API returns `X-Request-Id`, frontend `response.headers.get('X-Request-Id')` is `null` unless the server wrote `Access-Control-Expose-Headers`. Unset by default. See [MDN: Access-Control-Expose-Headers](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Expose-Headers).

```typescript
cors({
  origin: 'https://app.example.com',
  exposeHeaders: ['X-Request-Id', 'Content-Encoding'],
}),
```

A GET with Origin should show this header. If you can see the custom header in Network but frontend code cannot read it, this option is missing.

### `maxAge`

After a successful preflight, the browser may cache the allowed methods and headers. `maxAge` maps to `Access-Control-Max-Age`, in **seconds**, or you can write `'3600'`. Default `3600`. It appears only on preflight responses. If you just changed config locally and the browser still uses the old result, set `-1` for a while; production can stretch to a day, `86400`. After you change allowed headers or methods, a cached browser sees the new rules only after the old cache expires.

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
}),
```

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
}),
```

Inspect `Access-Control-Max-Age` on OPTIONS. If you changed `allowHeaders` locally and it does not take effect, set `maxAge` to `-1`, or clear the browser cache and try again.

## Cross-origin isolation and private-network access

Do not turn on the next two options for an ordinary JSON API or admin console.

`secureContext` adds cross-origin isolation headers for pages that need `SharedArrayBuffer`: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Default `false`. Turned on by mistake, cross-origin images or scripts that lack the matching CORP headers fail to load. See [SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer).

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true, // [!code highlight]
}),
```

`privateNetworkAccess` handles Chrome’s [Private Network Access](https://wicg.github.io/private-network-access/): when a public page calls an API on the user’s private network, preflight sends `Access-Control-Request-Private-Network`. Turned on, the response includes `Access-Control-Allow-Private-Network: true`. Default `false`.

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  privateNetworkAccess: true, // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Private-Network: true' \
  http://localhost:3000/users
```

With it on, preflight should include that allow header; a normal GET does not. Put **every** origin that will call this API from a browser into `origin`, including the docs site and admin. Local Session should list the production domain in `origin` and turn on `allowLocalhost`; production turns the local switch off. Security headers are in [Helmet](/en/web/security/helmet).
