# Cache

Create one shared **`Caching`** at the composition root: pick memory / file / Redis adapter; auth, abuse, OAuth, and other plugins pass the **same instance** (often option name `store`). Walk through login **session** (token → user) for issue, auth read, and logout delete.

Keep the class name `Caching`—not `Cache`—to avoid clashing with the DOM / Web Cache API global. Name the instance `cache`. Lazy connect on first use; shutdown disconnects via internal `registerLifecycle`.

`src/services/cache.service.ts` **only exports** `cache` and `remember`; session keys and business prefixes live in Services and `import { cache }` from here.

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter()); // [!code highlight]
export const remember = createRemember(cache);
```

`get` / `set` / `delete` / `getAndDelete` / `singleFlight` accept **string or `CacheKey`**. `get<T>(key)` types as `T | null`; `set` / `setIfNotExists` / `setIfExists` / `expire` TTL is **`DurationInput`**: milliseconds or readable strings (`'7 days'`, `'30m'`, `'1.5 hours'`)—below.

Pass the same instance to plugins:

```typescript
import { cache } from '@/services/cache.service';

new Abuse({ store: cache, strategies: [/* … */] });
new AuthSessionStrategy({ store: cache /* … */ });
new OAuth2Client({ store: cache /* … */ });
```

::: tip
Do not `new Caching(adapter)` inside each plugin—create once at the root and share. Second instance for memory + shared Redis, each with its own `createRemember`.
:::

## Session read/write

After login issues a token, store token → user in cache; read in auth `onLoaded`; `delete` on logout. Versioned `CacheKey` prefix—bump version to invalidate all old sessions—methods on User / Auth Services:

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';
import { cache } from '@/services/cache.service';

export default class UserService extends Service {
  protected readonly loginTokenKey = cache.key('login-token', 'v1'); // [!code highlight]

  async getLoginToken(token: string) {
    return cache.get<{ userId: number; role: number }>(
      this.loginTokenKey.key(token),
    );
  }

  async setLoginToken(
    token: string,
    session: { userId: number; role: number },
  ) {
    await cache.set(this.loginTokenKey.key(token), session, '7 days');
  }

  async deleteLoginToken(token: string) {
    return cache.delete(this.loginTokenKey.key(token));
  }
}
```

Login / auth / logout:

```typescript
// After login
const token = auth.strategy('bearer').signature('sha256', user.id);
await services.user.setLoginToken(token, {
  userId: user.id,
  role: user.role,
}); // [!code highlight]

// In auth onLoaded
const session = await services.user.getLoginToken(token);
if (!session) {
  return false;
}

// Logout
await services.user.deleteLoginToken(token);
```

## Pick an adapter

**memory**: zero deps, in-process, cleared on restart—local and tests. **Redis**: shared session and rate limits across instances. **file**: light disk persistence. Swap adapter at construction; API unchanged.

Local / tests:

```typescript
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

Production / multi-instance:

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

export const cache = new Caching(
  new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }),
);
```

File adapter (SQLite path; `timeout` lock wait ms—raise when multiple processes share file):

```typescript
import { Caching } from '@aomex/cache';
import { CacheFileAdapter } from '@aomex/cache/file';

export const cache = new Caching(
  new CacheFileAdapter({
    filename: '.cache/app.sqlite',
    timeout: 30_000,
  }),
);
```

## Keys: CacheKey

`cache.key(...)` (or `CacheKey.key(...)`) returns **`CacheKey`**, not a plain string: segments join with `:`, then `.key` / `.keyHash` / `.toHash()`. `get` / `set` accept it directly.

```typescript
cache.key('user', 1); // user:1
cache.key('user').key(1); // same
cache.key('user').keyHash(1); // user:<md5('1')>, readable prefix
cache.key('user', 1).toHash(); // <md5('user:1')>
cache.keyHash('user', 1); // full-key hash
```

| Form                                             | Result                       |
| ------------------------------------------------ | ---------------------------- |
| `cache.key('a', 1)`                              | Readable `a:1`               |
| `prefix.key(id)`                                 | Append to existing prefix    |
| `cache.key('a').keyHash(id)`                     | Hash **this** segment only   |
| `cache.key(...).toHash()` / `cache.keyHash(...)` | Full MD5, no readable prefix |

Hash long or sensitive segments; keep readable prefixes for debugging. Legacy standalone `hash()` removed—use above.

### Prefix and version

`protected readonly` prefix per Service (`login-token`), then `.key(token)`. Version in prefix (`v1` → `v2`) retires old sessions without collisions:

```typescript
protected readonly loginTokenKey = cache.key('login-token', 'v2');
```

## DurationInput

No more hand-written `60_000`. `set` / `setIfNotExists` / `setIfExists` / `expire`, and `@remember` `duration`:

- **number**: milliseconds
- **string**: number + unit, optional space—`'30m'`, `'1 hour'`, `'7 days'`

Units: `ms` / `s` / `m` / `h` / `d` / `w` / `month` (30d) / `y` (365d). Or `import { parseDuration } from '@aomex/common'`.

