# Service layer

Move “query DB, call third parties, read/write cache” out of route actions into reusable **Services**; **`combineServices`** builds a typed `services` bag used the same way in Web, Console, and Cron.

Business classes extend `Service`, expose async methods; `onInit` for connect/warmup, `onDestroy` for teardown (keep both `protected`).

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

Factory + `combineServices`; put **business Services that must be ready when the process starts** in `eager`. Prisma clients use `registerLifecycle` below—do not put them in this bag:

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

`combineServices` **registers shutdown on creation**: WebApp destroys on `SIGINT` / `SIGTERM` (and at the end of shutdown), then emits `exit` (no automatic `process.exit`); ConsoleApp destroys on explicit `await app.exit()`, and on `SIGINT` / `SIGTERM` / `beforeExit`, running `onDestroy` for **loaded** instances, then likewise emits `exit` without calling `process.exit`.

First `import { services } from '@/services'` creates the bag (including eager). Import where needed—no extra side-effect import at entry.

Types come from keys and each Service’s **public methods**—`await services.user.findById(1)` is fully typed; `onInit`, `onDestroy`, private fields are not on `services.user`. Sync methods still type as **Promise** from outside—use `await`.

::: tip
Do not `new UserService()` in business code outside `combineServices`—shutdown misses it, connections may leak. Lazy load during shutdown throws.
:::

Routes or middleware:

```typescript
import { services } from '@/services';
import { logger } from '@/services/logger.service';

const user = await services.user.findById(1);
logger.info(`User loaded ${user?.name ?? ''}`);
```

`import { services } from '@/services'` elsewhere—no module augmentation required.

## Lazy load and test doubles

Production: `() => import('@/services/xxx.service')` for faster cold start:

```typescript
user: () => import('@/services/user.service'),
```

Tests: async factory returning a class:

```typescript
user: async () => FakeUserService,
```

::: warning
Do not `async () => UserService` in production—the class is already in memory, lazy load is pointless. Production: `() => import(...)`; test injection only for the async-return-class pattern.
:::

`export default class XxxService` keeps loaders simple.

## eager

Default **lazy**: first `await services.xxx` constructs and runs `onInit`. Names listed in `eager` are built before `combineServices` returns—use for business Services that must be ready when the process starts. Prisma clients stay **out** of this bag; use `registerLifecycle` below (scaffold: `import { prisma } from '@/services/prisma.service'`).

```typescript
{ eager: ['user'] },
```

Minimal local CLI may omit eager. If service A’s `onInit` needs `await services.user.xxx` and user is not eager, timing surprises at startup.

## Lifecycle hooks

Resources outside the `services` bag (module-level PrismaClient, plugin Redis) still need connect on start and disconnect on stop—`registerLifecycle`: `onInit` runs at register; `onDestroy` runs at the end of WebApp shutdown, and on ConsoleApp `exit()` / signals / `beforeExit`.

Lazy connect pattern (latch + clear on failure—no auto retry):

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

One-shot: `await registerLifecycle({ … })` returns **`onInit` promise**; failure rejects and **skips** `onDestroy` registration. `onDestroy` only on app shutdown—no unregister API; retry failed `onInit` by clearing latch. Plugins like rate-limit use the same hooks.

Classes in `combineServices` use their own `onInit` / `onDestroy`—no extra `registerLifecycle`.

## Multiple bags

Large repos: multiple `combineServices` per domain—each registers shutdown. Import per domain:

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

Import all used bags at entry (creation + eager). Classes ending in `Service` get shortened cache key names via [`createRemember`](/en/core/cache#cache-decorator) (`UserService` → `User`).

Cross-service: `import { services }` inside a class, `await services.other.method()`. `this.foo()` for same class.

## Next steps

- Shared `Caching`, `createRemember`: [Cache](/en/core/cache)
- Site `Logger`: [Logger](/en/core/logger)
- Kafka produce/consume: [Kafka](/en/core/kafka)
- Thin routes: [Route](/en/web/router)
- Shutdown and `exit`: [Web entry · shutdown](/en/web/#shutdown)
