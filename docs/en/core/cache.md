---
outline: deep
---

# Cache

Sessions after login, verification codes, and short-lived computation often need to sit for a while and then expire on their own, so the next request does not hit the database again. aomex uses one shared `Caching`: data lives in local memory, a local file, or [Redis](https://redis.io/docs/latest/) (an in-memory database several machines can share). Business code and plugins such as auth, abuse, and OAuth pass the **same instance** (the option is often named `store`).

Keep the class name `Caching`; do not rename it to `Cache`, or it clashes with the global `Cache` from TypeScript DOM / Web Cache API. The instance is usually named `cache`. If you already started the project with [Quick start](/en/starting/installation), the scaffold usually already wrote `src/services/cache.service.ts`. How to register services: [Service layer](/en/core/service).

## Install packages and create the composition-root file

Run from the project root. `@aomex/cache` already ships memory / file adapters; locally start with memory, no extra dependency:

```bash
pnpm add @aomex/cache @aomex/common
```

**Create** (the scaffold usually already has it) `src/services/cache.service.ts`. This file only exports `cache` and `remember`; login sessions and business key prefixes live in each Service, which `import { cache }` from here:

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter()); // [!code highlight]
export const remember = createRemember(cache);
```

`get` / `set` / `delete` / `getAndDelete` / `singleFlight` accept a string or a `CacheKey`. After you pass a generic, `get<T>(key)` is typed as `T | null`. Expiry is `DurationInput`: milliseconds or a readable string (`'7 days'`, `'30m'`, `'1.5 hours'`), see below.

Plugins take this instance directly:

```typescript
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

new Abuse({ store: cache, strategies: [] });
```

OAuth and session strategies also pass `store: cache`; see [OAuth2 client](/en/web/auth/oauth2-client) and [Auth entry](/en/web/auth/).

Do not `new Caching(adapter)` in each plugin. Create it once at the composition root and share it. When you need two stores (local memory + shared Redis), create a second instance, and call `createRemember` for each.

## Write and read once

In any Service or temporary script that can `import { cache }`:

```typescript
import { cache } from '@/services/cache.service';

await cache.set('hello', { ok: true }, '1 minute');
const value = await cache.get<{ ok: boolean }>('hello');
const missing = await cache.get('not-exist', { ok: false });
const deleted = await cache.delete('hello');
```

- `set` returns `true` on success. Without a third argument the key does not expire; you `delete` it yourself.
- `get` is `null` on a miss by default. The second argument is a default: `missing` above becomes `{ ok: false }`.
- `delete` returns `true` if it removed the key, `false` if the key was not there.

`set` can store strings, numbers, booleans, objects, arrays, `Map`, `Set`, `bigint`, and `Date`. On read, values come back in the shape they were written (for example `Date` stays `Date`).

## Login session: issue, auth, logout

After login issues a token, write “token → user info” into cache; auth reads it back; logout `delete`s. Use a versioned `CacheKey` prefix so a release that changes session shape can invalidate the batch in one place. Put these methods on User / Auth Services:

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

Business code (login / auth / logout) calls them in order from the route action. The snippet below assumes `user` is already loaded:

```typescript
import { auth } from '@/auth';
import { services } from '@/services';

const token = auth.strategy('bearer').signature('sha256', user.id);
await services.user.setLoginToken(token, {
  userId: user.id,
  role: user.role,
});

const session = await services.user.getLoginToken(token);
if (!session) {
  return false;
}

await services.user.deleteLoginToken(token);
```

How the Bearer strategy issues a token: [Bearer strategy](/en/web/auth/auth-bearer-strategy).

## Swap the adapter: where data lives

Business code usually only changes the adapter passed at construction; the read/write API stays the same.

### Local memory

The composition root above uses memory: no extra dependency, lives only in the current process, gone after restart. Fine for local development and unit tests. Several Node processes cannot see each other’s sessions.

### Shared Redis

[Redis](https://redis.io/docs/latest/) keeps data in a separate process, so several app instances can share the same sessions and rate-limit counters. Locally you can start one with Docker (image and port follow Redis docs):

```bash
docker run --rm -p 6379:6379 redis:7
```

Then install the adapter. `ioredis` already comes with the package; constructor options are [ioredis `RedisOptions`](https://github.com/redis/ioredis):

```bash
pnpm add @aomex/cache-redis-adapter
```

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

export const cache = new Caching(
  new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }), // [!code focus:2]
);
export const remember = createRemember(cache);
```

