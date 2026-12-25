---
outline: deep
---

# Response compression

Compress large JSON and reports when clients send `Accept-Encoding`—gzip / br / zstd, etc.

**Prefer Nginx or CDN compression in production**—less Node CPU, aligns with static and TLS termination. Use `@aomex/compress` for local direct access, no proxy, or when the edge cannot do a codec. Skip tiny and already-compressed bodies.

```bash
pnpm add @aomex/compress
```

## Site-wide on WebApp

After confirming the edge is **not** compressing the same responses, mount `compress()` on `WebApp.mount`. Compression runs **after** `await next()` per `Accept-Encoding`; actions still `ctx.send`.

```typescript
import { compress } from '@aomex/compress';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    compress(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

`CompressProps`: `ctx.needCompress` can force on/off per route. Response gets `Content-Encoding`; `text/event-stream` and similar streams usually skip buffering. Default type checks follow compressible (including `application/octet-stream`)—for binary downloads on octet-stream you do not want compressed, use `filter` below or `ctx.needCompress = false`.

Typical order: access log / response time → compress → routers. Client priority when all supported: **zstd → br → gzip → deflate**.

## Raise threshold for large lists

Default skips bodies under ~1024 bytes. Exports / big lists: `threshold: '4kb'`; bare numbers are bytes.

```typescript
compress({ threshold: '4kb' }); // [!code highlight]
```

Gzip only—disable br:

```typescript
compress({
  threshold: '4kb',
  br: false, // [!code highlight]
  zstd: false,
});
```

**`filter`** on Content-Type; per-route `ctx.needCompress` overrides:

```typescript
compress({
  threshold: '2kb',
  filter: (contentType) => {
    // [!code highlight]
    return contentType.includes('json') || contentType.startsWith('text/');
  },
});
```

## Disable for SSE

Buffered compression breaks streaming—set `ctx.needCompress = false`:

```typescript
router.get('/events', {
  action: async (ctx) => {
    ctx.needCompress = false; // [!code highlight]
    ctx.send(sseStream);
  },
});
```

| Environment       | Suggestion                                  |
| ----------------- | ------------------------------------------- |
| Local direct Node | May mount to observe size                   |
| Prod Nginx / CDN  | **Edge first**; avoid double compression    |
| Edge gap          | App `compress()`; disable gateway duplicate |

::: tip
Nginx: `gzip on;` (+ Brotli modules as needed). Pick **one** layer.
:::

::: warning
Gateway + app both compress → rarely smaller, often double latency and CPU.
:::

With [ETag](/en/web/middleware/etag), verify real 304 and size after order changes.

## Next steps

- Conditional cache: [ETag](/en/web/middleware/etag)
- Precompressed static: [Serve static](/en/web/middleware/serve-static)
- Response timing: [Response time](/en/web/middleware/response-time)
