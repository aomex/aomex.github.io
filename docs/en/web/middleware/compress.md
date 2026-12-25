---
outline: deep
---

# Response compression

When an API returns a large JSON document, report, or text, you can shrink the body before it goes to the browser. That saves bandwidth, and on a slow network the result shows up sooner. The browser sends `Accept-Encoding` to say which algorithms it can unpack; the server picks one, compresses, and writes `Content-Encoding` on the response.

`compress()` from `@aomex/compress` does that. Common algorithms include gzip, Brotli (`br` in the header), zstd, and deflate. When the client supports all of them, preference is **zstd → br → gzip → deflate**.

**In production, prefer compression on Nginx or a CDN** (Nginx often uses `gzip on;`; Brotli needs an extra module). Compression costs CPU; the gateway is a better place. Mount `compress()` in the app only when you talk to Node directly, there is no reverse proxy, or the gateway cannot compress some encoding yet. Do not compress the same response in both the app and the gateway. You already have a running [Web app](/en/web/) and a route that returns JSON. `mount` is how you attach middleware to `WebApp` in order; if that is new, see [Middleware](/en/core/middleware).

In the project root:

```bash
pnpm add @aomex/compress
```

## Mount it, then check headers on a large JSON

After you confirm the edge is **not** compressing the same response, mount `compress()` in `src/web.ts`’s `mount`. The middleware waits until later routes write the body, then decides from `Accept-Encoding` whether to compress. Business code still calls `ctx.send`; the action does not need to check gzip.

```typescript
// src/web.ts
import { compress } from '@aomex/compress';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    compress(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

A useful order: access log and [Response time](/en/web/middleware/response-time) first; `compress()` near the routes so it can see the final body. Mounted **after** `routers`, the route already sent the response, compression never runs, and `Content-Encoding` never appears.

By default, a body under about 1024 bytes is not compressed. To verify, return JSON clearly larger than 1KB. Open or create `src/routers/demo.router.ts`:

```typescript
// src/routers/demo.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/demo/large', { // [!code focus:8]
  action: async (ctx) => {
    const items = Array.from({ length: 80 }, (_, i) => {
      return { id: i, name: `item-${i}`, note: 'compress-demo-padding' };
    });
    ctx.send({ items });
  },
});
```

Start the app (scaffolds usually use `pnpm start`):

```bash
curl -i -H 'Accept-Encoding: gzip' http://localhost:3000/demo/large
```

On success the response headers include:

```http
Content-Encoding: gzip
Vary: Accept-Encoding
```

`curl` does not always advertise gzip; the request above adds `Accept-Encoding`. If the client accepts no encoding, a large body is still not compressed; you still see `Vary: Accept-Encoding`. In the browser Network panel, Size for the same request is usually smaller after compression.

`compress()` lets later routes write `ctx.needCompress`: `true` means this response must try to compress, `false` means do not compress this one. Leave it unset and the middleware uses the threshold, type, and client support.

These cases are **not** compressed (no `Content-Encoding`, or the encoding you already set stays):

- No body, or a status that has no body (for example 204)
- HEAD requests
- The response already has `Content-Encoding` (for example a static file already sent a precompressed copy)
- `Cache-Control` includes `no-transform`
- Content-Type is `text/event-stream` ([SSE](/en/web/sse)). Even `ctx.needCompress = true` will not compress, so the event stream is not buffered into one chunk before it is sent

Images such as `image/png` are not compressed by default. A binary download with Content-Type `application/octet-stream` is treated as compressible by the default type check; if you do not want that, use `filter` later, or set `ctx.needCompress = false` on that route.

If Nginx / CDN already gzip or Brotli, mounting `compress()` in the app may not shrink the body further, but CPU and latency can be counted twice. Keep compression in one place.

## Do not compress small responses: `threshold`

`threshold` is “the body must be at least this large before compressing.” A tiny JSON often gets larger or saves little, and still costs CPU.

- Default: `1024`. A number, or a string without a unit, is in **bytes**. You can also write `'4kb'`, `'23kb'`, `'1mb'`.
- Exports and large lists can raise it. Lower it only after you confirm small responses are worth compressing (uncommon).
- Size is checked only for **non-stream** bodies. File streams and streams of unknown length skip this gate.
- `ctx.needCompress = true` skips this threshold.

Open `src/web.ts` and add a threshold to the `compress()` you already mounted:

```typescript
compress(), // [!code --]
compress({ // [!code ++]
  threshold: '4kb', // [!code ++]
}), // [!code ++]
```

Hit an API around 2KB: `Content-Encoding` should be absent. Set the threshold back to the default or `'1kb'`; the same request should show the compression header again.

A threshold that is too large (for example `'10mb'`) means everyday list APIs never compress. An unparsable unit may fail at startup or on the first compress; follow the type hints and write something like `'4kb'`.

## Compress only some responses: `filter`

`filter` decides from the response Content-Type whether to compress. Compression continues only when it returns `true`.

- Default: judged with [compressible](https://www.npmjs.com/package/compressible) (text, JSON, JavaScript, and similar are compressible; common images and video are not).
- Write your own function when you only want JSON, want to skip other text, or when `application/octet-stream` is treated as compressible by default but your download API should not compress.
- When `ctx.needCompress = true`, **`filter` is not asked**. `ctx.needCompress = false` skips the whole response and also does not ask `filter`.

```typescript
compress({
  threshold: '2kb',
  filter: (contentType) => { // [!code highlight]
    return contentType.includes('json') || contentType.startsWith('text/');
  },
}),
```

A large JSON API should still carry `Content-Encoding`. If a route sets the type to `application/javascript`, the function above will not compress it. If `filter` is inverted (it returns `false` for something that should compress), Network Size does not shrink, and there is no `Content-Encoding`.

## Force on or off for one route

For an exit the site-wide rule cannot cover, change **that action**. Do not rewrite the site-wide `filter` for one route.

Force compression (even below `threshold`). Open `src/routers/demo.router.ts` and add:

```typescript
router.get('/demo/small-but-compress', {
  action: async (ctx) => {
    ctx.needCompress = true; // [!code highlight]
    ctx.send({ ok: true, note: 'short body' });
  },
});
```

If autocomplete does not show `needCompress`, first confirm `compress()` is really on the global `mount`, and that you ran `WebApp.Infer` as in [app entry](/en/web/). If types are still missing, you can write:

```typescript
import type { CompressProps } from '@aomex/compress';

