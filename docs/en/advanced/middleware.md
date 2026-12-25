---
outline: deep
---

# Custom middleware

[Middleware](/en/core/middleware) is a layer of functions that runs when a request comes in, and can still wrap up after business code finishes. Everyday composition with `middleware.mixin`, `.skip()`, and `dependsOn` is enough. Sometimes runtime has work to do, and generating OpenAPI or Console help also needs a line in the contract. Put both jobs in the same middleware, and one change updates both sides.

When you finish this page, every request carries a `traceId` that the action can read, and generated Swagger shows the response header `X-Trace-Id`. Mounting middleware is covered on [Middleware](/en/core/middleware). A Web project should already have `src/web.ts`.

## Separate mixin, web, and console first

| What you want | Which one |
| --- | --- |
| Only change runtime `ctx`; docs can wait | `middleware.mixin` (see [Middleware](/en/core/middleware)) |
| Web: runtime + change OpenAPI | `middleware.web({ fn, openapi })` |
| Console: runtime + change `--help` | `middleware.console({ fn, help })` |

`middleware.web` can only mount on Web. `middleware.console` can only mount on Console. When both sides need the same logic, extract a plain function first, then wrap it on each side.

`middleware.web` can also take just a function, which is the same as writing only `fn` and not changing docs.

## Give every request a traceId first

Goal: generate a `traceId` on every request, so a later action can read it.

The generic on `middleware.web<{ readonly traceId: string }>` tells TypeScript “this middleware hangs `traceId` on ctx”. After you write it, later middleware and the action on the same route get completion for that field. If you only assign and skip the generic, the value exists at runtime, but the type still treats it as missing.

Create `src/middleware/trace-id.md.ts` (middleware files conventionally use the `.md.ts` suffix, matching the scaffold):

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID(); // [!code highlight]
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
});
```

Remember to call `next()`, or the request stops at this layer. `return next()` here hands the rest of the flow on. Skip `next()`, and the request never continues.

Mount it on the app. Open `src/web.ts`, and put `traceId` in `mount`, in front of `routers(...)`:

```typescript
import { routers, WebApp } from '@aomex/web';
import { traceId } from '@/middleware/trace-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    traceId,
    routers('./src/routers'),
  ],
});
```

When a global middleware hangs a field on ctx, you also declare it in the entry file, or the action cannot complete. Scaffolded projects usually already have a similar `declare module`. If yours does not, add this at the end of `src/web.ts` (replace `app` with your instance name):

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

Any route action can now read `ctx.traceId`:

```typescript
action: async (ctx) => {
  ctx.send({ ok: true, traceId: ctx.traceId });
};
```

After the service starts:

```bash
curl -i http://localhost:3000/
```

The response headers should include `X-Trace-Id`. Swagger will not describe this header yet: runtime and docs are written separately.

If you skip the generic, `ctx.traceId` in the action has no completion. Skipping `declare module` in the entry does the same. Mounting `middleware.web` on Console is a type error; use `middleware.console` instead. When a health check is still blocked by auth, use `.skip()`; see [Middleware · Skip certain requests](/en/core/middleware#skip-certain-requests).

## Add the OpenAPI hooks

Add `openapi` on the same `middleware.web` options object. When docs generation walks routes, it calls these hooks so you can change the current operation or the whole document.

Pick hooks by scan order. You do not have to write all of them:

| Hook | When to use |
| --- | --- |
| `onDocument` | Before specific paths are scanned: write auth schemes, global `components` |
| `onPath` | When entering a path, change the path object |
| `onMethod` | Add parameters, responses, security on the current operation |
| `postMethod` | After other injections on the same operation are written, wrap up |
| `postPath` | Wrap up this path |
| `postDocument` | Wrap up the whole document |

If a hook mutates the structure wrong, the service may still start. Check the generated result. Generation steps are on [Generate OpenAPI](/en/openapi/).

When runtime sends the header but Swagger does not, you usually wrote `fn` and forgot `openapi`, or generation never saw a route that mounts this middleware.

### onMethod: change the current operation

Add a response-header description on every operation that mounts `traceId`. Replace `src/middleware/trace-id.md.ts` with:

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID();
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
  openapi: { // [!code ++]
    onMethod(methodItem) { // [!code ++]
      methodItem.responses ||= {}; // [!code ++]
      const ok = methodItem.responses['200']; // [!code ++]
      if (ok && typeof ok === 'object' && 'description' in ok) { // [!code ++]
        ok.headers ||= {}; // [!code ++]
        ok.headers['X-Trace-Id'] = { // [!code ++]
          schema: { type: 'string', format: 'uuid' }, // [!code ++]
          description: 'Request trace ID', // [!code ++]
        }; // [!code ++]
      } // [!code ++]
    }, // [!code ++]
  }, // [!code ++]
});
```

Run generation again, or open Swagger. Operations that mount this middleware and declare a 200 response should show `X-Trace-Id`. If a route never wrote `response()`, the 200 slot may not exist yet; the hook has to make sure the structure is there first.

