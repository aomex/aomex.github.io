---
outline: deep
---

# Static files

The frontend build’s `dist`, `public` images on the site, and installer packages for users to download are files on disk. Static middleware maps a directory onto HTTP: the browser requests `/hello.txt`, and the middleware finds that file in the directory and sends it. When the path matches no file, it does not error; it hands the request to later API routes.

`serveStatic()` from `@aomex/serve-static` only serves the root you name. Do not point the root at the project root or `node_modules`, or source and dependencies can be downloaded. You already have a running [Web app](/en/web/). Static middleware usually sits **in front of** business routes: try files first, then fall through to the API.

If you do not yet have a directory that holds only public files, create a `public` folder in the project root. The steps below use it first.

In the project root:

```bash
pnpm add @aomex/serve-static
```

## Send one file first

Put a text file in `public`, for example write `world` in `public/hello.txt`.

Open `src/web.ts` and mount static middleware before `routers`. `root` is required and points at that directory:

```typescript
// src/web.ts
import { serveStatic } from '@aomex/serve-static';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    serveStatic({ root: './public' }), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

In the project root run `pnpm start`, then:

```bash
curl -i http://localhost:3000/hello.txt
```

On success the status is 200 and the body is `world`. Headers usually also include `Content-Type`, `Content-Length`, `Last-Modified`, and the default `Cache-Control: public, max-age=0`. Open the same URL in the browser; you should also see `world`.

Request a name that does not exist, such as `/no-such.txt`: static middleware misses, and the request goes to routes. If no route has that path either, you see the app’s 404, not a page invented by the static middleware.

Only **GET** and **HEAD** look up files. POST to `/hello.txt` skips the static layer and goes to later routes.

The middleware rejects obviously unsafe paths: `..` that would leave `root`, encoded `..`, a null byte in the path, and dotfiles in the path (such as `/.env`, `/.git/config`). Those requests are treated as a miss and continue; the file contents are not sent.

`root: '.'`, or pointing at a directory that contains `node_modules` or `.env`, puts files that should not be public on HTTP. Point `root` only at `public`, `dist`, or a dedicated download directory.

Mounted **after** `routers`, if some API already sent 404, static files may never get a turn. Static directory first, API after.

## Root directory: `root`

`root` is the starting directory on disk. The request path is joined under that directory, then the file is looked up.

- There is no default; you must write it.
- A relative path is relative to the **process current working directory** (usually the project root where you ran the start command). With `'./public'`, start from the project root.
- A wrong directory makes `/hello.txt` 404 or fall through to the API; pointing at the project root can send files that should not be downloaded.

```typescript
serveStatic({
  root: './dist',
}),
```

When the frontend build output is in `dist`, set `root` to `'./dist'`, then request `/index.html` or `/`.

## Index file when the path is a directory: `indexFile`

When the browser opens `/` or `/docs/`, the path is a folder, not a file. The middleware then appends an index file name.

- Default: `'index.html'`.
- Change it when the entry is `app.html`.
- Set `false`: do not look for an index. A directory request is a miss and goes to later routes. Download directories often use this so `index.html` is not sent by accident.

When the entry is not `index.html`:

```typescript
serveStatic({
  root: './public',
  indexFile: 'app.html',
}),
```

Then request `http://localhost:3000/`; you should see the contents of `app.html`. If the file is missing, this request is a miss.

A download directory with no index:

```typescript
serveStatic({
  root: './downloads',
  indexFile: false,
}),
```

A request to `/` should not return some HTML; it should continue to later middleware or 404.

## Nearby `.br` / `.gz`: `useCompressedFile`

Build tools sometimes write `app.js.br` and `app.js.gz` next to `app.js`. When the client says it can unpack that encoding, sending those files is cheaper on CPU than compressing in Node on the fly.

- Default: `true`.
- Lookup order: if the client accepts `br` and `.br` exists, use Brotli; else if the client accepts gzip and `.gz` exists, use the gzip file.
- Turn it off when the edge (Nginx / CDN) already compresses, or the directory has none of these sidecar files. Off, only the original file is sent, and the disk is not probed for `.br` / `.gz`.

```typescript
serveStatic({
  root: './dist',
  useCompressedFile: false,
}),
```

To verify: put `app.js` and `app.js.br` in `dist`, keep the default `true`, then:

```bash
curl -i -H 'Accept-Encoding: br' http://localhost:3000/app.js
```

When `.br` is used, the response has `Content-Encoding: br`. If only `.gz` exists and the client advertises gzip, you see `Content-Encoding: gz`. After you turn `useCompressedFile` off, the same request should return the original `app.js` without that encoding header.

When the static layer already set `Content-Encoding`, later [Compress](/en/web/middleware/compress) skips, so the body is not compressed twice.

## Cache headers: `cacheControl`

Static files are good candidates for browser cache, but the HTML entry and hashed JS need different policies. `cacheControl` writes the `Cache-Control` response header. See [MDN: Cache-Control](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control).

If you omit `cacheControl`, as long as the response does not already have this header, the default is `public, max-age=0`. If earlier middleware already wrote `Cache-Control`, the static layer does not overwrite it.

### Shared or current user only: `publicOrPrivate`

Whether the cache is shared or belongs only to the current user.

