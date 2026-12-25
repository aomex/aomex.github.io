---
outline: deep
---

# Generate OpenAPI

[OpenAPI](https://spec.openapis.org/oas/latest.html) is a JSON (or YAML) contract that describes HTTP APIs: which paths exist, which parameters they take, and what success and failure look like. Frontends, tests, SDKs, and docs sites all read this file. aomex does not ask you to hand-write the whole spec—you declare `query` / `body` / `params` / `response` / `docs` on routes, then `@aomex/openapi-generator` scans them into OpenAPI.

The result can stay in memory for a script or a docs UI; or Console `openapi()` can **write it to disk** as `openapi.json` for CI and SDKs. A docs UI only reads this contract. How to pick one and how to hang it: [Choose a docs UI](/en/openapi/choose-ui).

First fill in contracts on routes, then export the same `app` as production, and generate `openapi.json`. Open that file; you should see the paths you just declared. Routes without mounted `query` / `body` / `response` leave those sections empty in the doc—runtime still works, but the contract is incomplete. Type narrowing for `send` / `throw`: [Constrain responses](/en/web/response).

If you do not yet have a startable Web project, go through [Quick start](/en/starting/installation) first. You need at least one route; how to write it: [Routes](/en/web/router). The project needs `src/web.ts` (or your own Web entry), and later that file will `export` a `WebApp` instance. Console write-to-disk also needs the [Console app entry](/en/console/). `package.json` usually already has `"aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"`.

## Install the generator

Run from the **project root**:

```bash
pnpm add @aomex/openapi-generator
```

Console write-to-disk needs `@aomex/console` already in the project. If you only call `generateOpenapi` from a script, you can skip the CLI for now.

## Write the contract on routes first

The contract comes from declarations on routes; the generator does not guess:

- `query` / `body` / `params`: input
- `response()`: each status-code exit
- `docs`: `summary`, `tags`, long description

How to group: [Tags](/en/openapi/tags). Markdown in `info.description` and route-level long descriptions: [Markdown copy](/en/openapi/markdown).

Open or create `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, query, response, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: 'User list' },
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({
      statusCode: 200,
      content: rule.array(rule.object({ id: rule.int(), name: rule.string() })),
    }),
  ],
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', { // [!code focus:15]
  docs: { summary: 'User detail' },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: 'User found',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: 'Not found' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

Confirm `src/web.ts` `mount` has `routers('./src/routers')`. After `pnpm start`, open [http://localhost:3000/users](http://localhost:3000/users); you should see `[]`. Runtime already works; OpenAPI still needs the next generate step.

After `body` / `query` / `params` are mounted on the route, `ctx.body` and `ctx.query` in the action are already narrowed types, from the same source as the docs schema. After `response({ statusCode, content })` is mounted, the body of `ctx.send` must match `content`. Declaring 200 but calling `send(201)` usually is a type error.

## Export WebApp, and wrap listen with import.meta.main

`generateOpenapi` wants a **`WebApp` instance** (parameter name `app`). The generator reads that instance’s global `mount` and [response envelope](/en/web/envelope). **Do not** hand a second `mount` array to the generator—two copies of config drift easily: the docs say no login, a real call returns 401.

The CLI, tests, and scripts will `import { app }`. Wrap `app.listen()` in `if (import.meta.main) { … }`: only running this file directly starts the server; Console write-to-disk importing it will not grab the port.

Open `src/web.ts`, export `app`, and wrap start:

```typescript
// src/web.ts
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({ // [!code --]
export const app = new WebApp({ // [!code ++]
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

app.on('exit', (code) => { // [!code --]
  process.exit(code); // [!code --]
}); // [!code --]
app.listen(3000); // [!code --]
if (import.meta.main) { // [!code ++]
  app.on('exit', (code) => { // [!code ++]
    process.exit(code); // [!code ++]
  }); // [!code ++]
  app.listen(3000); // [!code ++]
} // [!code ++]
```

If you omit `export const app`, the generate script’s `import { app }` fails. If you omit `import.meta.main`, running `pnpm aomex openapi` may also start HTTP and occupy the port.

If a scaffold project `listen`s directly in `src/web.ts`, still export `app` before write-to-disk, and limit listen to “this file is run directly”.

## Generate in memory with generateOpenapi

Create a script, for example `scripts/generate-openapi.ts` (create `scripts` first if missing):

```typescript
// scripts/generate-openapi.ts
import { writeFile } from 'node:fs/promises';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '../src/web';

const document = await generateOpenapi({
  routers: './src/routers',
  app, // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: 'Public HTTP API. Auth and pagination notes are on each tag.',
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

Run from the project root (the `@/` alias needs your project’s own start style; the scaffold can use the existing Node config):

```bash
node --import tsx/esm --config-file=node.config.json scripts/generate-openapi.ts
```

If the project has no `tsx`, first `pnpm add -D tsx`. On success, `openapi.json` appears at the root. Open it in an editor; you should see `"openapi": "3.2.1"`, plus `/users` and `/users/{id}`.

`generateOpenapi` **does not start HTTP**, and it does not validate routes for you. It only reads the contracts you declared.

### generateOpenapi options

Use “smallest working first, then common extras”:

**`routers`**: required. The same path Web uses to scan routes, usually `'./src/routers'`. A wrong directory leaves `paths` empty in the result.

**`app`**: required. Pass the same `WebApp` instance as production. Types reject a missing value. If you pass a different mount / envelope, auth, error bodies, and wrapping in the docs will not match the live app.

**`docs`**: required. **`docs.openapi` is required** and picks the output version. Prefer `'3.2.1'`; if a target tool is incompatible, use `'3.2.0'`, `'3.1.2'`, `'3.1.1'`, `'3.1.0'`. Omitting `docs.openapi` fails the type check. `docs.info` can be omitted; then `package.json` `name` / `version` fill title and version.

**`fix`**: rewrite the whole document at the end, for example add `servers`, contact, vendor extensions. Per-API responses belong on the route’s `response()`; do not hand-edit each one in `fix`.

`docs` can also include `tags`, `servers`, and other OpenAPI top-level fields. How `tags` work: [Tags](/en/openapi/tags).

::: warning
`generateOpenapi`’s `app` must be the **same config** as production (the same instance is simplest). Do not `new WebApp({ mount: [...] })` a slim app just to generate docs.
:::

## Fields on response() that affect the docs

Hang `response()` once per exit. Common fields:

**`statusCode`**: this exit’s status, such as 200 / 201 / 204 / 404.

```typescript
response({ statusCode: 404, description: 'Not found' });
```

**`content`**: JSON success body. It narrows `ctx.send`, and it goes into OpenAPI.

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
});
```

**`contentType`**: CSV, HTML, binary, and other non-default JSON.

```typescript
response({
  statusCode: 200,
  contentType: 'text/csv', // [!code highlight]
  content: rule.string(),
  description: 'Export CSV',
});
```

**`headers` / `example`**: docs only; they do not affect runtime. When integrators need a fixed example, or you want to mark `X-Request-Id`, write them on the same `response()`:

```typescript
import { rule } from '@aomex/common';
import { response } from '@aomex/web';

response({
  statusCode: 200,
  description: 'Created; Location points at the detail',
  content: { id: rule.int(), name: rule.string() },
  headers: { // [!code highlight]
    Location: rule.string(),
    'X-Request-Id': rule.string(),
  },
  example: { id: 42, name: 'Ada' }, // [!code highlight]
});
```

Error status codes must be declared with `response({ statusCode: 4xx/5xx })` to enter the docs. Hanging only the global [error format](/en/web/errors), without declaring 404 on the route, will not make that entry appear in generate.

## Responses a validator cannot express

For a binary stream and similar responses, you can hang middleware with `openapi.onMethod` on that route, **only changing the generated result**. It generally does not narrow `ctx.send`; you still watch runtime types yourself.

```typescript
import { middleware } from '@aomex/common';

export const openapiBinaryFile = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:13]
    onMethod(methodItem) {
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

When an exit can hang `response()`, prefer `response()`; do not send every case through this hook.

## Serve the spec dynamically at runtime

Some environments want `GET /openapi.json`. You can call the same `generateOpenapi` from a route. The route that serves JSON usually sets `docs.showInOpenapi: false`, so the docs do not describe themselves.

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { showInOpenapi: false },
  action: async (ctx) => {
    const document = await generateOpenapi({ // [!code focus:8]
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

After `pnpm start`, open [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json); you should see JSON. Every request scans routes; if traffic is high, add cache, or use Console write-to-disk + a static file below. Production docs sites usually write to disk.

## Console write-to-disk

If you do not want to change the HTTP process, and only want the contract as a file, hang `openapi({ routers, app, … })` on `ConsoleApp` `mount`, then run `pnpm aomex openapi`. The result is the same contract as generating on HTTP; this path is a batch write to disk. CLI entry: [Console app entry](/en/console/).

Open `src/cli.ts` and add `openapi(...)` to `mount`. Import `{ app }` from the Web entry, and make sure the Web entry already wrapped `listen` with `import.meta.main`.

```typescript
// src/cli.ts
import { openapi } from '@aomex/openapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { app } from '@/web';
import { logger } from '@/services/logger.service';

const cli = new ConsoleApp({
  logger,
  language: 'en-US',
  mount: [
    openapi({ // [!code focus:16]
      routers: './src/routers',
      app,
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

const code = await cli.run();
await cli.exit(code);
```

From the project root:

```bash
pnpm aomex openapi
```

Or:

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs openapi
```

On success, the contract file appears in the current working directory (or the path you configured). The terminal prints generate and validate progress. Open `openapi.json` and confirm your paths are there.

`routers` / `app` / `docs` / `fix` are the same as `generateOpenapi`. Extra options:

**`saveToFile`**: which file to write. Default `openapi.json`. A path ending in `.yaml` / `.yml` is stored as YAML. The CI artifact directory must match, or the pipeline cannot find the file and downstream SDKs keep the old contract.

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

**`commandName`**: command name, default `openapi`. Change it when it collides with an existing command.

```typescript
openapi({
  commandName: 'docs:openapi', // [!code highlight]
  routers: './src/routers',
  app,
  docs: { openapi: '3.2.1' },
});
```

After the change, run `pnpm aomex docs:openapi`.

**`fileMode`**: filesystem permissions of the written file. Usually left alone; set it when the deploy environment requires specific file permissions.

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'openapi.json',
  fileMode: 0o644, // [!code highlight]
  docs: { openapi: '3.2.1' },
});
```

Console write-to-disk and script generate both `import` your Web module. Wrap `app.listen()` with `import.meta.main`, so the CLI does not start HTTP. After you change routes or `app` mount / envelope, run `pnpm aomex openapi` again. The contract file in the repo does not update itself.

## After generate, how to view it

| What you need now | How |
| --- | --- |
| CI archives the contract on every build | `openapi()` + `pnpm aomex openapi` |
| update the file locally after route changes | same as above, run it by hand |
| serve the latest JSON per request at runtime | call `generateOpenapi({ routers, app, docs })` in a Web route |
| click around in development | first [Choose a docs UI](/en/openapi/choose-ui), then hang [Swagger](/en/openapi/swagger-ui) / [Redoc](/en/openapi/redoc-ui) / [Scalar](/en/openapi/scalar-ui) |

Write-to-disk and dynamically serving `/openapi.json` are different jobs. Scanning the whole site on every request costs CPU.

Prefer `response()` on the route whenever you can. Missing `docs.summary` / tags still generates, but integrators have a harder time reading the docs.

When the site has [response envelope](/en/web/envelope) on, pass the same `app`; generate includes the wrapped shape; status codes with `skipEnvelope` stay as-is.

Grouping and long copy: [Tags](/en/openapi/tags) · [Markdown copy](/en/openapi/markdown).