The second argument of `onMethod` has `document`, `pathName`, `pathItem`, and `methodName`. Use them when you need to branch by path.

### onDocument: change the whole spec

Auth schemes, global `components`, and other blocks every operation shares: write them in `onDocument` before routes are scanned:

```typescript
import { middleware } from '@aomex/common';

export const bearerOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    onDocument(document) { // [!code highlight]
      document.components ||= {};
      document.components.securitySchemes = {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      };
    },
  },
});
```

Mount it on `WebApp.mount`. After generation, the document should include `bearerAuth`. Actually checking the token still needs auth middleware; see [Authentication](/en/web/auth/).

### onPath: change one path

When a whole path (every method under it) needs a note, use `onPath`:

```typescript
import { middleware } from '@aomex/common';

export const markAdminPath = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:7]
    onPath(pathItem, opts) {
      if (opts.pathName.startsWith('/admin')) {
        pathItem.summary = 'Admin API';
      }
    },
  },
});
```

### postMethod: wait until others have written

`postMethod` runs on the same operation after other injections (the route’s `response()`, error format, and so on). It fits filling in fields uniformly. For example, mark a default scheme on operations that have not written `security`:

```typescript
import { middleware } from '@aomex/common';

export const defaultBearerSecurity = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postMethod(methodItem) { // [!code highlight]
      if (!methodItem.security) {
        methodItem.security = [{ bearerAuth: [] }];
      }
    },
  },
});
```

When this is on global `mount`, every scanned operation runs it. To apply it only to some routes, mount it on those routes’ `mount` instead.

### postPath / postDocument

`postPath` runs after every method on this path is processed. The signature matches `onPath`. `postDocument` runs when the whole document wraps up. The signature matches `onDocument`. Use them when you need “wait until earlier hooks have written, then change everything together”.

```typescript
import { middleware } from '@aomex/common';

export const finishOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postDocument(document) {
      document.info.description = 'Example API';
    },
  },
});
```

If the middleware does nothing at runtime and only exists to change docs, first see whether route `docs` or generator config can hold it. An empty layer makes `mount` harder to read.

## Console: write notes into help

When a terminal command needs a note in `--help`, use `middleware.console` plus `help`. `fn` is still the runtime logic. `help` runs while the help tree is collected.

Help hooks:

| Hook | When to use |
| --- | --- |
| `onDocument` | When the whole help starts collecting |
| `onCommandItem` | Change one command’s summary and parameters |
| `postCommandItem` | Change after other injections on that command are written |
| `postDocument` | Wrap up the whole help |

On `onCommandItem`, `commandItem` can change these fields: `showInHelp`, `summary`, `description`, `parameters`. Parameter items commonly have: `name`, `alias`, `description`, `required`, `deprecated`, `type` (`'array' | 'count' | 'boolean' | 'number' | 'string'`), `defaultValue`.

Create `src/middleware/dry-run.md.ts`:

```typescript
// src/middleware/dry-run.md.ts
import { middleware } from '@aomex/common';

export const withDryRunFlag = middleware.console({
  fn: async (_ctx, next) => {
    return next();
  },
  help: { // [!code focus:14]
    onCommandItem(commandItem, opts) {
      if (opts.commandName !== 'migrate') {
        return;
      }
      commandItem.parameters ||= [];
      commandItem.parameters.push({
        name: 'dry-run',
        type: 'boolean',
        description: 'Print the steps that would run; do not change the database',
      });
    },
  },
});
```

Mount `withDryRunFlag` on the matching command or on `ConsoleApp` `mount`. The entry is on [Console app entry](/en/console/). Then run this in the project root:

```bash
pnpm aomex migrate -h
```

Help should show the `dry-run` note. Whether runtime actually recognizes this flag still has to be declared in the command’s options. The help hook only changes the docs tree. If `help` is not mounted, or `commandName` does not match the real command name, `-h` will not show the new flag.

`onDocument` can change the whole help object (keys are command names). `opts.children` / `opts.collectCommand` continue collecting child middleware; call them from the editor type hints.

## Share the same logic on both sides

When Web and Console both need to generate a `traceId`, do not copy the code twice. Extract a function, then wrap:

```typescript
import { middleware } from '@aomex/common';

const assignTraceId = (ctx: { traceId: string }) => { // [!code focus:3]
  ctx.traceId = crypto.randomUUID();
};

export const webTraceId = middleware.web<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
  openapi: {
    onMethod(methodItem) {
      methodItem.responses ||= {};
    },
  },
});

export const consoleTraceId = middleware.console<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
});
```

`onMethod` above only shows the placement. Filling in the response header still follows the full form earlier. Order, `.skip()`, `dependsOn`, and ctx merging are on [Middleware](/en/core/middleware). Ready-made plugins are on [Access log](/en/web/middleware/access-log) and [Auth entry](/en/web/auth/).