`getAndDelete` matches Redis `GETDEL` and needs Redis **6.2 or later**. If the connection fails, the first `get` / `set` fails; check host, port, and whether Redis is running locally.

### Single-machine file

[SQLite](https://www.sqlite.org/docs.html) is a local database embedded in the process. `@aomex/cache/file` uses it to write cache to a file, so values survive restart. Construction must get a path; `timeout` is how many milliseconds to wait for the write lock, default `5000`; raise it when several processes share the same file:

```typescript
import { Caching } from '@aomex/cache';
import { CacheFileAdapter } from '@aomex/cache/file';

export const cache = new Caching(
  new CacheFileAdapter({
    filename: '.cache/app.sqlite', // [!code focus:2]
    timeout: 30_000,
  }),
);
```

Pass `':memory:'` as `filename` to use an in-memory database, discarded when the process exits. The adapter creates the directory if it is missing.

## How keys are built: CacheKey

`cache.key(...)` (or static `CacheKey.key(...)`) returns a `CacheKey`: fragments joined with `:`, and you can keep calling `.key` / `.keyHash` / `.toHash()`. `cache.get` / `set` accept it directly.

```typescript
import { cache } from '@/services/cache.service';

cache.key('user', 1); // user:1
cache.key('user').key(1); // same as above
cache.key('user').keyHash(1); // user:<md5('1')>, prefix stays readable
cache.key('user', 1).toHash(); // <md5('user:1')>
cache.keyHash('user', 1); // same as above, hash the whole key
```

Without a `cache` instance, use `CacheKey.key('user', 1)` / `CacheKey.keyHash('user', 1)`; the result is the same.

| Call | Result |
| --- | --- |
| `cache.key('a', 1)` | readable key `a:1` |
| `prefix.key(id)` | append a fragment to an existing `CacheKey` prefix |
| `cache.key('a').keyHash(id)` | keep the prefix, hash only this argument |
| `cache.key(...).toHash()` / `cache.keyHash(...)` | MD5 of the whole key, no readable prefix |

Use a hash when a fragment is long, has odd characters, or you do not want plaintext in Redis. Everyday business keys are easier to debug with a readable prefix.

In the matching Service, gather business prefixes with `protected readonly`, then `.key(token)` / `.key(id)` in methods. Putting a version in the prefix (`v1` → `v2`) retires old sessions without colliding on names:

```typescript
protected readonly loginTokenKey = cache.key('login-token', 'v2');
```

## Duration: DurationInput

Expiry does not need a handwritten `60_000`. `set` / `setIfNotExists` / `setIfExists` / `expire`, and `@remember`’s `duration`, all accept:

- **number**: milliseconds
- **string**: number + unit, space optional—`'30m'`, `'1 hour'`, `'7 days'`

Common units: `ms` / `s` (`sec` / `second`) / `m` (`min` / `minute`) / `h` (`hr` / `hour`) / `d` (`day`) / `w` (`week`) / `month` / `y` (`year`). `month` is 30 days, `year` is 365 days. You can also `import { parseDuration } from '@aomex/common'` and convert a readable duration to milliseconds elsewhere.

The second argument is optional rounding: default `false` keeps the exact value; `'ceil'` / `'floor'` / `'round'` round up, down, or nearest to integer milliseconds. When atomic expiry or a rate-limit window only wants a positive integer, pass `'ceil'`.

```typescript
import { parseDuration } from '@aomex/common';
import { cache } from '@/services/cache.service';

await cache.set('session', { userId: 1 }, '7 days');
await cache.setIfNotExists('lock:job-1', '1', '30 seconds');
await cache.expire('session', '1 hour');

parseDuration('1.5ms'); // 1.5
parseDuration('1.5ms', 'ceil'); // 2
```

A wrong unit (for example `'7days'`) throws at call time; the key is not changed.

## exists: only whether it is there

When you only need to know if a key exists, and do not want to decode the value, use `exists`. It returns `boolean`, and still accepts a string or a `CacheKey`.

```typescript
import { cache } from '@/services/cache.service';

const loginTokenKey = cache.key('login-token', 'v1');
const key = loginTokenKey.key(token);
if (await cache.exists(key)) {
  // session still present; decide whether to get details
}
```

`get` is `null` on a miss, and it deserializes the value; `exists` only asks whether the key is still there. Good for a placeholder flag, whether a lock is still held, or probing before pulling a large object.

`exists` then `get` can race: another caller may delete or change the key between the two steps. Do not treat that pair as a strict transaction condition. For lock and idempotency, use `setIfNotExists` below; one-time consume is `getAndDelete`.

## getAndDelete: read and delete

For a one-time credential, use `getAndDelete`: fetch and delete in one step, matching Redis `GETDEL`. Two concurrent callers, only one gets the value; the other gets `null` (or the default you pass).

Common cases: OAuth `state`, email codes, short-lived download tickets—once read, they must be void, so they cannot be replayed.

```typescript
import { cache } from '@/services/cache.service';

const ticket = await cache.getAndDelete<{ userId: number }>(
  cache.key('email-verify', code),
);
if (!ticket) {
  ctx.throw(400, 'Invalid or already used code');
}
```

The optional second argument is a default, returned on a miss, for example `cache.getAndDelete(key, null)`. If you `get` then `delete`, another caller can read the same key between the two steps.

## setIfNotExists / setIfExists

`setIfNotExists` (matches Redis `SET … NX`) writes only when the key **does not exist**. Use it for a distributed lock, or “handle once” idempotency. The TTL must cover the worst-case job time, or a second worker may take the lock after expiry. Success returns `true`; if the key already exists, `false`.

```typescript
import { cache } from '@/services/cache.service';

const lockKey = cache.key('job-lock', jobId);
const ok = await cache.setIfNotExists(lockKey, '1', '30 seconds');
if (!ok) {
  return;
}
```

`setIfExists` (matches `SET … XX`) is the opposite: it updates only when the key **already exists**. If the key is missing it returns `false` and does not create one—good for refreshing an existing session / challenge, without bringing back a deleted or expired key.

```typescript
import { cache } from '@/services/cache.service';

const updated = await cache.setIfExists(sessionKey, nextPayload, '7 days');
if (!updated) {
  return;
}
```

The old name `setNX` still works; new code should always use `setIfNotExists`.

## increment: count, optionally with expiry

`increment` fits failed-code counts and fixed-window counters. Without a second argument it only changes the number, like Redis `INCR`: a missing key is treated as `0`, then incremented, and the new number is returned.

```typescript
import { cache } from '@/services/cache.service';

const n = await cache.increment(cache.key('page-hit', 'home'));
```

A fixed window (15 minutes from the first failure) writes expiry in the same call. Paste the snippet below into a route action that already has `phone`. `durationOnCreate` sets TTL only when the increment result is **1**; later increments only change the number and leave existing expiry alone. Duration can be milliseconds or `'15 minutes'`; it must resolve to a **non-negative integer number of milliseconds**. Fractional milliseconds or a negative value fail before increment, and the old value stays. `durationOnCreate` and `durationOnIncrement` **cannot both be passed**.

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnCreate: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

When each failure should push the window forward (sliding window), use `durationOnIncrement`: every increment resets this expiry, and increment plus this expiry happen in one call.

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnIncrement: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

Without expiry options, increment / decrement keep the existing TTL; changing the number does not clear expiry.

## decrement: subtract one

When the count should drop after a window (for example a daily quota slowly recovering), use `decrement`. It has no expiry option; it only changes the number. A missing key is treated as `0`, then decremented, so the result can be negative.

```typescript
import { cache } from '@/services/cache.service';

const quotaKey = cache.key('daily-quota', userId);
await cache.decrement(quotaKey);
```

## expire and ttl: change expiry, see remaining time

When a key is already written and you only want to change how long it lives, use `expire`. A missing key returns `false` and is not created.

```typescript
import { cache } from '@/services/cache.service';

const ok = await cache.expire(cache.key('login-token', 'v1').key(token), '1 hour');
```

`ttl` is remaining lifetime in **milliseconds**:

- key missing: `-2`
- key present, no expiry: `-1`
- expiry set: remaining milliseconds

```typescript
await cache.set('session', { userId: 1 }, '1 minute');
const left = await cache.ttl('session');
```

Write `increment` window expiry on `durationOnCreate` / `durationOnIncrement`; you do not need a second `expire` after increment.

## Lists: leftPush / rightPop

To push several records into a queue (newest on the left), use `leftPush`; pop the oldest from the right with `rightPop`. If the key exists but is not a list, the call fails. `leftPush` with no values returns `false`.

```typescript
import { cache } from '@/services/cache.service';

const feedKey = cache.key('user-feed', userId);
await cache.leftPush(feedKey, { id: 2, title: 'Second' });
await cache.leftPush(feedKey, { id: 3, title: 'Third' }, { id: 4, title: 'Fourth' });
const oldest = await cache.rightPop<{ id: number; title: string }>(feedKey);
```

On an empty list, `rightPop` is `null`.

## deleteAll: clear every key in the current adapter

Test teardown, or local “drop all cache”, uses `deleteAll`. The Redis adapter clears the current database (or only keys with `keyPrefix` if that is set). Be careful in production: it also clears sessions and rate-limit counters.

```typescript
import { cache } from '@/services/cache.service';

await cache.deleteAll();
```

## atomic: commit several keys once

`cache.atomic(flow, keys, argv?)` runs a whole sequence in one round trip: the sequence commits only if every step succeeds; a throw in the middle voids this write. memory / file / Redis adapters all support it. Reads and writes use the **raw strings** in storage (same as `increment`), not the JSON encode/decode of `get` / `set`—convert numbers with `String` / `Number` yourself.

Declare key names, argument names, and steps with `defineAtomicFlow` first. At run time, `keys` / `argv` must include every declared name. Numbers in arguments become decimal strings.

One-shot lock (write only if the key is missing, with expiry):

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const takeLock = defineAtomicFlow({
  keys: ['lock'],
  argv: ['owner', 'ttlMs'],
  steps: (step) => {
    return [
      step.setNx('lock', step.argv('owner'), step.num(step.argv('ttlMs')), 'ok'), // [!code focus:2]
      step.return({ ok: step.ref('ok') }),
    ];
  },
});

const raw = await cache.atomic(
  takeLock,
  { lock: cache.key('job-lock', jobId) },
  { owner: workerId, ttlMs: 30_000 },
);
const { ok } = JSON.parse(raw) as { ok: boolean };
if (!ok) {
  return;
}
```

`step.return` must give a string, or an object (the framework serializes it to a JSON string). The example above uses an object, so the business side `JSON.parse`s it.

To store several fields on one key (count, credential), use hash steps. `hSet` creates the hash if the key is missing; an existing key’s TTL stays. `hGet` / `hGetDel` are `null` when the field is missing, and they do not create a key from nothing. `hGetDel` takes the field and deletes it; deleting the last field removes the whole key. Hash read/write on a key that already holds a plain string throws a type error and fails the whole flow.

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const writeField = defineAtomicFlow({
  keys: ['slot'],
  argv: ['field', 'value'],
  steps: (step) => {
    return [
      step.hSet('slot', step.argv('field'), step.argv('value')), // [!code focus:3]
      step.hGet('slot', step.argv('field'), 'got'),
      step.return({ got: step.ref('got') }),
    ];
  },
});

await cache.atomic(
  writeField,
  { slot: cache.key('quota', userId) },
  { field: 'count', value: '1' },
);
```

A sliding rate-limit window often uses a sorted set: drop members outside the window, write the current request, then count what remains. The left edge of the window is `step.sub`: current time minus the window in milliseconds.

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const hitWindow = defineAtomicFlow({
  keys: ['hits'],
  argv: ['now', 'windowMs', 'member'],
  steps: (step) => {
    return [
      step.zRemRangeByScore( // [!code focus:9]
        'hits',
        0,
        step.sub(step.num(step.argv('now')), step.num(step.argv('windowMs'))),
        'dropped',
      ),
      step.zAdd('hits', step.num(step.argv('now')), step.argv('member'), 'added'),
      step.zCard('hits', 'count'),
      step.return({ count: step.ref('count') }),
    ];
  },
});
```

Write only if the key is missing with `setNx` above. Update only if the key **already exists**, without reviving an expired key, with `setXx`. Read the current value with `get`; overwrite with `set` (the third argument is expiry in milliseconds, and it replaces existing TTL):

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const refreshIfPresent = defineAtomicFlow({
  keys: ['session'],
  argv: ['payload'],
  steps: (step) => {
    return [
      step.get('session', 'before'), // [!code focus:3]
      step.setXx('session', step.argv('payload'), 60_000, 'ok'),
      step.return({ before: step.ref('before'), ok: step.ref('ok') }),
    ];
  },
});

await cache.atomic(
  refreshIfPresent,
  { session: cache.key('login-token', token) },
  { payload: '{"userId":1}' },
);
```

To overwrite whether or not the key exists, replace `setXx` above with `step.set('session', step.argv('payload'), 60_000)`. The third argument is still milliseconds and replaces existing TTL.

Take and delete with `getDel`; delete a key with `del`. Count up / down with `incr` / `decr`; remaining milliseconds with `pttl` (missing `-2`, no expiry `-1`); reset expiry with `pexpire`. Add and subtract numbers with `step.add` / `step.sub` (the sliding-window example already uses `sub`):

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const bumpAndReadTtl = defineAtomicFlow({
  keys: ['count'],
  steps: (step) => {
    return [
      step.incr('count', 'n'), // [!code focus:4]
      step.pexpire('count', 60_000, 'expired'),
      step.pttl('count', 'left'),
      step.return({ n: step.ref('n'), left: step.ref('left') }),
    ];
  },
});
```

Change or delete only when the current value equals the expected value (optimistic lock) with `compareAndSet` / `compareAndDel`. Comparison uses the canonical string: `null` matches only a missing key; number `1` matches only `"1"`.

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const swapOwner = defineAtomicFlow({
  keys: ['lock'],
  argv: ['expect', 'next'],
  steps: (step) => {
    return [
      step.compareAndSet('lock', step.argv('expect'), step.argv('next'), 30_000, 'ok'), // [!code focus:2]
      step.return({ ok: step.ref('ok') }),
    ];
  },
});
```

Delete only when equal with `compareAndDel`. Take and delete the whole key with `getDel`; decrement with `decr`:

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const releaseLock = defineAtomicFlow({
  keys: ['lock', 'ticket', 'quota'],
  argv: ['expect'],
  steps: (step) => {
    return [
      step.compareAndDel('lock', step.argv('expect'), 'released'), // [!code focus:4]
      step.getDel('ticket', 'taken'),
      step.decr('quota', 'left'),
      step.return({ released: step.ref('released'), taken: step.ref('taken') }),
    ];
  },
});
```

Take a hash field with `hGetDel`. Drop the oldest members of a sorted set by rank with `zRemRangeByRank`; `zRange` returns only the **first** member in the range (empty is `null`), not the whole list:

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const takeHashAndTrim = defineAtomicFlow({
  keys: ['slot', 'hits'],
  argv: ['field'],
  steps: (step) => {
    return [
      step.hGetDel('slot', step.argv('field'), 'taken'), // [!code focus:4]
      step.zRemRangeByRank('hits', 0, 0, 'trimmed'),
      step.zRange('hits', 0, 0, 'first'),
      step.return({ taken: step.ref('taken'), first: step.ref('first') }),
    ];
  },
});
```

Branch with `when`: the second part is steps that run when the condition holds; an optional third part runs when it does not. Local variables use `assign`. Other comparisons: `ne` / `gt` / `lt` / `gte` / `lte` / `and` / `or`. Literals can use `step.lit`.

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const firstHit = defineAtomicFlow({
  keys: ['count'],
  steps: (step) => {
    return [
      step.incr('count', 'n'),
      step.assign('one', step.lit(1)),
      step.when( // [!code focus:5]
        step.eq(step.ref('n'), step.ref('one')),
        [step.return({ first: true })],
        [step.return({ first: false })],
      ),
    ];
  },
});
```

Delete a whole key with `step.del('tmp')`. If the flow has no `argv`, `cache.atomic` only needs `flow` and `keys`. If `keys` / `argv` omit a declared name, the call throws immediately.

In business work it is more common to use the already wrapped [Rate limit](/en/web/security/rate-limit), [Attempt limit](/en/web/security/attempt-limit), [Quota](/en/web/security/quota), and [Abuse](/en/web/security/abuse)—they already use `atomic` inside. Before you assemble a flow yourself, first check whether single-key `setIfNotExists` / `getAndDelete` is enough.

## singleFlight: concurrent callers run once

When many callers on the same key need to compute a result now (fetch JWKS, hit an expensive API), and you do not want to keep that result in cache for a long time, use `singleFlight`: the first caller runs `factory`; the rest wait for the shared result. After this burst ends, nothing stays in long-term cache; the next call computes again.

```typescript
import { cache } from '@/services/cache.service';

async function loadJwks() {
  return cache.singleFlight(cache.key('jwks'), async () => { // [!code focus:4]
    return fetchJwksFromIdp();
  });
}
```

`@remember` is single-flight plus a long-term cache write by `duration`; `singleFlight` only shares this burst, then disperses when the compute is done. The lock is held about 30 seconds and is renewed while running. On failure, waiters receive the same error. If the runner crashes without writing a result, waiters compete again (with a round limit).

Across instances, the key must live on a shared adapter (such as Redis) for single-flight to work across processes; local memory only covers the current process.

## Cache decorator

Writing “get first → compute if missing → set” in every business method is noisy, and concurrent hits on the same key still compute many times. `createRemember` builds a method decorator `@remember`: a hit returns immediately; a miss runs the original method and writes. Concurrent callers on the same key let one run; the rest wait for the result (placeholder about 30 seconds, renewed while running).

The decorator is bound to a concrete `Caching` instance—`createRemember(cache)`. You cannot pass an adapter or a class constructor. `src/services/cache.service.ts` at the start of this page already exports `remember`; business Services just import it.

### Hang it on a business method

The method must be **async** (returns a Promise). A duration alone means how long to cache (`DurationInput`):

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

export default class ReportService extends Service {
  @remember('1 minute')
  async build(id: number) {
    return heavyCompute(id);
  }
}
```

When you want a custom key or a default, pass an object. `duration` is still expiry after write:

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

export default class ReportService extends Service {
  @remember({
    duration: '1 minute', // [!code focus:6]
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

| Call | What it does |
| --- | --- |
| `@remember('1 minute')` / `@remember(60_000)` | set expiry only; key uses the default rule |
| `duration` | required in the object form; how long to cache |
| `key: 'a-fixed-string'` | the whole method shares one key (no args, one site-wide result); must be a plain string, not a `CacheKey` instance |
| `key: (...args) => string` | build the key from arguments; `this` is still the business instance |
| `defaultValue` | when the original method returns `null`, callers see this value instead (default is still `null`) |

### How the default key is built

When `key` is omitted, the framework uses:

`class name or displayName` + `-` + `method name` + `-` + `JSON.stringify(args)`

If the class extends `Service` and the name ends with `Service`, the suffix is stripped (`ReportService` → `Report`) so keys are not a long suffix. Arguments go into JSON; do not pass values that cannot serialize or that jitter (`Date`, circular refs, a new object literal every time), or the key will not match and cache is useless. When arguments are many or messy, write `key` yourself.

### Concurrency and empty results

When the same key is hit, the first caller takes a placeholder and runs the original method; others wait until the placeholder is gone, then read cache (or get `defaultValue`). This is to avoid cache stampede; do not use it as a general distributed lock. If you only want this burst shared, without long-term cache, use `singleFlight` above.

When the original method returns `null`, `null` is not written to cache (so “missing” is not locked in for too long); callers see `defaultValue`. To cache an explicit “missing” result, design the key yourself or write `cache.set` by hand.

For site-wide config, feature flags, and other no-arg singleton results, a fixed string key is the most direct:

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

export default class ConfigService extends Service {
  @remember({ key: 'app:public-config', duration: '5 minutes' })
  async loadPublicConfig() {
    return fetchPublicConfigFromDb();
  }
}
```

### More than one cache

Local memory plus shared Redis: `new Caching(adapter)` once for each, then `createRemember` once for each. Scope is per instance. Whichever `remember` you hang on a business method is the store it uses.

Hang it only on queries that are read-heavy, write-light, and can expire briefly. Do not add it to writes, SMS, inventory deduction, or other side effects—the cache would serve a stale result. When data changes and must invalidate, `cache.delete` the matching key, or bump the key version (see “How keys are built” above).