- `'public'`: browsers, CDNs, and similar may store this response.
- `'private'`: only the user’s own browser may cache; proxies should not store it. Use this for files that vary by login or by user.
- Default: `'public'`.

```typescript
serveStatic({
  root: './public',
  cacheControl: {
    publicOrPrivate: 'private', // [!code highlight]
  },
}),
```

`curl -i` and read `Cache-Control`; it should start with `private`. Public JS / CSS can keep the default `public`. Marking a user’s private export as `public` can let a CDN cache A’s file and serve it to B.

### How long to cache: `maxAge`

How long until the cache is stale. The unit is **milliseconds**. When written to the response header it is converted to seconds (`max-age`).

- Default: `0`. The browser may revalidate with the server every time.
- JS / CSS with a content hash in the name (for example `app.a1b2c3.js`) can cache for a long time. A common day is `86_400_000` milliseconds.
- Keep `index.html` at 0 or a small value. If the entry caches for a year, users still open the old shell after a release.

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    maxAge: 86_400_000, // [!code highlight]
    immutable: true,
  },
}),
```

`curl -i` should show `max-age=86400` (milliseconds converted to seconds). Putting the same long cache on `index.html` is how you get “refresh still shows the old page” after a release.

### Do not revalidate while fresh: `immutable`

Tells the browser: while the entry is fresh, even a forced refresh does not need to ask the server whether this file changed.

- Default: `false`.
- Turn it on for hashed static assets that already have a long `maxAge`.
- Do not turn it on for `index.html`. The entry file name stays the same while the content changes; marked `immutable`, users have a hard time getting the new version.

The demo above already set `immutable: true`. On success, `Cache-Control` ends with `immutable`.

### Store it, but revalidate every time: `noCache`

The name is easy to misread: this is **not** “do not cache at all.” It means “you may store a copy, but before each use you must ask the origin whether it changed.”

- Default: `false`.
- Turn it on when the HTML entry should revalidate on every visit.
- Difference from `noStore`: `noCache` still allows a stored copy; `noStore` means do not store at all.

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    noCache: true, // [!code highlight]
  },
}),
```

The response should include `no-cache`. If you meant “forbid cache” but only turned on `noCache`, the browser may still keep a copy; it will revalidate each time.

### Do not store at all: `noStore`

Ask browsers and proxies not to save any part of the request or response.

- Default: `false`.
- Turn it on for downloads with sensitive data, or one-time files.
- Combined with a long `maxAge`, the two fight: one says cache for a day, the other says do not store. Sensitive files use `noStore`; do not also set a long `maxAge`.

```typescript
serveStatic({
  root: './downloads',
  cacheControl: {
    noStore: true, // [!code highlight]
    publicOrPrivate: 'private',
  },
}),
```

`Cache-Control` should include `no-store`.

When the same directory has both `index.html` and hashed chunks, **do not** serve every file with one long, `immutable` `cacheControl`. Mount static middleware twice with different `root` values, or let later routes send the entry with a short cache. One long cache for the whole site is a common reason users stay on the old page after a release.

## URL and disk path differ: `formatPath`

A gateway or frontend sometimes requests `/assets/app.js` while the file lives at `./dist/app.js`. `formatPath` lets you rewrite the path before lookup.

- Default: no change; use the request path.
- The function receives the path string and the full `ctx`. Return the new path.
- After the rewrite, the path still cannot leave `root`. Writing `..` is also rejected.

```typescript
serveStatic({
  root: './dist',
  formatPath: (pathname) => { // [!code highlight]
    const trimmed = pathname.replace(/^\/assets/, '');
    return trimmed || '/';
  },
}),
```

A request to `/assets/app.js` should hit `dist/app.js`. A wrong prefix in `formatPath` makes every static lookup miss; the request falls through to the API, which looks like “static middleware was never mounted.”

## SPA refresh on a deep link

When the frontend route is a path such as `/users/1`, there is no file `users/1` on disk. With only `serveStatic`, refreshing a deep link falls through to the API and you get 404. Keep static middleware in front of routes for real JS / CSS; after no route matches, send `index.html` once more.

The same package also exports `send(ctx, options)`: it returns `true` if it found a file and sent it, otherwise `false`. Options match `serveStatic`.

```typescript
// src/web.ts (mount excerpt)
import { middleware } from '@aomex/common';
import { send, serveStatic } from '@aomex/serve-static';
import { routers } from '@aomex/web';

mount: [
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
  middleware.web(async (ctx) => { // [!code focus:11]
    const ok = await send(ctx, {
      root: './dist',
      formatPath: () => {
        return '/index.html';
      },
    });
    if (!ok) {
      ctx.throw(404);
    }
  }),
],
```

Confirm `dist/index.html` and the bundled JS are both present. Open `/` in the browser; you should see the frontend page. Open a frontend route such as `/users/1` and refresh; you should still get the same `index.html`, not the API’s 404 JSON. If `send` fails and you forget `ctx.throw(404)`, the request ends with an empty response.

This fallback must sit **after** `routers`, or real API paths can be stolen by `index.html`.

High-traffic production often hands static files to a CDN / Nginx; Node still fits as a fallback or on an internal network. Locally, point `serveStatic` at the build output or `public`. Conditional cache is in [ETag](/en/web/middleware/etag).