(ctx as typeof ctx & CompressProps).needCompress = true;
```

A download or custom stream that should not compress:

```typescript
router.get('/demo/raw', {
  action: async (ctx) => {
    ctx.needCompress = false; // [!code highlight]
    ctx.send({ items: ['still-json-but-do-not-compress'] });
  },
});
```

After `needCompress = false`, even a large body and a client that supports gzip should not show `Content-Encoding`. If you set `true` and it still does not compress, check SSE, HEAD, an encoding already on the response, or a client that did not advertise a supported algorithm.

SSE is skipped by default; you usually do not set `needCompress`. Other long-lived framed streams that you do not want buffered still belong on that route with `false`.

## Turn an algorithm off, or change compression options

`zstd`, `br`, `gzip`, and `deflate` each control one algorithm:

- Omit: enabled, with that algorithm’s defaults (Brotli quality leans fast so CPU is not maxed).
- Set `false`: disable that algorithm. If the client only accepts an algorithm you turned off, the next one it still supports is used; if none remain, the body is not compressed.
- Pass an object: options go to Node’s compression. Fields match [Node.js zlib](https://nodejs.org/api/zlib.html). When unsure, keep defaults and start by turning an algorithm off.

Turn algorithms off when the edge already does Brotli and Node should keep only gzip, or when some client has a bug with one algorithm. Tune parameters in small steps when CPU or size has a clear target. Quality set too high slows the response.

Keep only gzip; turn off Brotli and zstd:

```typescript
compress({
  threshold: '4kb',
  br: false, // [!code highlight]
  zstd: false, // [!code highlight]
}),
```

Even with `Accept-Encoding: br, gzip`, you should see `Content-Encoding: gzip`, not `br`.

To nudge gzip level (a higher number is usually smaller and slower; see Node docs for the range):

```typescript
import zlib from 'node:zlib';
import { compress } from '@aomex/compress';

compress({
  gzip: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

Brotli quality lives in `params`; check Node docs before you change it:

```typescript
import zlib from 'node:zlib';

compress({
  br: { // [!code focus:5]
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
    },
  },
}),
```

zstd and deflate use the same on/off form: `zstd: false`, `deflate: false`. An object starts from that algorithm’s defaults; then change fields from Node docs:

```typescript
compress({
  zstd: false,
  deflate: false,
}),
```

```typescript
import zlib from 'node:zlib';

compress({
  zstd: {},
  deflate: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

If you set all four algorithms to `false`, the middleware still writes `Vary: Accept-Encoding`, but `Content-Encoding` never appears. That is not the same as “compress is not mounted,” and it still does not save traffic.

## Use with ETag and static files

If [static files](/en/web/middleware/serve-static) already sent a `.gz` / `.br` from the directory, the response carries `Content-Encoding`, and app-level `compress()` skips it so the body is not compressed twice.

Stacked with [ETag](/en/web/middleware/etag), compression rewrites the body. After you change mount order, send a real request and check two things: whether `If-None-Match` still yields 304, and whether the size dropped.

Local direct-to-Node can mount `compress()`. Production with Nginx / CDN should compress at the edge; do not mount it again in the app. If the edge cannot compress yet, consider in-app compression and turn off the same module on the gateway.
