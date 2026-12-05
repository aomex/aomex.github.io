---
outline: deep
---

# Generate OpenAPI

**Declare contracts on routes**, then scan them into OpenAPI 3.2: in memory for scripts / Swagger, or **write to disk** via Console for CI and SDKs. The generation pipeline lives in `@aomex/openapi-generator`; Swagger / Redoc are only ways to read that JSON.

Routes without mounted `query` / `body` / `response` leave the corresponding sections empty in the doc—runtime still works, but the contract is incomplete. Type narrowing for `send` / `throw`: [Constrain responses](/en/web/response).

```bash
pnpm add @aomex/openapi-generator
```

**Pass the same `WebApp` instance as production** (`app`). The generator reads its global `mount` and `envelope` so security, error bodies, and wrapping are less likely to drift from the live app.

## Mount response and docs on routes

Contracts come from declarations on routes: `query` / `body` / `params` define input schemas, `response()` documents each status code exit, and `docs` carries summary and tags. Runtime validation and type narrowing share the same source; omitted sections stay empty in `openapi.json`.

For how to group operations, default filename tags, and overrides, see [Tags](/en/openapi/tags); for Markdown in `info.description` and route-level long descriptions, see [Markdown copy](/en/openapi/markdown).

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: 'User list' },
  mount: [query({ page: rule.int().min(1).default(1) })],
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  // [!code focus:14]
  docs: { summary: 'User detail' },
  mount: [
    response({
      // [!code highlight]
      statusCode: 200,
      description: 'User found',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: 'Not found' }),
  ],
  action: async (ctx) => {
    // …
  },
});
```

## Pass app to build the Document

`generateOpenapi` expects a **`WebApp` instance**: it reads global middleware and the [response envelope](/en/web/envelope) from `app` as the single source for OpenAPI injection.

CLI, tests, and scripts `import { app }` from this module. Wrap `app.listen()` in `if (import.meta.main) { … }`: only running the file directly starts the server; Console export and other imports will not grab a port as a side effect.

```typescript
// src/web.ts
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  // [!code focus:6]
  app.on('exit', (code) => {
    process.exit(code);
  });
  app.listen(3000);
}
```

```typescript
import { writeFile } from 'node:fs/promises';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

const document = await generateOpenapi({
  // [!code focus:11]
  routers: './src/routers',
  app, // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: 'Public HTTP API; auth and pagination conventions are described under each tag.',
      termsOfService: 'https://example.com/terms',
      contact: { name: 'API support', email: 'api@example.com' },
      license: { name: 'MIT', url: 'https://opensource.org/licenses/MIT' },
    },
  },
  fix: (doc) => {
    doc.servers = [{ url: 'https://api.example.com' }];
    return;
  },
});

await writeFile('openapi.json', JSON.stringify(document, null, 2));
```

- After you mount `body` / `query` / `params` on a route, `ctx.body`, `ctx.query`, etc. in the action are already narrowed—the same as the doc schema.
- With `response({ statusCode, content })`, the second argument to `ctx.send(200, …)` must match `content`; declaring 200 but calling `send(201)` usually fails the type check.
- When you only patch one response with hand-written `openapi.onMethod`, **that generally affects generated JSON only**, not `ctx.send` narrowing—you own types in that case.

Common `response()` fields:

| Field | When to use |
| ------------- | ---------------------------------------- |
| `statusCode` | Mount once per exit (200 / 201 / 204 / 404…) |
| `content` | JSON success body; also narrows `ctx.send` |
| `contentType` | Non-default JSON: CSV, HTML, binary |
| `headers` | Document headers such as `X-Request-Id` |
| `example` | Samples for the docs site; no runtime effect |

Non-JSON example:

```typescript
response({
  statusCode: 200,
  contentType: 'text/csv', // [!code highlight]
  content: rule.string(),
  description: 'Export CSV',
});
```

When partners need fixed example values or documented response headers, set `example` / `headers` on the same `response()` (runtime unchanged—only OpenAPI):

```typescript
import { rule } from '@aomex/common';
import { response } from '@aomex/web';

response({
  statusCode: 200,
  description: 'Created; Location points to detail',
  content: { id: rule.int(), name: rule.string() },
  headers: {
    Location: rule.string(),
    'X-Request-Id': rule.string(),
  },
  example: { id: 42, name: 'Ada' },
});
```

For the few responses validators cannot express (binary streams, etc.), mount middleware with `openapi.onMethod` on that route to adjust generation only:

```typescript
import { middleware } from '@aomex/common';

