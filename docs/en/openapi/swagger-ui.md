---
outline: deep
---

# Swagger UI

[Swagger UI](https://swagger.io/tools/swagger-ui/) is an API docs page you can open in the browser. It reads the OpenAPI contract: it lists APIs, parameters, and responses, and you can click **Try it out** to send a real request on the page. Good for localhost or intranet debugging.

To see what the UI looks like first, open the [official demo](https://petstore.swagger.io/). Where the contract comes from: [Generate OpenAPI](/en/openapi/). Long-form reading: [Redoc UI](/en/openapi/redoc-ui); another try-it UI: [Scalar UI](/en/openapi/scalar-ui). Several UIs can hang at once; path prefixes must not repeat.

After it is mounted, open `/swagger` (or the prefix you set) in the browser; you should see the API list, and confirm the page fetched the contract. If you do not yet have a startable aomex Web project, go through [Quick start](/en/starting/installation) first. If you have not generated a contract yet, finish [Generate OpenAPI](/en/openapi/) first: either `openapi.json` is on disk, or you can call `generateOpenapi` at runtime. For dynamic generate, the Web entry must `export` `app`, and wrap `app.listen()` with `import.meta.main`, so another script importing it does not start the server as a side effect.

## Install Swagger UI

Run from the **project root**:

```bash
pnpm add @aomex/swagger-ui
```

Dynamic generate also needs:

```bash
pnpm add @aomex/openapi-generator
```

## Use an already written openapi.json

This is the common path: CI runs `pnpm aomex openapi` first, then the docs page reads the file. Confirm `openapi.json` is already at the project root. If not, write it as in [Generate OpenAPI](/en/openapi/).

Open `src/web.ts`, hang `swaggerUI` on `mount`, before or after `routers(...)`. The prefix must not collide with business APIs.

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code highlight]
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

Open [http://localhost:3000/swagger](http://localhost:3000/swagger). You should see the Swagger UI page; the title comes from `info.title` in the contract, with the API list below. [http://localhost:3000/swagger/openapi.json](http://localhost:3000/swagger/openapi.json) under the same prefix is the spec the page fetches.

A wrong path, or a file not generated yet, makes the docs page fail to open. If you only changed routes and did not write the file again, the page still shows the old contract.

`openapi` can also point at `.yaml` / `.yml`.

## No file on disk: runtime generateOpenapi

If you do not want to maintain a static file, write `openapi` as a function that calls `generateOpenapi`. You must pass the **same** `app` as production, so auth and envelope match the live app.

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code --]
    swaggerUI({ // [!code ++]
      uriPrefix: '/docs', // [!code ++]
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

After `pnpm start`, open [http://localhost:3000/docs](http://localhost:3000/docs). Change a route `summary` and refresh; the title on the page should follow. If you forget to pass `app`, or you `new` a slim `WebApp`, the page may say “no auth required” while a real call returns 401.

If the site has [response envelope](/en/web/envelope) on, the docs page skips the envelope and is not wrapped as business JSON.

`swaggerUI` is ordinary Web middleware; it does not change `ctx` types on business routes.

## Change the docs URL

The default prefix is `/swagger`. That URL is easy to guess. The scaffold writes a prefix like `/swagger-7c3e9a1f02b48d6e`, so a scan of common paths is less likely to hit the docs page. A random string is **not auth**; it only raises the cost of being found. On the public internet you still need `enable` below, intranet, or a gateway.

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
});
```

After the change, open the new URL, for example [http://localhost:3000/swagger-7c3e9a1f02b48d6e](http://localhost:3000/swagger-7c3e9a1f02b48d6e). Visiting `/swagger` still 404s or falls through to another route.

When Redoc / Scalar are also on, all three prefixes must differ.

## Whether to open the docs page

`enable` is a function; every GET of the docs page asks it once. Return `true` to render the page; return `false` and the request continues, usually as a business 404. Types require a function; you cannot write `enable: false`.

Turn the whole site off:

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return false;
  },
});
```

Open only outside production:

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

In production, add a localhost or request-header gate:

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

When `enable` returns false, the browser cannot open the docs page. That is expected. Leaving Swagger bare on the public internet hands out both the API map and Try it out.

## Add an icon to the docs page

Insert tags into the docs HTML `<head>`, for example a favicon. `selfClosing` defaults to `true`.

```typescript
swaggerUI({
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

Refresh the docs page; the tab icon should switch to your `/favicon.ico`. A wrong `href` breaks the icon; the docs themselves still open.

## Use together with the other two UIs

How to pick, and how to run several at once: [Choose a docs UI](/en/openapi/choose-ui).

::: warning
On the public internet, use both a hard-to-guess `uriPrefix` and `enable` (or network isolation). Changing only the prefix does not stop someone who scans on purpose.
:::
