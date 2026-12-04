---
outline: deep
---

# Scalar UI

Mount a [Scalar](https://github.com/scalar/scalar)-based API doc page: modern reading and in-page try-it-out. Same spec sources as Swagger—on-disk `openapi.json` / yaml or runtime `generateOpenapi`. Can coexist with [Swagger UI](/en/openapi/swagger-ui) / [Redoc UI](/en/openapi/redoc-ui); **do not collide on `uriPrefix`** (default `/scalar`).

Preview: [official demo](https://galaxy.scalar.com/). Spec: [Generate OpenAPI](/en/openapi/).

```bash
pnpm add @aomex/scalar-ui
```

Mount `scalarUI` on `WebApp.mount`; open `/scalar` (or your prefix).

## On-disk or dynamic generateOpenapi

**CI artifact** (common):

```typescript
import { scalarUI } from '@aomex/scalar-ui';

mount: [
  scalarUI({ openapi: './openapi.json' }), // [!code highlight]
  routers('./src/routers'),
],
```

Also `.yaml` / `.yml`. Browser `/scalar`; same prefix usually serves `openapi.json` for the page.

**Match live routes**:

```typescript
import { scalarUI } from '@aomex/scalar-ui';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

mount: [ // [!code focus:12]
  scalarUI({
    uriPrefix: '/api-docs',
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

`scalarUI` is ordinary Web middleware. `openapi` is path or function (sync/async) returning Document; pass the **same** `app` as production so security / envelope are not a second skin. With site-wide [envelope](/en/web/envelope), the doc route auto `skipEnvelope`.

## uriPrefix, enable, headTags

| Option / pattern | When |
| --- | --- |
| `openapi: './openapi.json'` / `.yaml` | After CI `pnpm aomex openapi` |
| `openapi: () => generateOpenapi(...)` | No committed spec; same `app` |
| `uriPrefix` | Default `/scalar`; prefer **random segment** |
| `enable` | Production gate or token / IP |
| `headTags` | Favicon, extra meta / link |

`/scalar`, `/swagger` defaults are scanned often. Random prefix (e.g. `/scalar-7c3e9a1f02b48d6e`) only raises cost—still use `enable` / isolation; same idea as [Swagger UI](/en/openapi/swagger-ui).

Dev-only docs—`enable` returns boolean (option is still a function):

```typescript
scalarUI({
  openapi: './openapi.json',
  enable: () => {
    return process.env.ENABLE_API_DOCS === '1';
  },
});
```

Per-request gate:

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e', // [!code highlight]
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

Favicon:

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

Avoid business API prefix clashes; three UIs need three prefixes (random segments recommended).

::: warning
Public doc UI ships your API map plus try-it-out—random prefix + `enable` / network isolation together.
:::

Dynamic `openapi` without production `app` mismatches auth / envelope at integrate time. Static mode: regenerate [Generate OpenAPI](/en/openapi/) after route edits.

Comparison: [Choose a doc UI](/en/openapi/choose-ui).

## Related

- [Choose a doc UI](/en/openapi/choose-ui)
- [Swagger UI](/en/openapi/swagger-ui) · [Redoc UI](/en/openapi/redoc-ui)
- [Generate OpenAPI](/en/openapi/)