export const openapiBinaryFile = middleware.web({
  // [!code focus:18]
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    onMethod(methodItem) {
      // [!code highlight]
      methodItem.responses ||= {};
      methodItem.responses['200'] = {
        description: 'File stream',
        content: {
          'application/octet-stream': {
            schema: { type: 'string', format: 'binary' },
          },
        },
      };
    },
  },
});
```

## generateOpenapi options and runtime endpoints

`generateOpenapi` reads the router directory and pulls global `mount` / `envelope` from `app`, assembling an OpenAPI Document in memory—write a file, plug into Swagger / ReDoc, or diff in CI. It **does not start HTTP** and does not narrow runtime `ctx` automatically—narrowing still comes from route `mount`.

| `generateOpenapi` option | When to use |
| ---------------------- | ----------------------------------------------------------------- |
| `routers` | Required; same glob as Web route scan |
| `app` | Same `WebApp` instance as production (carries `mount`, `envelope`) |
| `docs` | Required; `openapi` selects export version; `info` holds title, version, description, and more |
| `fix` | Add `servers`, contacts, vendor extensions; prefer route-level `response()` for single responses |

Export version is set by `docs.openapi`. Prefer `3.2.1`, or pick `3.2.0`, `3.1.2`, `3.1.1`, or `3.1.0` for downstream tool compatibility. The generator keeps the main document shape and downgrades to the target 3.1 level when needed. Omitting `docs.openapi` no longer passes the type check.

Serve the spec dynamically at runtime (custom `/openapi.json`):

```typescript
import { app } from '@/web';

router.get('/openapi.json', {
  docs: { showInOpenapi: false },
  action: async (ctx) => {
    const document = await generateOpenapi({
      // [!code highlight]
      routers: './src/routers',
      app,
      docs: {
        openapi: '3.2.1',
        info: { title: 'My API', version: '1.0.0' },
      },
    });
    ctx.send(document);
  },
});
```

Scanning on every request is costly under traffic—add caching, or use Console disk export + a static file below.

::: warning
`app` on `generateOpenapi` is **required** (types enforce it) and should be the **same configuration** as production (the same instance is simplest). Omitting it fails compile; a different `mount` / `envelope` leaves auth, `formatError`, and envelope wrapping out of sync with the live app.
:::

## Console export: `openapi()` + `pnpm aomex openapi`

When you only need the contract as a **file** without changing the HTTP process, mount `openapi({ routers, app, saveToFile, … })` on `ConsoleApp` and run `pnpm aomex openapi` (local script points at [`@aomex/console/bin`](/en/console/)—see the Console entry page). Under the hood it uses the same generation logic, as a batch write to disk.

```typescript
// src/cli.ts
import { openapi } from '@aomex/openapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { app } from '@/web';
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'en-US',
  mount: [
    openapi({
      // [!code focus:18]
      routers: './src/routers',
      app, // [!code highlight]
      saveToFile: 'openapi.json',
      docs: {
        openapi: '3.2.1',
        info: {
          title: 'My API',
          version: '1.0.0',
        },
      },
      fix: (doc) => {
        doc.servers = [{ url: 'https://api.example.com' }];
        return;
      },
    }),
    commanders('./src/commanders'),
  ],
});
```

```bash
pnpm aomex openapi
# or: node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs openapi
```

After success, the contract file appears in the current working directory (or the path you configured). `routers` / `app` / `docs` / `fix` mean the same as on `generateOpenapi`; the extra option is `saveToFile` (default `openapi.json`).

::: tip
Console export and script generation both `import` your Web module: wrap `app.listen()` with `import.meta.main` so the CLI does not start HTTP when it runs.
:::

::: warning
Align `saveToFile` with CI artifact directories, or the pipeline will not find the file and downstream SDKs keep an old contract. After route or `app` mount / envelope changes, run `pnpm aomex openapi` so the committed contract does not drift.
:::

CI archive example:

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'artifacts/openapi.json', // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
  },
});
```

| Scenario | Approach |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Archive contract on every CI build | `openapi()` + `pnpm aomex openapi` |
| Refresh file locally after route changes | Same, run manually |
| Serve latest JSON per request at runtime | Web route calling `generateOpenapi({ routers, app, docs: { openapi, info } })` (`docs.openapi` required) |
| Try endpoints during development | Start with [Choosing a docs UI](/en/openapi/choose-ui), then mount [Swagger UI](/en/openapi/swagger-ui) / [Redoc UI](/en/openapi/redoc-ui) / [Scalar UI](/en/openapi/scalar-ui) to read the on-disk file or dynamic `generateOpenapi` output |

Disk export and runtime `/openapi.json` are not the same thing: frequent online scans cost CPU; most production doc sites use disk export + static hosting or UI plugins that read the file.

Prefer maintaining responses with `response()` on routes when you can, not only hand-editing every path in `fix`. Missing `docs.summary` / tags still generates, but partners suffer when browsing the doc—for grouping and copy, see [Tags](/en/openapi/tags) · [Markdown copy](/en/openapi/markdown). The route that serves JSON usually sets `docs.showInOpenapi: false` so it does not describe itself recursively.

## Related

- [Tags](/en/openapi/tags)
- [Markdown copy](/en/openapi/markdown)
- [Constrain responses](/en/web/response)
- [Response envelope](/en/web/envelope) (with `app`, success and error branches fold into 200; statuses with `skipEnvelope` stay as declared)
- [Error format](/en/web/errors)
- [Choosing a docs UI](/en/openapi/choose-ui) · [Swagger UI](/en/openapi/swagger-ui) · [Redoc UI](/en/openapi/redoc-ui) · [Scalar UI](/en/openapi/scalar-ui)