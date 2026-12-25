---
outline: deep
---

# Security headers (Helmet)

Another site embedding your page in an iframe, the browser guessing a file’s type from contents, a redirect sending the full URL to a third party — **security headers** on the response tell the browser how to handle those cases. Without them, clickjacking and MIME sniffing are easier.

[helmet](https://helmet.js.org/) is the middleware that writes these headers. `@aomex/helmet` plugs it into aomex Web middleware; option shapes match upstream [`HelmetOptions`](https://helmetjs.github.io/). Helmet **does not handle CORS**: cross-origin still needs [CORS](/en/web/middleware/cors) separately.

If you do not have a running HTTP server yet, see [Web app entry](/en/web/). `mount` is how you attach middleware to the app; order is in [Middleware](/en/core/middleware). This page edits `src/web.ts`.

## Install

In the project root:

```bash
pnpm add @aomex/helmet
```

`@aomex/helmet` depends on `@aomex/web` and `@aomex/common` already in the project. After install, `package.json` `dependencies` should list it.

## Mount the default bundle first

Parameterless `helmet()` writes a set of browser security headers using upstream defaults. When you serve HTML, an admin console, or a docs site, put it in `WebApp`’s `mount`, and put it **before** `routers('./src/routers')`, so 404 and validation failures also get the headers.

Open `src/web.ts`, add the import, and put `helmet()` first in `mount` (keep your existing `logger` / `language` / `proxyIP`):

```typescript
// src/web.ts
import { helmet } from '@aomex/helmet';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    helmet(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

The scaffold starts with `pnpm start`. If that script is missing, in the project root run `node --import tsx/esm --watch src/web.ts`.

Open browser DevTools → Network, click any request to this site, and look at **Response Headers**. The default bundle roughly includes:

| Response header | Default roughly looks like | What it is for |
| --- | --- | --- |
| `X-Content-Type-Options` | `nosniff` | Browser parses the declared type; does not guess MIME |
| `X-Frame-Options` | `SAMEORIGIN` | Other sites cannot embed your page in an iframe |
| `Referrer-Policy` | `no-referrer` | Redirects do not send the full source URL |
| `Cross-Origin-Opener-Policy` | `same-origin` | Isolates browsing context |
| `Cross-Origin-Resource-Policy` | `same-origin` | Limits other origins reading your resources |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | Browser prefers HTTPS later |
| `Content-Security-Policy` | A set of default `*-src` directives | Limits which scripts, images, and similar the page may load |
| `Origin-Agent-Cluster` | `?1` | Isolates agent cluster by origin |
| `X-DNS-Prefetch-Control` | `off` | Turns off DNS prefetch |
| `X-Download-Options` | `noopen` | Old IE does not open downloads in site context |
| `X-Permitted-Cross-Domain-Policies` | `none` | Limits Adobe cross-domain policy files |
| `X-XSS-Protection` | `0` | Turns off the outdated XSS filter |
| (removed) `X-Powered-By` | No longer on the response | Less framework fingerprinting |

By default it does **not** write `Cross-Origin-Embedder-Policy`. Turn that on later if you need it.

A JSON-only API, or a gateway that already adds the headers, can skip Helmet. With H5 or an admin console, mount it.

Mounted after `routers`, a 404 that matched no route may lack security headers. With a docs site or HTML, putting Helmet first is safer. `helmet()` returns ordinary Web middleware and does not attach business fields to `ctx`. Together with CORS, both sit before `routers`.

## How options are passed

Every `helmet()` argument is optional: omit them and everything uses upstream defaults. Each item can be `false` to turn that piece off; object-shaped options can also be `true` (on, with that item’s defaults) or an object for finer control.

Save, send another request, and match the header in Network.

### contentSecurityPolicy

Writes `Content-Security-Policy`, limiting which scripts, styles, images, and APIs the page may load. With a frontend page, this is the option you change most.

The parameterless default already turns on a fairly strict CSP. When the frontend loads scripts from a CDN, or calls APIs on another domain, allow those from your real resource list. Docs pages such as Swagger / Redoc often use inline scripts; if local docs will not start, turn CSP off for now.

The simplest form is to turn it on explicitly, or off:

```typescript
helmet({
  contentSecurityPolicy: true,
});
```

Turn CSP off:

```typescript
helmet({
  contentSecurityPolicy: false,
});
```

Pass an object to tighten by resource. Directive names may be camelCase (`defaultSrc`) or kebab-case (`default-src`). Keywords in quotes need the quotes, for example `"'self'"`:

```typescript
helmet({
  contentSecurityPolicy: { // [!code focus:8]
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      scriptSrc: ["'self'", 'https://cdn.example.com'],
      connectSrc: ["'self'", 'https://api.example.com'],
    },
  },
});
```

The object also has:

| Field | What it does | Default |
| --- | --- | --- |
| `directives` | Directives to write into CSP | Merged with upstream defaults |
| `useDefaults` | Whether to start from upstream default directives, then overlay your `directives` | `true` |
| `reportOnly` | When `true`, send `Content-Security-Policy-Report-Only`; report only, do not block | `false` |

Observe first, without blocking, by turning on `reportOnly`:

```typescript
helmet({
  contentSecurityPolicy: {
    reportOnly: true, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
    },
  },
});
```

When you do not want upstream defaults and will write the full directive set yourself:

```typescript
helmet({
  contentSecurityPolicy: {
    useDefaults: false, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
    },
  },
});
```

A directive value can also be a function, computed per request:

```typescript
helmet({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: [
        "'self'",
        (req) => {
          return req.headers.host === 'localhost:3000'
            ? "'unsafe-inline'"
            : "'self'";
        },
      ],
    },
  },
});
```

Copying a strict CSP template and forgetting to allow the real CDN / script domains blanks the page; the console fills with CSP errors. Turning CSP off in production to save time widens the inline-script surface. `useDefaults: false` without `directives` (or without the required `defaultSrc`) throws when the middleware is created or on the first request.

Less friction locally, then tighten for production, by switching on environment:

```typescript
const security =
  process.env.NODE_ENV === 'production'
    ? helmet()
    : helmet({ contentSecurityPolicy: false });

