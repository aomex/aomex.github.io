---
outline: deep
---

# Helmet security headers

Adds a sensible default set of HTTP security headers for browser-facing responses (clickjacking, MIME sniffing, etc.). Optional for pure JSON APIs; common with H5, admin UIs, and doc sites—tighten CSP to real assets.

Based on upstream [helmet](https://github.com/helmetjs/helmet); options match `HelmetOptions`—see [helmet docs](https://helmetjs.github.io/).

```bash
pnpm add @aomex/helmet
```

## Default bundle on WebApp

Parameterless `helmet()` applies upstream defaults; mount on `WebApp.mount` when you serve HTML/docs/admin. Pure JSON API may omit.

```typescript
import { helmet } from '@aomex/helmet';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    helmet(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

With [CORS](/en/web/middleware/cors), both before routers; headers can live at the proxy—app mount eases env toggles.

Returns plain WebMiddleware—no business ctx fields. DevTools → Network → response headers show `X-Content-Type-Options`, `X-Frame-Options`, etc. (exact set depends on defaults and sub-options).

## CSP and environment branches

With frontend pages, tighten `contentSecurityPolicy` for CDN/script hosts. Swagger / ReDoc inline script issues—temporarily `contentSecurityPolicy: false` in dev or doc routes.

Production CSP skeleton (adjust to real assets):

```typescript
helmet({
  contentSecurityPolicy: {
    // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      scriptSrc: ["'self'"],
    },
  },
});
```

Less friction locally, stricter in prod:

```typescript
const security =
  process.env.NODE_ENV === 'production'
    ? helmet()
    : helmet({ contentSecurityPolicy: false }); // [!code highlight]

mount: [security, cors(), routers('./src/routers')];
```

| Environment | Suggestion |
| ------------------------ | -------------------------------------------------- |
| Prod (admin / H5) | On; CSP against frontend asset list |
| Prod (JSON only) | Optional; skip if gateway adds headers |
| Local | Docs / Swagger may use `contentSecurityPolicy: false` |

Strict CSP without CDN/script allowlist → blank page and console CSP errors. Turning CSP off in prod widens inline script risk. Helmet **does not replace** [CORS](/en/web/middleware/cors).

## Other common headers

Options match upstream [helmet](https://helmetjs.github.io/). JSON API may disable isolation policies or tighten Referrer:

```typescript
// [!code focus:6]
helmet({
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  referrerPolicy: { policy: 'no-referrer' },
  xFrameOptions: { action: 'deny' },
});
```

Each sub-middleware may be `false` to disable. Verify headers in Network after changes.

## Next steps

- Cross-origin: [CORS](/en/web/middleware/cors)
- Cookie login CSRF: [CSRF](/en/web/security/csrf)
- Public API docs: [Swagger UI](/en/openapi/swagger-ui), [Redoc UI](/en/openapi/redoc-ui)
- Mount order: [Middleware](/en/core/middleware)