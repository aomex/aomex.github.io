---
outline: deep
---

# Scalar UI

[Scalar](https://github.com/scalar/scalar) is an API docs page: the reading UI is newer, and you can try calls on the page. It reads the OpenAPI contract, from a written `openapi.json` / YAML, or from runtime `generateOpenapi`.

To see the UI first, open the [official demo](https://galaxy.scalar.com/); product notes: [Scalar docs](https://docs.scalar.com/). Where the contract comes from: [Generate OpenAPI](/en/openapi/). It can share a site with [Swagger UI](/en/openapi/swagger-ui) / [Redoc UI](/en/openapi/redoc-ui); `uriPrefix` must not collide (default `/scalar`).

After it is mounted, open `/scalar` (or the prefix you set) locally; you should see the API docs, and confirm the page can fetch the contract. If you do not yet have a startable project, go through [Quick start](/en/starting/installation) first. If you have not generated OpenAPI yet, finish [Generate OpenAPI](/en/openapi/) first. For dynamic generate, the Web entry must `export` `app`, and wrap `app.listen()` with `import.meta.main`. The scaffold hangs Scalar by default; the path often includes a random string.

## Install Scalar

Run from the **project root**:

```bash
pnpm add @aomex/scalar-ui
```

Dynamic generate also needs:

```bash
pnpm add @aomex/openapi-generator
```

## Use an already written contract

Open `src/web.ts` and hang `scalarUI` on `mount`:

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

`.yaml` / `.yml` paths also work.

Start:

```bash
pnpm start
```

Open [http://localhost:3000/scalar](http://localhost:3000/scalar). You should see the Scalar docs page, and you can try calls as the page prompts. [http://localhost:3000/scalar/openapi.json](http://localhost:3000/scalar/openapi.json) under the same prefix is the spec the page fetches.

If the file is missing or the path is wrong, the docs page will not open. If you only change code and do not write the file again, the page still shows the old contract.

## Runtime generateOpenapi

The scaffold more often skips the file and generates inside the `openapi` function. You must pass the same `app` as production:

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code --]
    scalarUI({ // [!code ++]
      uriPrefix: '/api-docs', // [!code ++]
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

After `pnpm start`, open [http://localhost:3000/api-docs](http://localhost:3000/api-docs). `generateOpenapi` must pass the same `app` as production, or auth and envelope on the page will not match the live app.

`scalarUI` is ordinary Web middleware. If the site has [response envelope](/en/web/envelope) on, the docs page skips the envelope.

## Change the docs URL

Default `/scalar` is easy to guess. Prefer a path with a random string. A random string is not auth.

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
});
```

After the change, open the new URL. When Swagger / Redoc are also on, all three prefixes must differ.

## Whether to open the docs page

`enable` must be a function; you cannot write `enable: false`. Return `false` and the docs page is not rendered.

Open only when a development flag is set:

```typescript
scalarUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.ENABLE_API_DOCS === '1';
  },
});
```

Gate per request:

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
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
scalarUI({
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

`selfClosing` defaults to `true`.

::: warning
Leaving a docs UI bare on the public internet hands out both the API map and a try-it entry. Use a hard-to-guess prefix, plus `enable` or network isolation.
:::

How to pick, and the three-way comparison: [Choose a docs UI](/en/openapi/choose-ui).
