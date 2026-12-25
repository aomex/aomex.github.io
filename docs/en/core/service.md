# Service layer

If a route action queries the database, calls third parties, and reads or writes cache, the handler gets thicker, and Web, Console, and Cron cannot share the same logic. The **service layer (Service)** collects those business actions into a class and only exposes ordinary methods. Then `combineServices` builds a typed `services` bag, and every place calls the same names.

Next you will create `UserService`, add it to `src/services/index.ts`, then call `await services.user.findById(1)` from a route. If you already started the project with [Quick start](/en/starting/installation), `src/services/` is often already there; if not, follow the steps from an empty file. The service layer lives in `@aomex/common`; no extra package.

## Write a minimal Service first

**Create** `src/services/user.service.ts`. End the class name with `Service`, and export it with `export default`—the loader later is then simplest, and it does not have to guess which class the module exports.

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  private cache = new Map<number, { name: string }>();

  protected override async onInit(): Promise<void> {
    this.cache.set(1, { name: 'Ada' });
  }

  protected override async onDestroy(): Promise<void> {
    this.cache.clear();
  }

  async findById(id: number) {
    return this.cache.get(id) ?? null;
  }
}
```

`onInit` runs once the first time this service is used (or if you list it in `eager` later). Use it for warmup and reading config. `onDestroy` is called by `WebApp` / `ConsoleApp` when the process shuts down. Use it to clear local cache or release resources this service holds. Keep both methods `protected`; routes cannot see them. Expose business work only as ordinary methods, such as `findById`. When you call from outside, types always treat the result as a Promise, so write `await`.

If you `new UserService()` yourself and skip `combineServices`, shutdown does not manage this instance, and resources it holds can leak.

## Build one bag with combineServices

**Open** `src/services/index.ts` (create it if missing). Every value in `combineServices` must be an async factory. Production code uses lazy load:

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  user: () => import('./user.service.js'), // [!code highlight]
});
```

The `.js` in `./user.service.js` is how TypeScript / Node ESM writes it. The source file is still `user.service.ts`.

Business code does `import { services } from '@/services'` when needed. The bag is created the first time it is imported. You do not need a second “side-effect import” at the entry.

On shutdown:

- When `WebApp` receives `SIGINT` / `SIGTERM` (and the rest of shutdown), it destroys instances that **were already loaded**, runs `onDestroy`, then emits the `exit` event (it does not call `process.exit` for you). See [Web app entry · shutdown](/en/web/#shutdown).
- `ConsoleApp` does the same on explicit `await app.exit()`, and on `SIGINT` / `SIGTERM` / `beforeExit`: destroy loaded instances, run `onDestroy`, then emit `exit`, and do not call `process.exit`.

Calling a service that was never loaded after shutdown starts throws.

## Call it from a route

In the route file, import the bag. If the project already has [Logger](/en/core/logger), you can log a line too:

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { params } from '@aomex/web';
import { services } from '@/services';
import { logger } from '@/services/logger.service';

export const router = new Router();

router.get('/users/:id', {
  mount: [
    params({
      id: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id); // [!code focus:3]
    logger.info(`user queried ${user?.name ?? ''}`);
    ctx.send(user);
  },
});
```

`await services.user.findById(1)` has full parameter and return-type completion. `onInit`, `onDestroy`, and `private` fields do not appear on `services.user`. Inside the class, keep calling `this.foo()`; across classes, use `await services.other.foo()`.

## How to confirm it worked

Start from the project root:

```bash
pnpm start
```

Open `http://localhost:3000/users/1` in the browser (use your project’s `PORT`). If `onInit` wrote `{ name: 'Ada' }`, you should see something like:

```json
{ "name": "Ada" }
```

If a logger is mounted, the terminal also prints a line like “user queried Ada”. `/users/2` returns `null` when that id is not in the cache.

## Swap in a fake in tests

Production code delays load, so cold start stays lighter:

```typescript
user: () => import('./user.service.js'),
```

In tests, when you want a fake, you can write an async factory that returns the class:

```typescript
user: async () => {
  return FakeUserService;
},
```

Do not write business code as `async () => { return UserService; }`. The class is already in memory with the current module, so lazy load does nothing. Production always uses `() => import('./user.service.js')`; “return the class directly” is only for tests. The loader also refuses to take the `UserService` class itself; types block that.

## Ready as soon as the process starts: eager

By default services are lazy: the first `await services.xxx` instantiates the class and runs `onInit`. Names listed in `eager` are built before `combineServices` returns—good for business Services that must be ready as soon as the process starts.

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  {
    user: () => import('./user.service.js'),
  },
  { eager: ['user'] }, // [!code highlight]
);
```

Local trials and a tiny CLI can skip `eager`. If A’s `onInit` needs `await services.user.xxx` and `user` is not in `eager`, initialization waits until the first business call, and startup timing is easy to get wrong.

Do not put the database client in this bag. The scaffold exports it at module level (for example `export const prisma`). How to manage the connection: [Prisma](/en/orm/prisma), [Drizzle](/en/orm/drizzle), [Mongoose](/en/orm/mongoose).

## Not in the bag, but disconnect on shutdown

Some connections are not a class like `UserService`, but a client exported at module level. They should connect at start and disconnect when the process exits. Use `registerLifecycle`: `onInit` runs immediately when you call it, and `WebApp` / `ConsoleApp` run `onDestroy` on shutdown. Import it from `@aomex/common`; no extra package.

Open the scaffold-generated `src/services/prisma.service.ts`. The end of the file usually already looks like this (how the client is created: [Prisma](/en/orm/prisma)):

```typescript
// end of src/services/prisma.service.ts
import { registerLifecycle } from '@aomex/common';

await registerLifecycle({
  onInit: () => {
    return prisma.$connect();
  },
  onDestroy: () => {
    return prisma.$disconnect();
  },
});
```

Paste that block at the end of the file; `prisma` is the client this file already created. Without a database scaffold, register the same shape in your own client file.

If `onInit` fails, this registration does not take effect, and shutdown will not run `onDestroy`. If the start script itself `await registerLifecycle(...)`, the failure throws. There is no separate “unregister” method.

## Split bags by domain in a large repo

Split business work into several `combineServices` bags by domain. Import the matching bag on the business side:

```typescript
// src/services/billing.ts
import { combineServices } from '@aomex/common';

export const billing = await combineServices({
  invoice: () => import('./invoice.service.js'),
});
```

```typescript
// src/services/identity.ts
import { combineServices } from '@aomex/common';

export const identity = await combineServices({
  user: () => import('./user.service.js'),
});
```

Import every bag you will use at the entry, so bags are created at start, and services listed in `eager` are ready. When a class name ends with `Service`, helpers such as [`createRemember`](/en/core/cache#cache-decorator) use the name without that suffix for cache keys (`UserService` → `User`).

Services calling each other: inside the class `import { services } from '@/services'`, then `await services.other.method()`.

When a business method keeps doing “read cache, compute if missing, write”, use `@remember` from [Cache](/en/core/cache). How to keep routes thin: [Routes](/en/web/router).
