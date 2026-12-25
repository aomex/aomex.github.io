---
outline: deep
---

# Async trace

Access logs tell you “this request took 800ms.” To see **which awaits consumed time**, build a tree per request—good for slow endpoints and splitting IO inside Services. Daily CRUD need not depend on it; for standard distributed tracing use OpenTelemetry—this package is lighter and in-app.

```bash
pnpm add @aomex/async-trace
```

## Wrap the whole request

Mount `traceMiddleware` on `WebApp.mount` (or a Router group): each request gets a root node; the second argument is a callback after the request ends—handy to log only slow paths.

```typescript
import { asyncTrace, traceMiddleware } from '@aomex/async-trace';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:8]
    traceMiddleware('request', (record) => {
      if (record.duration > 500) {
        void asyncTrace.toStack([record]);
      }
    }),
    routers('./src/routers'),
  ],
});
```

After mount, Web context merges **AsyncTraceMiddlewareProps**—use `ctx.asyncTrace.record` per types. Without middleware, `ctx.asyncTrace` exists neither at runtime nor in types; mount middleware or use local `traceBlock` only.

`traceMiddleware` is **mixin**, not `middleware.web`, but fits Web mount; Console command mount works too. For one slow API group, mount on that Router only.

::: warning
Production full stacks without thresholds cost CPU; gate by duration or sample in the callback before logging.
:::

## Split hotspots in Services

Whole-request timing hides slow DB calls—wrap awaits in `traceBlock`. Nested calls indent in `toStack` output.

```typescript
import { traceBlock } from '@aomex/async-trace';

async loadUser(id: number) {
  return traceBlock('loadUser', async () => { // [!code focus:5]
    const profile = await db.profile.find(id);
    const prefs = await db.prefs.find(id);
    return { profile, prefs };
  });
}
```

Multiple awaits in a class method: `@traceMethod` beats manual blocks; default label is like `ClassName.methodName`:

```typescript
import { traceMethod } from '@aomex/async-trace';

class UserService {
  @traceMethod() // [!code highlight]
  async load() {
    return [];
  }
}
```

`asyncTrace.run(label, callback)` opens a child under an active tree; usable without site-wide `traceMiddleware` for local profiling (callback gets child `id` for `getRecord`):

```typescript
import { asyncTrace } from '@aomex/async-trace';

router.get('/report', {
  action: async (ctx) => {
    const data = await asyncTrace.run('build-report', async () => {
      const summary = await loadSummary();
      const details = await asyncTrace.run('load-details', async () => {
        return loadDetails();
      });
      return { summary, details };
    });
    ctx.send(data);
  },
});
```

After slow-path callback with `AsyncTraceRecord[]`, `toStack` formats indented text for logs (second arg indent spaces, default `4`):

```typescript
traceMiddleware('request', (record) => {
  if (record.duration > 500) {
    void logger.warn(asyncTrace.toStack([record]));
  }
});
```

Records include label, duration, parent / children, error, etc.—often duration + label are enough.

Complements [@aomex/access-log](/en/web/middleware/access-log): access log totals, trace splits steps. Does not replace OpenTelemetry cross-service; use standard tools for that.

## Related

- Middleware order: [Web app](/en/web/), [Custom middleware](/en/advanced/middleware)
- requestId on logs: [Logger · withBindings](/en/core/logger#request-level-context-withbindings)