// mount: [security, routers('./src/routers')]
```

| Environment | Suggestion |
| --- | --- |
| Production (admin / H5) | On; match CSP to the frontend resource list |
| Production (JSON only, no HTML) | Optional; skip if the gateway already adds headers |
| Local | Docs / Swagger can temporarily use `contentSecurityPolicy: false` |

### crossOriginEmbedderPolicy

Writes `Cross-Origin-Embedder-Policy`, requiring cross-origin resources embedded by the page to explicitly allow loading. **This header is not written by default.**

Turn it on, and choose a policy, when the page needs cross-origin isolation, or when it embeds a third-party iframe / cross-origin image and the other side did not send matching CORP / CORS. A JSON-only API usually leaves it alone.

Turn on the default `require-corp` policy:

```typescript
helmet({
  crossOriginEmbedderPolicy: true,
});
```

Pass an object to tune. `policy` may be `'require-corp'`, `'credentialless'`, or `'unsafe-none'`:

```typescript
helmet({
  crossOriginEmbedderPolicy: {
    policy: 'credentialless', // [!code highlight]
  },
});
```

With `require-corp` already on, an admin that also embeds a third-party widget will show cross-origin embed failures in the console. Switching to `unsafe-none` when you do not need isolation loosens the page on purpose.

### crossOriginOpenerPolicy

Writes `Cross-Origin-Opener-Policy`, isolating cross-window references such as `window.opener`. On by default, policy `same-origin`.

Popup OAuth login, or a page that `postMessage`s with a cross-origin window, can be cut off by the default `same-origin`:

```typescript
helmet({
  crossOriginOpenerPolicy: {
    policy: 'same-origin-allow-popups', // [!code highlight]
  },
});
```

`policy` can also be `'same-origin'`, `'noopener-allow-popups'`, or `'unsafe-none'`. Turn the whole piece off with `false`. If the main window never gets the result after OAuth popup login, COOP is often too strict. After the change, confirm in Network that the header is the policy you wrote.

### crossOriginResourcePolicy

Writes `Cross-Origin-Resource-Policy`, limiting whether other origins can load your response as an image, script, or similar resource. On by default, policy `same-origin`.

Static files or fonts that another subdomain or partner site must load are blocked by the default. Switch to `'same-site'` or `'cross-origin'`:

```typescript
helmet({
  crossOriginResourcePolicy: {
    policy: 'cross-origin', // [!code highlight]
  },
});
```

If the frontend at `https://app.example.com` loads an image from `https://cdn.example.com`, and the CDN response is `same-origin`, the browser refuses it. After the change, check that the header is the policy you want. Turn the whole piece off with `false`.

