# Service layer

Move "query DB, call third parties, read/write cache" out of route actions into reusable **Service** classes; use **combineServices** to build one typed `services` bag and call the same names from Web, Console, and Cron.

Business classes extend `Service` and expose ordinary async methods; wire connections in `onInit`, release in `onDestroy` (keep those `protected`—do not expose them directly).

```typescript
import { Service } from '@aomex/common';

export default class UserService extends Service {
  private cache = new Map<number, { name: string }>();

  protected override async onInit(): Promise<void> {
    // [!code highlight]
    // Warm connections, load config…
  }

  protected override async onDestroy(): Promise<void> {
    this.cache.clear();
  }

  async findById(id: number) {
    return this.cache.get(id) ?? null;
  }
}
```

Register with a factory + `combineServices`; put **services that must connect at process start** in `eager` (Prisma / external SDKs):

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  // [!code highlight]
  {
    user: () => import('@/services/user.service'),
  },
  { eager: ['user'] },
);
```

`combineServices` **registers for shutdown on create**: on `SIGINT` / `SIGTERM` (and Console `beforeExit`), WebApp / ConsoleApp destroy **already loaded** instances and run `onDestroy`.

The bag is created (including eager) on the first `import { services } from '@/services'` from a route, command, or other module. Day-to-day code just imports it where needed—no side-effect import in the entry file.

`services` types come from `combineServices` keys and each Service’s **public methods**: `await services.user.findById(1)` gets full arg/return completion; `onInit`, `onDestroy`, and `private` fields **do not** appear on `services.user`. Synchronous Service methods are still typed as **Promise** from the outside—use `await` consistently.

::: tip
Do not `new UserService()` outside `combineServices`—on shutdown the framework cannot close those connections. Lazy-loading during shutdown throws.
:::

In routes or middleware:

```typescript
import { services } from '@/services';
import { logger } from '@/services/logger.service';

const user = await services.user.findById(1);
logger.info(`User queried ${user?.name ?? ''}`);
```

Import `{ services } from '@/services'` elsewhere—no extra module augmentation needed.

## Lazy loading and test injection

In production use `() => import('@/services/xxx.service')` to defer load and speed cold start:

```typescript
user: () => import('@/services/user.service'),
```

In tests, inject fakes with an async factory that returns the class:

```typescript
user: async () => FakeUserService,
```

::: warning
Do not write `async () => UserService` in business code. The class is already in memory with the current module, so lazy loading is fake and wastes runtime memory. Production always uses `() => import('@/services/user.service')`; the async-factory form is for tests only.
:::

`export default class XxxService` per file is simplest—the loader does not guess among multiple exports.

## eager

Services are **lazy** by default: first `await services.xxx` instantiates and runs `onInit`. Names listed in `eager` are built before `combineServices` returns—fit for “must connect when the process starts” (e.g. Prisma).

```typescript
{ eager: ['user', 'prisma'] },
```

Local smoke tests and tiny CLIs can omit eager. If A’s `onInit` calls `await services.user.xxx` while `user` is not eager, init waits until the first business call—easy to hit ordering bugs at startup.

## Lifecycle hooks

Some resources stay outside the `services` bag (module-level PrismaClient, plugin Redis stores) but still need connect-on-start / disconnect-on-shutdown. Use `registerLifecycle`: `onInit` runs immediately on register; WebApp / ConsoleApp run `onDestroy` on shutdown.

Lazy-connect adapters often use a “latch + clear on failure” pattern so the next call can retry—this helper **does not** retry for you:

```typescript
import { registerLifecycle } from '@aomex/common';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
let ready: Promise<void> | undefined;

function ensureReady() {
  ready ??= registerLifecycle({
    // [!code focus:7]
    onInit: () => prisma.$connect(),
    onDestroy: () => prisma.$disconnect(),
  }).catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}
```

One-shot connect (startup scripts, module top-level) can `await registerLifecycle({ … })` directly. The returned function **cancels registration early** (no-op after shutdown or cancel). Failed `onInit` never joins the destroy queue. Rate-limit and similar plugins use the same hooks internally—business code usually does not re-register them.

Classes already in `combineServices` keep using `onInit` / `onDestroy`; do not wrap them again with `registerLifecycle`.

## Multiple bags

Split large repos by domain with multiple `combineServices` calls—each call registers for shutdown and is destroyed when the signal arrives. Import each bag by domain:

```typescript
// src/services/billing.ts
export const billing = await combineServices({
  invoice: () => import('@/services/invoice.service'),
});

// src/services/identity.ts
export const identity = await combineServices({
  user: () => import('@/services/user.service'),
});
```

Import every bag the entry needs (so create + eager run). Class names ending in `Service` feed [`createRemember`](/en/core/cache#cache-decorator) key prefixes after stripping the suffix (UserService → User).

Cross-service calls: `import { services } from '@/services'` then `await services.other.method()`. Inside a class, `this.foo()` stays normal; only **cross-class** calls use `await services.other.foo()`.

## Next steps

- Shared `Caching` / `createRemember`: [Cache](/en/core/cache)
- Site-wide `Logger`: [Logger](/en/core/logger)
- Produce and consume topics: [Kafka](/en/core/kafka)
- Keep routes thin: [HTTP routing](/en/web/router)
- Shutdown and the `exit` event: [Web app entry · shutdown](/en/web/#shutdown)
