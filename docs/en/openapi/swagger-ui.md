---
outline: deep
---

# Swagger UI

Serve **try-it-out** API docs on localhost or intranet. You need an OpenAPI Document (on-disk `openapi.json` or runtime `generateOpenapi`). Long-form reading: [Redoc UI](/en/openapi/redoc-ui); modern try-it-out: [Scalar UI](/en/openapi/scalar-ui). Multiple UIs can coexist—**use distinct prefixes**.

Preview: [official demo](https://petstore.swagger.io/). Spec source: [Generate OpenAPI](/en/openapi/).

```bash
pnpm add @aomex/swagger-ui
```

Mount `swaggerUI` on `WebApp.mount`; developers open `/swagger` (or your prefix) to browse and Try it out.

## On-disk file or dynamic generateOpenapi

**CI wrote the file** (common):

```typescript
import { swaggerUI } from '@aomex/swagger-ui';

mount: [
  swaggerUI({ openapi: './openapi.json' }), // [!code highlight]
  routers('./src/routers'),
],
```

Browser: `/swagger` (or `/swagger/index.html`); spec JSON is usually `openapi.json` under the same prefix.

**Stay in sync with live routes** (no static file):

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

mount: [ // [!code focus:12]
  swaggerUI({
    uriPrefix: '/docs',
    openapi: () => { // [!code highlight]
      return generateOpenapi({
        routers: './src/routers',
        app,
        docs: { openapi: '3.2.1' },
      });
    },
  }),
  routers('./src/routers'),
],
```

`swaggerUI` is a normal Web middleware in `mount`—it does not change route typing. `openapi` may be a **path string** or a function returning `Promise<Document>`; with a function pass the **same** `WebApp` (`app`) or security / envelope drift from production.

When `enable` is a function, you get request context for gating—boolean return types are checked.

## uriPrefix and production enable

| Option / pattern | When |
| --- | --- |
| `openapi: './openapi.json'` | After CI `pnpm aomex openapi` |
| `openapi: () => generateOpenapi(...)` | Skip committing spec; pass same `app` |
| `uriPrefix` | Override default `/swagger`; add a **random segment** to raise scanning cost |
| `enable` | Turn off on public internet or require token / IP allowlist |

Defaults `/swagger`, `/redoc`, `/scalar` are easy to guess. Scaffolds often use `/swagger-7c3e9a1f02b48d6e`—scanning common paths misses the page. Random prefix is **not auth**; pair with `enable`, private network, or gateway.

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
});
```

Disable Swagger site-wide (`enable` must be a function, not `enable: false`):

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => {
    return false;
  },
});
```

Production gate:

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

Mount order is flexible, but **avoid conflicting API prefixes**; with `redocUI` / `scalarUI` give each its own `uriPrefix` (random segments recommended).

::: warning
Public Swagger exposes your API map and Try it out—use random prefix + `enable` / network isolation together.
:::

Dynamic `openapi` without the same `app` as production shows “no auth” and missing envelope shapes while real calls return 401. Static mode: code-only changes without updating the file leave stale UI.

Comparison and coexistence: [Choose a doc UI](/en/openapi/choose-ui).

## Related

- [Choose a doc UI](/en/openapi/choose-ui)
- [Scalar UI](/en/openapi/scalar-ui) · [Redoc UI](/en/openapi/redoc-ui)
- [Generate OpenAPI](/en/openapi/)