### originAgentCluster

Writes `Origin-Agent-Cluster: ?1`, asking the browser to isolate the agent cluster by origin. On by default. This item has no object form; only `true` / `false` (omit means on).

```typescript
helmet({
  originAgentCluster: false,
});
```

Keep the default in general. Off, the header no longer appears on the response.

### referrerPolicy

Writes `Referrer-Policy`, controlling how much source information the browser sends on navigation or subresource loads. On by default, policy `no-referrer` (send nothing).

When a partner needs the source domain for stats, the default is too strict. Switch to `'strict-origin-when-cross-origin'` and similar:

```typescript
helmet({
  referrerPolicy: {
    policy: 'strict-origin-when-cross-origin', // [!code highlight]
  },
});
```

`policy` can also be an array, falling back in the order the browser understands, for example `['no-referrer', 'strict-origin']`. Turn the whole piece off with `false`.

Allowed tokens: `'no-referrer'`, `'no-referrer-when-downgrade'`, `'same-origin'`, `'origin'`, `'strict-origin'`, `'origin-when-cross-origin'`, `'strict-origin-when-cross-origin'`, `'unsafe-url'`.

`'unsafe-url'` sends the full URL (which may include a token in the query) to a third party. When stats need a source, prefer a tighter origin-style policy.

### strictTransportSecurity

Writes `Strict-Transport-Security` (HSTS), telling the browser: later visits to this site should go straight to HTTPS. On by default. `maxAge` is `31536000` seconds (one year), and `includeSubDomains` is on.

If the site is not HTTPS everywhere yet, or some subdomains still serve HTTP, the default locks users onto HTTPS and HTTP subdomains stop opening. Turn HSTS off first, or turn off `includeSubDomains`.

```typescript
helmet({
  strictTransportSecurity: false,
});
```

Pass an object to tune. **`maxAge` is in seconds**, not milliseconds, and not a duration string such as `'1 hour'`:

```typescript
helmet({
  strictTransportSecurity: {
    maxAge: 15552000, // [!code highlight]
    includeSubDomains: true,
    preload: false,
  },
});
```

| Field | What it does | Default |
| --- | --- | --- |
| `maxAge` | Seconds the browser remembers “must use HTTPS,” 0 to about 100 years | `31536000` |
| `includeSubDomains` | Whether subdomains are also forced to HTTPS | `true` |
| `preload` | Whether to declare inclusion in the browser HSTS preload list | omitted means not added |

The old name `hsts` is the same option as `strictTransportSecurity`; write only one. Writing both throws when the middleware is created.

On local `http://localhost`, the browser usually ignores the HSTS header, so you may not see the effect on your machine; once you visit an HTTPS domain, the browser remembers. Turning on a long `maxAge` before the site is HTTPS everywhere makes rolling back to HTTP painful. Field names `maxage` or `includeSubdomains` throw immediately.

### xContentTypeOptions

Writes `X-Content-Type-Options: nosniff`, so the browser does not guess MIME from contents. On by default. No object form. The old name is `noSniff`; write only one of `noSniff` and `xContentTypeOptions`.

