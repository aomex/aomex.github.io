---
outline: deep
---

# Serve static

Map disk directories (frontend `dist`, `public`, downloads) to HTTP file responses; on miss, `next()` to API. Only serve intended `root`—not project root or `node_modules`.

```bash
pnpm add @aomex/serve-static
```

## Before API routes

Usually **before** business routers—try file first. `root` is required.

```typescript
import { serveStatic } from '@aomex/serve-static';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    serveStatic({ root: './public' }), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

Plain WebMiddleware—serves on hit, passes through on miss. Path traversal, `..`, NUL, dotfiles rejected in-package.

::: warning
`root: '.'` or paths covering `node_modules` risk leaks—seen misconfigured in production.
:::

Directory requests default to **`index.html`**. Change **`indexFile`** or `false` for no index:

```typescript
serveStatic({
  root: './public',
  indexFile: 'app.html', // [!code highlight]
});
```

```typescript
serveStatic({
  root: './downloads',
  indexFile: false, // [!code highlight]
});
```

Build pipeline may emit sidecar `.br` / `.gz`—**`useCompressedFile`** default `true` serves them when `Accept-Encoding` matches. Disable when edge compresses or files absent:

```typescript
serveStatic({
  root: './dist',
  useCompressedFile: false, // [!code highlight]
});
```

## Long cache for hashed chunks

Hashed JS/CSS can use long `cacheControl`; `index.html` should not use `immutable` or users keep old shells.

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    // [!code highlight]
    maxAge: 86_400_000,
    immutable: true,
  },
});
```

Default `maxAge: 0`. Revalidate HTML entries with **`noCache`**:

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    noCache: true, // [!code highlight]
  },
});
```

## URL prefix vs disk path

Gateway exposes `/assets/...` to `./dist`—`formatPath` strips prefix:

```typescript
serveStatic({
  root: './dist',
  formatPath: (pathname) => {
    // [!code highlight]
    const trimmed = pathname.replace(/^\/assets/, '');
    return trimmed || '/';
  },
});
```

## API + SPA fallback

Deep links need `index.html` after routers miss—`send` exported from same package:

```typescript
import { middleware } from '@aomex/common';
import { send, serveStatic } from '@aomex/serve-static';

mount: [
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
  middleware.web(async (ctx) => {
    const ok = await send(ctx, {
      root: './dist',
      formatPath: () => {
        // [!code highlight]
        return '/index.html';
      },
    });
    if (!ok) {
      ctx.throw(404);
    }
  }),
];
```

| Environment | Suggestion |
| ---- | ----------------------------------------------------- |
| Production | CDN/Nginx for volume; Node for fallback or intranet |
| Local | `serveStatic` to Vite `dist` |

## Next steps

- Conditional cache: [ETag](/en/web/middleware/etag)
- Compression: [Compress](/en/web/middleware/compress)
- Web entry: [App entry](/en/web/)