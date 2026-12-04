---
outline: deep
---

# Redoc UI

A **long-form friendly** API reference for product and partners: sidebar nav, collapsible schemas—calmer than Swagger. Redoc **cannot try requests in-page**—use [Swagger UI](/en/openapi/swagger-ui), [Scalar UI](/en/openapi/scalar-ui), or your own client. Multiple UIs can share one host; **do not reuse route prefixes**.

Preview: [official demo](https://redocly.github.io/redoc/). Spec source: [Generate OpenAPI](/en/openapi/).

```bash
pnpm add @aomex/redoc-ui
```

Mount `redocUI`; team opens `/redoc` (default) to read the same OpenAPI (JSON or YAML path).

## Distinct prefix alongside Swagger

```typescript
import { redocUI } from '@aomex/redoc-ui';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

mount: [ // [!code focus:13]
  redocUI({
    openapi: './openapi.yaml', // [!code highlight]
    // Or like Swagger, a function:
    // openapi: () => {
    //   return generateOpenapi({
    //     routers: './src/routers',
    //     app,
    //     docs: { openapi: '3.2.1' },
    //   });
    // },
  }),
  routers('./src/routers'),
],
```

Alongside Swagger:

```typescript
mount: [
  swaggerUI({ openapi: './openapi.json', uriPrefix: '/swagger' }),
  redocUI({ openapi: './openapi.json', uriPrefix: '/redoc' }), // [!code highlight]
  routers('./src/routers'),
],
```

::: warning
Redoc **cannot try requests in-page**—do not treat it as a Swagger replacement. When coexisting, separate `uriPrefix` values and prefer **random segments** (e.g. `/redoc-7c3e9a1f02b48d6e`) to reduce drive-by discovery—see [Swagger UI](/en/openapi/swagger-ui).
:::

Like Swagger: `redocUI` is Web middleware config; it does not change business route ctx types. `openapi` is a path or async Document function; function form uses the same `generateOpenapi` options as [Generate OpenAPI](/en/openapi/).

Access control, `uriPrefix` (including random segments), `enable`, etc. follow the **same ideas** as Swagger / Scalar—see package types.

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
});
```

Hide docs in production: `enable` is a **function** (evaluated per GET); `false` falls through to business routes (not `enable: false`):

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: () => {
    return process.env.NODE_ENV !== 'production';
  },
});
```

Favicon or extra `<head>` via `headTags` (same structure as [Scalar UI](/en/openapi/scalar-ui)):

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

Comparison: [Choose a doc UI](/en/openapi/choose-ui). Wrong static path or missing build artifact → 404; after route changes with on-disk spec, rerun [Generate OpenAPI](/en/openapi/).

## Related

- [Choose a doc UI](/en/openapi/choose-ui)
- [Swagger UI](/en/openapi/swagger-ui) · [Scalar UI](/en/openapi/scalar-ui)
- [Generate OpenAPI](/en/openapi/)