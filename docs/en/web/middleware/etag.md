---
outline: deep
---

# ETag

Compute entity tags for successful GET/HEAD/QUERY responses: when the client sends `If-None-Match` and content is unchanged, respond **304** and save bandwidth. Good for semi-static config and version info; highly personalized lists often gain little.

```bash
pnpm add @aomex/etag
```

## Site-wide on WebApp

Mount `etag()` on `WebApp.mount`; successful GET/HEAD/QUERY get ETag automatically; matching `If-None-Match` yields 304. Keep using `ctx.send` in actions.

```typescript
import { etag } from '@aomex/etag';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    etag(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

Still `ctx.send(data)`; when fresh and matching, middleware responds 304 with empty body.

Plain WebMiddleware—no new ctx fields. First response carries ETag; repeat with matching `If-None-Match` → **304**. Usually skips when ETag already set, non-2xx, or not GET/HEAD/QUERY.

::: tip
With site-wide [envelope](/en/web/envelope), wrapping rewrites body and outer status becomes 200; framework **drops the original ETag** so digest does not refer to pre-envelope bytes. For conditional cache on enveloped routes, ensure digest applies after envelope or use `skipEnvelope` on that exit.
:::

## Semi-static API

Public config, version info—site-wide mount is enough; actions still query and `send`:

```typescript
router.get('/api/config', {
  action: async (ctx) => {
    ctx.send(await loadPublicConfig());
  },
});
```

For dynamic JSON where semantic equivalence is enough for 304, use weak validation (strong by default; `ReadStream` often weak). Highly personalized “my orders” lists need not be forced site-wide.

```typescript
mount: [
  etag({ weak: true }), // [!code highlight]
  routers('./src/routers'),
],
```

## Static + compression

With static dirs and compress, ETag usually goes **before** compress so digest sees pre-write content (verify real 304 / size behavior):

```typescript
mount: [
  etag(), // [!code highlight]
  compress(),
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
],
```

Local JSON hidden by 304—skip mount or hard refresh; enable when testing conditional requests:

```typescript
mount: [
  ...(process.env.NODE_ENV === 'production' ? [etag()] : []),
  routers('./src/routers'),
],
```

| Environment | Suggestion |
| ---- | ------------------------------------------------- |
| Production | Enable for static / semi-static; optional for fully personalized APIs |
| Local | Skip or hard refresh when 304 hides JSON |

High traffic may delegate cache to CDN; in-app ETag when you control 304 semantics. Site-wide ETag on every personalized response wastes CPU on digest.

## Next steps

- Compression: [Compress](/en/web/middleware/compress)
- Static files: [Serve static](/en/web/middleware/serve-static)
- Response shape: [Constrain responses](/en/web/response)