```typescript
helmet({
  xContentTypeOptions: false,
});
```

Off, the header no longer appears. Keep the default unless you have a very special compatibility need.

### xDnsPrefetchControl

Writes `X-DNS-Prefetch-Control`, controlling whether the browser pre-resolves domains on the page. On by default, value `off` (prefetch not allowed).

When you want the browser to resolve third-party domains early for later redirects, set `allow` to `true`; the header becomes `on`:

```typescript
helmet({
  xDnsPrefetchControl: {
    allow: true, // [!code highlight]
  },
});
```

The old name is `dnsPrefetchControl`; write only one. Turn the whole piece off with `false`; then the header is not written.

### xDownloadOptions

Writes `X-Download-Options: noopen`, for old IE: after a download, do not open the file in the site’s context. On by default. No object form. The old name is `ieNoOpen`.

```typescript
helmet({
  xDownloadOptions: false,
});
```

Modern browsers mostly ignore this header; keeping the default costs little.

### xFrameOptions

Writes `X-Frame-Options`, limiting whether the page can be embedded in an iframe. On by default, `action` is `'sameorigin'` (only same-origin pages may embed).

To forbid embedding entirely, set `'deny'`. When the business must be embedded by a named site, this header alone is not enough; also use CSP `frame-ancestors`.

```typescript
helmet({
  xFrameOptions: {
    action: 'deny', // [!code highlight]
  },
});
```

The old name is `frameguard`; write only one. Turn the whole piece off with `false`. If the admin itself iframes a same-origin page but you wrote `deny`, the inner page is blank. After the change, check whether the header is `DENY` or `SAMEORIGIN`.

### xPermittedCrossDomainPolicies

Writes `X-Permitted-Cross-Domain-Policies`, limiting Adobe Flash / PDF and similar from reading cross-domain policy files on the site. On by default, `permittedPolicies` is `'none'`.

```typescript
helmet({
  xPermittedCrossDomainPolicies: {
    permittedPolicies: 'none', // [!code highlight]
  },
});
```

`permittedPolicies` can also be `'master-only'`, `'by-content-type'`, or `'all'`. The old name is `permittedCrossDomainPolicies`. Modern sites almost never need `'all'`; keep `'none'`. Turn the whole piece off with `false`.

### xPoweredBy

Removes `X-Powered-By` from the response, so less “what framework is this” leaks. On by default (it deletes the header). No object form. The old name is `hidePoweredBy`.

```typescript
helmet({
  xPoweredBy: false,
});
```

Off, Helmet no longer deletes `X-Powered-By`. If your stack never wrote that header, Network never showed it anyway.

### xXssProtection

Writes `X-XSS-Protection: 0`, explicitly turning off the outdated XSS filter that sometimes causes trouble. Real XSS protection is CSP and output escaping. On by default. No object form. The old name is `xssFilter`.

```typescript
helmet({
  xXssProtection: false,
});
```

Keep the default. Do not expect this item alone to stop XSS.

## Mount with CORS and the docs UI

When you have a cross-origin frontend and a docs UI, a common order is CORS → Helmet → docs UI → routes:

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { helmet } from '@aomex/helmet';
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors(),
    helmet({
      // If local docs are blocked by CSP, turn it off first; turn it back on in production from the resource list
      contentSecurityPolicy: process.env.NODE_ENV === 'production',
    }),
    swaggerUI({ openapi: './openapi.json' }),
    routers('./src/routers'),
  ],
});
```

Install and mount the docs UI as in [Swagger UI](/en/openapi/swagger-ui) and [Redoc UI](/en/openapi/redoc-ui). Cookie login also needs [CSRF](/en/web/security/csrf).

After the change, open a page route and a JSON API in the browser; Network for both should show the security headers. If docs scripts will not start, check the console for CSP errors first.

CORS is on [CORS](/en/web/middleware/cors); where to mount middleware is on [Middleware](/en/core/middleware).