Optional second argument rounds milliseconds: default `false` keeps the exact value; `'ceil'` / `'floor'` / `'round'` round up, down, or to nearest integer ms. Use `'ceil'` when atomic expiry or rate-limit windows need positive integers.

```typescript
await cache.set(key, session, '7 days');
await cache.setIfNotExists(lockKey, '1', '30 seconds');
await cache.expire(key, '1 hour');

import { parseDuration } from '@aomex/common';

parseDuration('1.5ms'); // 1.5
parseDuration('1.5ms', 'ceil'); // 2
```

## exists

Boolean key presence without deserializing value—string or `CacheKey`.

```typescript
const key = loginTokenKey.key(token);
if (await cache.exists(key)) {
  // session still there—decide whether to get details
}
```

Unlike `get` (`null` + deserialize), `exists` only asks the adapter. Not a transaction guard between exists and get—use `setIfNotExists` for locks; one-shot `getAndDelete`.

::: tip
Between exists and get another client may delete the key—do not treat as strict condition. Locks/idempotency: `setIfNotExists`; consume-once: `getAndDelete`.
:::

## getAndDelete

Redis `GETDEL`-style one-shot credentials—atomic read+delete; concurrent callers: one gets value, others `null` (or default).

OAuth `state`, email codes, short download tickets—read once and invalidate.

```typescript
const ticket = await cache.getAndDelete<{ userId: number }>(
  cache.key('email-verify', code),
);
if (!ticket) {
  ctx.throw(400, 'Invalid or used verification code');
}
// ticket.userId available; key gone
```

Unlike get then delete—another reader can slip in between; optional second arg default on miss.

## setIfNotExists / setIfExists and counters

`setIfNotExists` (Redis `SET … NX`) writes only when the key **does not exist**—distributed locks, idempotent “run once”. TTL must cover worst-case task time or another worker can take the lock after expiry. `setIfExists` (Redis `SET … XX`) is the opposite: updates only when the key **already exists**; returns `false` and **never creates** a missing key—good for refreshing an existing session or challenge without resurrecting deleted or expired keys. `increment` suits OTP failure counts and fixed windows; TTL can be set on the same call, without a separate `expire`.

Lock or idempotency (TTL longer than worst task time):

```typescript
const ok = await cache.setIfNotExists(lockKey, '1', '30 seconds');
if (!ok) {
  return;
}
```

Update only when the key exists (fail if missing):

```typescript
const updated = await cache.setIfExists(sessionKey, nextPayload, '7 days');
if (!updated) {
  // key expired or deleted—do not treat as a successful refresh
  return;
}
```

OTP failure counts use `increment`. With no second argument it only changes the number, like Redis `INCR`. For a fixed window (15 minutes from the first failure), set expiry on the same call: `durationOnCreate` writes TTL only when the increment result is **1**; later increments only change the number and leave existing expiry alone. Duration can be milliseconds or `'15 minutes'`; it must resolve to a non-negative integer millisecond value—fractional ms or a negative value fails before incrementing. `durationOnCreate` and `durationOnIncrement` **cannot be passed together**.

```typescript
const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnCreate: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

To push the window forward on every failure (sliding window), use `durationOnIncrement`: each increment resets this expiry, and the increment plus that expiry happen in one store operation.

```typescript
const n = await cache.increment(key, { durationOnIncrement: '15 minutes' });
```

When **no** duration option is passed, the memory adapter **keeps existing TTL** on increment / decrement and does not clear expiry just because the number changed. `decrement` has **no** duration options—recovering quotas after a window still only changes the number:

```typescript
const quotaKey = cache.key('daily-quota', userId);
await cache.decrement(quotaKey);
```

For **multi-key commit** (transfer-style debit, sliding rate windows, attempts + lockout) use `atomic` below. A single-key increment with expiry already finishes in one `increment` call; you do not need `increment` then `expire`.

## atomic: multi-key flows

`cache.atomic(flow, keys, argv?)` runs a whole script in one round-trip: commit only on full success, roll back on throw. Works on memory / file / Redis adapters. Values are adapter **raw strings** (same as `increment`)—**not** the facade’s JSON codec; stringify / parse numbers yourself.

Declare key names, argv names, and steps with `defineAtomicFlow`; at run time pass every declared name. Example: take a lock once (`SET NX` + TTL):

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const takeLock = defineAtomicFlow({
  keys: ['lock'],
  argv: ['owner', 'ttlMs'],
  steps: (step) => [
    // [!code focus:3]
    step.setNx('lock', step.argv('owner'), step.num(step.argv('ttlMs')), 'ok'),
    step.return({ ok: step.ref('ok') }),
  ],
});

const raw = await cache.atomic(
  takeLock,
  { lock: cache.key('job-lock', jobId) },
  { owner: workerId, ttlMs: 30_000 },
);
const { ok } = JSON.parse(raw) as { ok: boolean };
if (!ok) {
  return; // someone else holds the lock
}
```

Store several fields on one key (counters, receipts, calendar-bucket metadata) with hash steps. `hSet` creates the hash if missing and keeps an existing TTL. `hGet` / `hGetDel` return `null` when the field is absent and never create a key by themselves:

