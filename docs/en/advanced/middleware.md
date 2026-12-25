---
outline: deep
---

# Custom middleware

[Middleware](/en/core/middleware) `middleware.mixin`, `.skip()` (function or `boolean`), and `dependsOn` cover daily composition. This page is for **runtime behavior plus OpenAPI / CLI help hooks** in one middleware—change once, both update.

Order: Web doc hooks → Console help → shared logic across stages. You will finish with a trace middleware that affects Swagger.

## mixin vs web / console

| Goal | Use |
| --- | --- |
| Runtime `ctx` only, docs unchanged | `middleware.mixin` ([Middleware](/en/core/middleware)) |
| Web runtime + OpenAPI operation | `middleware.web({ fn, openapi })` |
| Console runtime + `--help` tree | `middleware.console({ fn, help })` |

`middleware.web` instances **cannot** mount on Console; reverse also false. Both needed—extract shared function, wrap twice.

## Step 1: working runtime

Goal: every request gets `traceId` readable in actions.

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{ // [!code highlight]
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID();
    await next();
  },
});
```

Generic on `middleware.web` merges into **later middleware and same-route actions** for `ctx.traceId`. Runtime without generic—TypeScript still ignores the field.

Mount and try:

```typescript
import { routers, WebApp } from '@aomex/web';
import { traceId } from '@/middleware/trace-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    traceId, // [!code highlight]
    routers('./src/routers'),
  ],
});
```

```typescript
import { logger } from '@/services/logger.service';

action: async (ctx) => {
  logger.info(`ok ${ctx.traceId}`);
  ctx.send({ ok: true });
};
```

Swagger still lacks trace until you add `openapi`.

## Step 2: OpenAPI hook

Same `middleware.web` object—add `openapi`. Generator scans routes and invokes hooks to mutate operation or document.

Common hooks (pick per types):

| Hook | When |
| --- | --- |
| `onMethod` | Params, responses, security on **this** operation |
| `postMethod` | After others—unify envelope, etc. |
| `onDocument` | Global `components.securitySchemes`, etc. |

Document response header on routes using `traceId`:

```typescript
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID();
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    await next();
  },
  openapi: { // [!code focus:14]
    onMethod(methodItem) {
      methodItem.responses ||= {};
      const ok = methodItem.responses['200'];
      if (ok && typeof ok === 'object' && 'description' in ok) {
        ok.headers ||= {};
        ok.headers['X-Trace-Id'] = {
          schema: { type: 'string', format: 'uuid' },
          description: 'Request trace ID',
        };
      }
    },
  },
});
```

Rerun [Generate OpenAPI](/en/openapi/) or open Swagger—operations with this middleware should show `X-Trace-Id`. Hook shape errors may not fail `pnpm start`; verify generated JSON.

### onDocument: whole spec

Shared auth components—`onDocument` before route scan:

```typescript
export const bearerOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    onDocument(document) {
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

### postMethod: after other injectors

Runs after route `response()`, `formatError`, etc.—default security on every operation:

```typescript
export const defaultBearerSecurity = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postMethod(methodItem) {
      if (!methodItem.security) {
        methodItem.security = [{ bearerAuth: [] }];
      }
    },
  },
});
```

Global `mount` runs `postMethod` on all scanned operations—mount on specific routers to limit scope.

::: tip
Middleware with **no runtime work** only for docs—prefer route `docs` or generator config; empty layers clutter `mount`.
:::

## Step 3: Console same pattern

CLI help contributions: `middleware.console` + `help`:

```typescript
import { middleware } from '@aomex/common';

export const withDryRunFlag = middleware.console({ // [!code highlight]
  fn: async (ctx, next) => {
    await next();
  },
  help: {
    onDocument(doc) {
      // Contribute to help tree per type hints
    },
  },
});
```

Mount on `commander.create` `mount`—symmetric to Web `openapi`.

## Step 4: shared logic

Do not duplicate UUID logic:

```typescript
import { middleware } from '@aomex/common';

const assignTraceId = (ctx: { traceId: string }) => {
  ctx.traceId = crypto.randomUUID();
};

export const webTraceId = middleware.web<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    await next();
  },
  openapi: {
    /* as above */
  },
});

export const consoleTraceId = middleware.console<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    await next();
  },
});
```

## When misconfigured

| Symptom | Likely cause |
| --- | --- |
| No `ctx.traceId` in actions | Missing Props generic on `middleware.web` / `mixin` |
| Header at runtime, not in Swagger | `fn` without `openapi`, or routes not scanned |
| Console mount of `middleware.web` type error | Wrong stage—use `middleware.console` |
| Health still blocked by auth | `.skip()`—[Middleware · skip](/en/core/middleware#using-skip-to-bypass-requests) |

## Related

- Order, `.skip()`, `dependsOn`, ctx merge: [Middleware](/en/core/middleware)
- Plugins: [Access log](/en/web/middleware/access-log), [Auth](/en/web/auth/)
- Generate docs: [Generate OpenAPI](/en/openapi/)