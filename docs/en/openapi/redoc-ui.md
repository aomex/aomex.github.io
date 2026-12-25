---
outline: deep
---

# Redoc UI

[Redoc](https://redocly.com/docs/redoc) renders the OpenAPI contract as a long-form reference page: left nav, collapsible field notes, like an API handbook. It **cannot try calls on the page**. To send requests from the browser, use [Swagger UI](/en/openapi/swagger-ui), [Scalar UI](/en/openapi/scalar-ui), or your own client.

To see the UI first, open the [official demo](https://redocly.github.io/redoc/). Where the contract comes from: [Generate OpenAPI](/en/openapi/). Several UIs can share a site; path prefixes must not repeat.

After you hang `redocUI` in `src/web.ts`, open `/redoc` (or the prefix you set); the left side should show APIs grouped. If you do not yet have a startable project, go through [Quick start](/en/starting/installation) first. If you have not generated OpenAPI yet, finish [Generate OpenAPI](/en/openapi/) first. For dynamic generate, the Web entry must `export` `app`, and wrap `app.listen()` with `import.meta.main`.

## Install Redoc

Run from the **project root**:

```bash
pnpm add @aomex/redoc-ui
```

Dynamic generate also needs:

```bash
pnpm add @aomex/openapi-generator
```

## Hang Redoc and read a written file

Open `src/web.ts` and hang `redocUI` on `mount`. `openapi` can be a JSON or YAML path. Confirm that file is already at the project root.

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

Start:

```bash
pnpm start
```

Open [http://localhost:3000/redoc](http://localhost:3000/redoc). You should see the Redoc page: API groups on the left, notes on the right. There is **no** Try it out on the page. Under the same prefix you can open [http://localhost:3000/redoc/openapi.json](http://localhost:3000/redoc/openapi.json) to check the spec.

A wrong `openapi.yaml` path, or a build that did not copy the file into the run directory, means production cannot open it. When the contract is written to disk, run [Generate OpenAPI](/en/openapi/) again after route changes.

## Generate the contract at runtime

If you do not want to maintain a static file, write `openapi` as a function. `generateOpenapi` must pass the same `app` as production.

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code --]
    redocUI({ // [!code ++]
      openapi: () => { // [!code ++]
        return generateOpenapi({ // [!code ++]
          routers: './src/routers', // [!code ++]
          app, // [!code ++]
          docs: { // [!code ++]
            openapi: '3.2.1', // [!code ++]
            info: { title: 'My API', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

After `pnpm start`, open [http://localhost:3000/redoc](http://localhost:3000/redoc). If you forget to pass `app`, auth and envelope in the docs will not match the live app.

`redocUI` is ordinary Web middleware; it does not change `ctx` types on business routes. If the site has [response envelope](/en/web/envelope) on, the docs page skips the envelope.

## Share the site with Swagger, prefixes split

When product reads Redoc and engineers try calls in Swagger, both can hang on the same app and read the same file:

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { redocUI } from '@aomex/redoc-ui';

mount: [
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718', // [!code highlight]
  }),
  routers('./src/routers'),
],
```

If the two prefixes are the same, the later plugin steals the route; the earlier page fails to open or shows the wrong content.

::: warning
Redoc cannot try calls on the page. If you send a Redoc link to a colleague who needs to debug, they can only read, not click to send a request, and may think the API is broken. Give a Swagger / Scalar URL for trying calls.
:::

## Change the docs URL

The default prefix is `/redoc`. Prefer a path with a random string, to lower the chance of being scanned. A random string is not auth.

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
});
```

After the change, open the new URL. Visiting `/redoc` still cannot open this docs page.

## Whether to open the docs page

`enable` is a function; every GET asks it. Return `false` and Redoc is not rendered. You cannot write `enable: false`.

Turn the docs page off in production:

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

Gate per request:

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

## Add an icon to the docs page

```typescript
redocUI({
  openapi: './openapi.json',
  headTags: [
    {
      tag: 'link',
      props: {
        rel: 'shortcut icon',
        type: 'image/x-icon',
        href: '/favicon.ico',
      },
    },
  ],
});
```

`selfClosing` defaults to `true`. The shape matches [Scalar UI](/en/openapi/scalar-ui).

How to pick, and the three-way comparison: [Choose a docs UI](/en/openapi/choose-ui).
