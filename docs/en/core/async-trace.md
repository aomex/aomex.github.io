---
outline: deep
---

# Async trace

Access logs only tell you this request took 800ms. To find **which awaits ate the time**, collect each span of this request into a tree. That is what `@aomex/async-trace` does: good for slow endpoints, and for splitting a chain of IO inside a Service. Daily CRUD does not need it by default.

If you want standard tracing across services, use [OpenTelemetry](https://opentelemetry.io/docs/) (the common industry scheme for traces and metrics). This package is lighter. It only covers the async call tree inside the current Node process, and it does not replace distributed tracing. Access logs only record total time; see [Access log](/en/web/middleware/access-log). This page splits the inner steps. If the project already has [Logger](/en/core/logger), the slow-request callback can write there.

## Install

Run from the project root. The peer is `@aomex/common`:

```bash
pnpm add @aomex/async-trace @aomex/common
```

If you checked async-trace when creating the project, the scaffold usually already installed it, and `src/middleware/trace.md.ts` already has a slow-request callback (by default it logs only above 1 second). If not, mount it from scratch below.

## Wrap the whole request

`traceMiddleware` opens a root node for every request. The first argument is the tree’s label; it shows up in the `toStack` text. The second argument is optional: a callback after the request ends, useful when you only log slow requests and hand them to the logger.

**Create** (or open the scaffold file) `src/middleware/trace.md.ts`:

```typescript
// src/middleware/trace.md.ts
import { asyncTrace, traceMiddleware } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

export const httpSlowTrace = traceMiddleware('request', (record) => {
  if (record.duration > 500) { // [!code focus:4]
    logger.warn(asyncTrace.toStack([record]));
  }
});
```

Open `src/web.ts`, put the middleware in `mount`, **before** `routers`, so the whole route sits in this tree:

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { httpSlowTrace } from '@/middleware/trace.md';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    httpSlowTrace,
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`traceMiddleware` is mixin middleware, so you can put it straight into Web `mount`; Console command mount can hang it the same way. If only one group of APIs is slow and you do not want the cost on the whole site, mount it on that [Router](/en/web/router)’s `mount`. Middleware order: [Web app](/en/web/). Hand-written middleware: [Custom middleware](/en/advanced/middleware).

After it is mounted, the request can use `ctx.asyncTrace.record` (fields follow the type hints). The root record is only produced after later work finishes, so do not treat it as having a full duration at the start of the action. If you expect `ctx.asyncTrace` without mounting the middleware, types and runtime have no root record. Either mount the middleware, or only use local `traceBlock`.

Dumping a full stack in production with no threshold has runtime cost. In the callback, log by `duration` or by sampling. The example above only logs requests over 500 milliseconds.

## How to confirm it worked

Start first:

```bash
pnpm start
```

Pick an endpoint that can be slow (or temporarily `await` a wait longer than 500ms in the action) and send a request. The terminal should print something like:

```text
request: 812ms
    loadUser: 640ms
```

If there is no slow request, this tree is not printed. A threshold that is too low floods the log; one that is too high hides the problem when you debug.

## Split hotspots in a Service

The whole request only shows total time. To see which query is slow, wrap that await in the Service with `traceBlock`. After nesting, `toStack` prints an indented structure. The first argument is the label, the second is the async function to run, and the optional third callback receives the record for this span.

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';
import { traceBlock } from '@aomex/async-trace';

export default class UserService extends Service {
  async loadUser(id: number) {
    return traceBlock('loadUser', async () => { // [!code focus:6]
      const profile = await db.profile.find(id);
      const prefs = await db.prefs.find(id);
      return { profile, prefs };
    });
  }
}
```

If you only want to handle this span’s record yourself after it finishes, pass the third callback:

```typescript
import { traceBlock } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

await traceBlock(
  'loadUser',
  async () => {
    return db.user.find(id);
  },
  (record) => {
    logger.debug(`loadUser ${record.duration}ms`); // [!code highlight]
  },
);
```

The return value of `traceBlock` is the value you `return` in the second argument. Use it the same way you would `await` that logic directly.

## Add a decorator on a class method

When a class method has several awaits, a decorator is cleaner than hand-written `traceBlock`. The method must be **async**. If you omit the label, the default looks like `ClassName.methodName`. If the class has a name with the `Service` suffix removed, that short name is used, which is easier to read on a stack.

```typescript
import { Service } from '@aomex/common';
import { traceMethod } from '@aomex/async-trace';

export default class UserService extends Service {
  @traceMethod() // [!code highlight]
  async load() {
    return [];
  }
}
```

Write the label as a fixed string:

```typescript
@traceMethod('load-user')
async load() {
  return [];
}
```

Build the label from arguments, or look at this span’s duration after the method finishes:

```typescript
import { Service } from '@aomex/common';
import { traceMethod } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

export default class UserService extends Service {
  @traceMethod( // [!code focus:8]
    (id: number) => {
      return `load-user:${id}`;
    },
    (record) => {
      logger.debug(`${record.label} ${record.duration}ms`);
    },
  )
  async load(id: number) {
    return db.user.find(id);
  }
}
```

`@traceMethod` only wraps this one method call. Later `await` of `traceBlock` / `asyncTrace.run` inside the method become its children.

## Open a child in an existing tree: run

`asyncTrace.run(label, callback)` opens a child node inside a tree that is already open. You can also use it alone when you did not mount site-wide `traceMiddleware` and only want to split one piece of logic. The callback receives the child `id`, so you can match it with `getRecord`.

```typescript
import { Router } from '@aomex/web';
import { asyncTrace } from '@aomex/async-trace';

export const router = new Router();

router.get('/report', {
  action: async (ctx) => {
    const data = await asyncTrace.run('build-report', async () => { // [!code focus:8]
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

The return value of `run` is the callback’s return value. If the callback throws, the record for this span gets `error`, and the exception continues to propagate.

## Print records as indented text: toStack

After the request ends, or in the slow-path callback, once you have the record, use `toStack` to print indented text. The first argument is the record array. The second is the number of spaces per indent level, default `4`. The third is the current depth; you usually do not pass it.

```typescript
import { asyncTrace, type AsyncTraceRecord } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

function logSlow(record: AsyncTraceRecord) {
  if (record.duration > 500) {
    logger.warn(asyncTrace.toStack([record], 2)); // [!code highlight]
  }
}
```

Default indent is 4 spaces:

```typescript
logger.warn(asyncTrace.toStack([record]));
```

A record usually has `id`, `label`, `start`, `end`, `duration` (milliseconds), `parent`, `children`, and `error`. When debugging, watching `duration` and `label` is often enough.

## Fetch a record by id: getRecord

The `run` callback receives this span’s `id`. While the tree has not been collected, `asyncTrace.getRecord(id)` returns that record. If the record you fetch is the **root**, it is removed from the internal list so records do not pile up. In daily work it is more common to use the callbacks on `traceMiddleware` / `traceBlock` / `traceMethod`, and not call `getRecord` yourself.

```typescript
import { asyncTrace } from '@aomex/async-trace';

await asyncTrace.run('once', async (id) => {
  const current = asyncTrace.getRecord(id);
  return current.label;
});
```

`asyncTrace.records` is the list of records not yet gathered into a tree. The framework tidies it at the end. Business code should not persist from it.

Access logs record total time; tracing splits the inner steps. To attach `requestId` in logs, see [Logger · withBindings](/en/core/logger#request-level-context-withbindings). This package does not replace OpenTelemetry or other distributed traces. Cross-service tracing still needs the standard scheme.