```typescript
const writeField = defineAtomicFlow({
  keys: ['slot'],
  argv: ['field', 'value'],
  steps: (step) => [
    // [!code focus:4]
    step.hSet('slot', step.argv('field'), step.argv('value')),
    step.hGet('slot', step.argv('field'), 'got'),
    step.return({ got: step.ref('got') }),
  ],
});

await cache.atomic(
  writeField,
  { slot: cache.key('quota', userId) },
  { field: 'count', value: '1' },
);
```

`hGetDel` reads and deletes that field; removing the **last** field drops the whole key (same idea as Redis `HDEL`). Hash ops on a plain string key throw a type error and roll back the whole flow.

Steps also include `setNx` / `setXx`, `compareAndSet` / `compareAndDel`, `incr` / `decr`, `pttl` / `pexpire`, and sorted-set `zAdd` / `zCard` / `zRange` / `zRemRangeByScore` / `zRemRangeByRank` (sliding rate windows use these). Only declared `keys` are reachable; return values must be strings (`step.return({ … })` serializes objects).

Day-to-day you usually call packaged [rate limit](/en/web/security/rate-limit), [attempt limit](/en/web/security/attempt-limit), [period quota](/en/web/security/quota), and [abuse](/en/web/security/abuse)—they already use `atomic`. Prefer single-key `setIfNotExists` / `getAndDelete` before hand-rolling a flow.

## singleFlight

Many concurrent callers need one expensive compute (JWKS fetch) without long-term cache—first runs `factory`, others share result; **no persistent cache** after flight ends.

```typescript
async function loadJwks() {
  // [!code focus:3]
  return cache.singleFlight(cache.key('jwks'), async () => {
    return fetchJwksFromIdp();
  });
}
```

`@remember` = singleFlight + **duration** persistence; `singleFlight` = **this burst only**. ~30s lock with renewal; failures propagate; crash without result → waiters retry (bounded).

::: tip
Multi-instance: shared adapter (Redis) for cross-process singleFlight; memory only protects one process.
:::

## Cache decorator

`createRemember` → `@remember`: hit returns cached; miss runs method and stores; **one concurrent compute per key** (same ~30s placeholder as singleFlight).

Bound to a **`Caching` instance**—`createRemember(cache)`. Export from `cache.ts`, import `remember` in Services:

```typescript
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
export const remember = createRemember(cache); // [!code highlight]
```

### On business methods

Method must be **async**. String/number alone sets `duration` (`DurationInput`):

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

class ReportService extends Service {
  @remember('1 minute')
  async build(id: number) {
    return heavyCompute(id);
  }
}
```

Object form for custom `key` / `defaultValue`:

```typescript
class ReportService extends Service {
  @remember({
    // [!code focus:8]
    duration: '1 minute',
    key: (id) => {
      return `report:${id}`;
    },
    defaultValue: null,
  })
  async find(id: number) {
    return db.report.find(id);
  }
}
```

| Form                                          | Purpose                                                   |
| --------------------------------------------- | --------------------------------------------------------- |
| `@remember('1 minute')` / `@remember(60_000)` | TTL only; default key rule                                |
| `duration`                                    | Required in object form                                   |
| `key: 'fixed'`                                | One key for whole method—**plain string**, not `CacheKey` |
| `key: (...args) => string`                    | Per-args key; `this` is service instance                  |
| `defaultValue`                                | Replace outward `null` from method (default `null`)       |

### Default key rule

Without `key`:

`class or displayName` + `-` + `methodName` + `-` + `JSON.stringify(args)`

`Service` suffix stripped from displayName (`ReportService` → `Report`). Avoid non-JSON-serializable or unstable args in keys—custom `key` when needed.

### Concurrency and null

First caller `setIfNotExists` placeholder ~30s with renewal; others poll then read cache or `defaultValue`. Anti-stampede—not a business distributed lock. Ephemeral sharing only: use `singleFlight`.

Method returning `null` is **not** cached—callers see `defaultValue`. To cache “known absent”, design keys or manual `cache.set`.

Singleton config / flags—fixed string key:

```typescript
class ConfigService extends Service {
  @remember({ key: 'app:public-config', duration: '5 minutes' })
  async loadPublicConfig() {
    return fetchPublicConfigFromDb();
  }
}
```

### Multiple caches

Separate `Caching` + `createRemember` per adapter; scope is per **instance**, no `fork()`. Whichever `remember` you decorate with determines storage.

::: warning
Only **read-heavy, briefly stale** queries. No side effects (writes, SMS, inventory)—invalidate with `cache.delete` or key version bumps.
:::

## Next steps

- Registration and lifecycle: [Service layer](/en/core/service)
- OAuth `state` and `store`: [OAuth2 client](/en/web/auth/oauth2-client)
- Rate limit / attempt limit / period quota / abuse `store`: [Rate limit](/en/web/security/rate-limit) · [Attempt limit](/en/web/security/attempt-limit) · [Period quota](/en/web/security/quota) · [Abuse](/en/web/security/abuse)
- Auth sessions: [Auth](/en/web/auth/)
- Bearer tokens: [Bearer strategy](/en/web/auth/auth-bearer-strategy)
