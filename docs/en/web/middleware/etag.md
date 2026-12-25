---
outline: deep
---

# ETag

When a browser or gateway asks for the same content again, there is no need to send the full body every time. An [ETag](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/ETag) is a “content fingerprint” on the response. Next time the client sends `If-None-Match`; if the fingerprint is unchanged, the server replies **304** with no body and saves bandwidth.

`etag()` from `@aomex/etag` writes `ETag` automatically on successful GET / HEAD / QUERY responses. Business code still calls `ctx.send`. It fits public config and version info that barely change for a while; an order list that is different for every user rarely benefits from a fingerprint. You already have a running [Web app](/en/web/) and a GET route. Global middleware lives in `src/web.ts`’s `mount`; if that is new, see [Middleware](/en/core/middleware). If the site uses a [response envelope](/en/web/envelope), read “Envelope strips ETag” later on this page.

In the project root:

```bash
pnpm add @aomex/etag
```

## After you mount it, the second request should be 304

Mount `etag()` before `routers`. It waits until the route has written the response, then decides whether to add `ETag` and whether to turn the status into 304.

```typescript
// src/web.ts
import { etag } from '@aomex/etag';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    etag(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Prepare an API that barely changes. Open or create `src/routers/config.router.ts`:

```typescript
// src/routers/config.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/api/config', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send({ app: 'demo', version: '1.0.0' });
  },
});
```

In the project root run `pnpm start` (if that script is missing, use the start command from [Web app entry](/en/web/)). Hit the route once and copy the `ETag` from the response headers (the value changes when the content changes; use what you see on your machine):

```bash
curl -i http://localhost:3000/api/config
```

On success it looks like:

```http
HTTP/1.1 200 OK
ETag: "d~xxxxxxxx"
```

Send the fingerprint back:

```bash
curl -i -H 'If-None-Match: "paste the full ETag from last time"' http://localhost:3000/api/config
```

If the content is unchanged, the status is **304** and the body is empty. The browser also sends `If-None-Match` on refresh, so while debugging locally the Network panel sometimes shows only 304 and no JSON. Hard-refresh, or leave `etag()` unmounted for a moment.

`etag()` does not add fields to `ctx`. These cases **do not** rewrite the response:

- Status is not 2xx
- Method is not GET, HEAD, or QUERY (a POST that changes data still returns the full body)
- There is no body
- The route already wrote `ETag` (your value is kept; 304 still uses your fingerprint)
- The body is a plain stream with no disk path (no stable fingerprint)

A file stream read from disk gets a weak fingerprint (the value starts with `W/`).

Mounted **after** `routers`, the route has already finished; the fingerprint is never added, and `curl` shows no `ETag`.

## Envelope strips ETag

When the site uses a [response envelope](/en/web/envelope), the envelope rewrites the body and sets the outer status to 200. The body is no longer the original content, so the framework **removes the old ETag** so the client does not match an old fingerprint against the new wrapper.

For APIs that need conditional caching: confirm the fingerprint is computed on the final body **after** the envelope, or skip the envelope for that exit. Business routes should prefer `response({ skipEnvelope: true })`; details are on the envelope page and in [Response constraints](/en/web/response). If you skip this step, you will see `etag()` mounted, no `ETag` on the response, and 304 never happens.

## Weak validation: `weak`

`weak` chooses a strong or weak fingerprint. A weak `ETag` starts with `W/`. Weak means “the same meaning counts as unchanged”; it does not require every byte to match. `etag()` has only this option.

- Default: `false` (strong). File streams from disk are the exception; those responses default to weak.
- Turn it on when dynamically built JSON can 304 as long as the meaning is unchanged, or when you want weak fingerprints site-wide.
- Keep the default when a one-byte change must not 304.

```typescript
// src/web.ts mount
mount: [
  etag({ weak: true }), // [!code highlight]
  routers('./src/routers'),
],
```

`curl -i` `/api/config` again; `ETag` should start with `W/`, for example `W/"d~xxxxxxxx"`. Put that value in `If-None-Match`; if the content is unchanged, you should still get 304.

`weak: true` does not make POST start writing ETag, and it does not add a fingerprint to 404. Forcing ETag site-wide on personalized APIs only costs CPU; the 304 hit rate stays low.

## Line it up with compression and static files

Static directories, compression, and ETag often appear together. Compression rewrites the body; static files may already have their own cache headers. Mount order decides **which body the fingerprint is computed from**. After you change it, send a real request: first hit has `ETag`, second hit with `If-None-Match` is 304, and the size matches what you expect.

A common order is `etag()` first, then compression and static files (trust the 304 and size you see with `curl`). `compress` and `serveStatic` are installed separately; see [Compression](/en/web/middleware/compress) and [Static files](/en/web/middleware/serve-static):

```typescript
// src/web.ts mount example
import { compress } from '@aomex/compress';
import { etag } from '@aomex/etag';
import { serveStatic } from '@aomex/serve-static';
import { routers } from '@aomex/web';

mount: [
  etag(), // [!code highlight]
  compress(),
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
],
```

If local JSON debugging is always blocked by 304, mount ETag only in production (`process.env` with brackets):

```typescript
mount: [
  ...(process.env['NODE_ENV'] === 'production' ? [etag()] : []),
  routers('./src/routers'),
],
```

High traffic can leave caching to a CDN. In-app ETag fits when you still want to control 304 yourself. Production should turn it on for static and semi-static APIs; highly personalized APIs do not need it site-wide. If local debugging is blocked by 304, leave it unmounted, or hard-refresh before you look at the JSON.
