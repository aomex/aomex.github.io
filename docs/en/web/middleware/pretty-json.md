---
outline: deep
---

# Pretty JSON

In development, browsers show **indented JSON** instead of one long line. Off by default in production—body size grows a lot (especially mobile), and public APIs should not enlarge responses via query.

```bash
pnpm add @aomex/pretty-json
```

## Mount for development

`prettyJson()` runs **after** `await next()` and reformats JSON responses; add to `WebApp.mount`. Enable locally; production `enable: false`.

```typescript
import { prettyJson } from '@aomex/pretty-json';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:7]
    prettyJson({
      enable: process.env.NODE_ENV !== 'production', // [!code highlight]
      query: 'pretty',
    }),
    routers('./src/routers'),
  ],
});
```

Ordinary WebMiddleware; no extra ctx fields. When Content-Type stays JSON, body becomes `JSON.stringify(..., null, spaces)`; object-mode readable streams use streaming stringify. Default indent is `2` spaces; for 4 spaces:

```typescript
prettyJson({
  enable: true,
  spaces: 4, // [!code highlight]
});
```

## Production on demand: `?pretty` only

When full-site pretty is off, disable `enable` and keep the query switch—`/internal/debug/state?pretty` indents only then. Do not rely on this on public routes.

```typescript
prettyJson({
  enable: false,
  query: 'pretty', // [!code highlight]
});
```

| Environment | Suggestion |
| --- | --- |
| Local | `enable: true`, or query only |
| Production | `enable: false`; avoid public routes amplifying bodies |

Large lists with pretty can be several times compact JSON size; Postman may lag. [Compress](/en/web/middleware/compress) helps a bit but the root issue is longer body.

## Next steps

- JSON response shape: [Constrain responses](/en/web/response)
- Shrink size: [Compress](/en/web/middleware/compress)
- Dev doc UI: [Swagger UI](/en/openapi/swagger-ui)