---
outline: deep
---

# Abuse protection

Someone scanning directories, hitting bait paths you planted on purpose, flooding 404s in a short window, or probing logout with fake tokens — that is often mapping your edges. `@aomex/abuse` counts by strategy; when the count is full it blocks the IP, or calls you back to ban an account.

It complements [Rate limit](/en/web/security/rate-limit): rate limit stops request bursts; abuse stops probing, and malicious behavior your business code reports. This page covers HTTP only. Event honeypots on WebSocket are on [Abuse protection (WebSocket)](/en/websocket/abuse).

Counts and block state live on shared [`Caching`](/en/core/cache). If several instances must share blocks, switch the composition root to Redis. A block is keyed by `ctx.request.ip`, so production must configure [proxyIP](/en/web/#proxyip), or the whole site may only see the reverse proxy’s IP. Local debugging can use `{ mode: 'detect' }`. The scaffold usually already exports `cache` from `src/services/cache.service.ts`; if it is missing, set it up from [Cache](/en/core/cache). Durations can be `'1 hour'`, `'1 day'`, or milliseconds; see [Cache: DurationInput](/en/core/cache#durationinput). If the HTTP server is not running yet, see [Web app entry](/en/web/).

## Install

In the project root:

```bash
pnpm add @aomex/abuse
```

If you do not have the cache package yet:

```bash
pnpm add @aomex/cache
```

Install the Redis adapter when several instances must share blocks; see [Cache](/en/core/cache).

## Create the service, then mount `.web()`

`new Abuse(...)` gives you a service: it has methods such as `ipAbuse` and `blockIP`, but you cannot drop it into `mount` as-is. On the HTTP side, call `abuse.web()` to get middleware, mount it on `WebApp`’s `mount`, and put it before `routers`.

Business code keeps calling methods on the same `abuse` instance. It does not appear on `ctx`; import it from the service file when you need it.

Keep the instance in `src/services/abuse.service.ts` (create the file if it is missing); `src/web.ts` only mounts it. Start with two common HTTP strategies:

- `http-honeypot`: honeypot paths. Normal users never hit `/.env` or `/wp-admin`; a hit is counted by IP, and a full count blocks
- `http-error`: error status accumulation. A short burst of 401 / 404 is what triggers a block

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({ // [!code focus:19]
  store: cache,
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env', '/wp-admin/**'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 month',
    },
    {
      strategy: 'http-error',
      statusCodes: [401, 404],
      limit: 30,
      window: '10 minutes',
      blockFor: '1 week',
    },
  ],
});
```

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { abuse } from '@/services/abuse.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:5]
    abuse.web(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`limit: 1` means one honeypot hit blocks. After start, visit:

```bash
curl -i http://localhost:3000/.env
```

You should see **403**. Hit an API that exists with the same client; you should still get **403** — this IP is already blocked. `http-error` counts after the response finishes: the request that crosses the line still returns the original 401 / 404; the next request is 403 because of the block.

The memory adapter keeps data in process memory and clears it on restart. If each replica uses its own memory store, a block only applies on that machine.

`window` and `blockFor` start when this IP first hits this strategy; when the window ends, the count resets and can accumulate again.

`.web()` must sit before `routers`, and health-check paths must be allowed with `bypass` later. Otherwise a load balancer probe can be counted as 404s, the probe IP can be blocked, and the instance is taken out of rotation.

## store

Where counts and block state live. Must be a [`Caching`](/en/core/cache).

```typescript
export const abuse = new Abuse({
  store: cache, // [!code highlight]
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
});
```

If you omit `store`, TypeScript reports an error. Production replicas still on memory look like “this machine 403s, that one still answers.”

## strategies

Declares which abuse rules exist. You can configure several; each uses `strategy` to say which kind it is. HTTP-related kinds on this page:

| `strategy` | Who triggers it | When the count is full |
| --- | --- | --- |
| `http-honeypot` | `.web()` matches the request path | Block the IP |
| `http-error` | `.web()` accumulates response status codes | Block the IP |
| `ip-abuse` | You call `ipAbuse` in business code | Block the IP |
| `user-abuse` | You call `userAbuse` in business code | Only calls `onBanUser`; does not block the IP |

`.web()` does not run WebSocket strategies. The rest of this page walks through each kind.

`strategies` may be an empty array: then `.web()` still checks whether the IP was blocked by hand, but it will not auto-accumulate honeypots or error codes.

## onBlockIP

Called when an IP is newly blocked. Crossing a strategy line, filling `ipAbuse`, or calling `blockIP` by hand all enter this callback. Useful for audit logs. If you omit it, the block still applies; there is just no extra log.

| Argument | Meaning |
| --- | --- |
| `ip` | The blocked IP |
| `reason` | On HTTP, commonly `'http-honeypot'`, `'http-error'`, `'ip-abuse'`, `'manual'` |
| `detail.count` / `detail.limit` | Count and limit at that moment; both are `1` for a manual `blockIP` |
| `detail.blockFor` | Block duration, in milliseconds |

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';
import { logger } from '@/services/logger.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
  onBlockIP: async (ip, reason, detail) => { // [!code focus:3]
    logger.warn({ ip, reason, ...detail }, 'abuse.block');
  },
});
```

After a honeypot hit blocks the IP, the log should contain `abuse.block`. Calling `blockIP` again on an IP that is already blocked is skipped: remaining time is not refreshed, and the callback does not run again.

## onBanUser

Called when a user fills the count on a `user-abuse` strategy. The package does not write your user store; you ban the account and kick sessions in the callback.

If `strategies` contains any `user-abuse` entry, you must provide `onBanUser`, or creating the instance throws. With no `user-abuse`, you can omit it. The write-up is later under “Business reports: account dimension.”

## Honeypot paths: http-honeypot

Plant paths that normal users never visit. A hit is counted by IP; a full count blocks. This only runs inside `.web()`.

| Field | Required | What it does |
| --- | --- | --- |
| `strategy` | Yes | Always `'http-honeypot'` |
| `paths` | Yes | Honeypot paths; must not be empty |
| `methods` | No | Count only these HTTP methods; omit to count every method |
| `limit` | Yes | Cap inside the window; a positive integer |
| `window` | Yes | Count window; a positive duration |
| `blockFor` | Yes | How long to block the IP after crossing the line; a positive duration |

```typescript
{
  strategy: 'http-honeypot',
  paths: ['/.env', '/.env*', '/.git/**', '/wp-*.php', /^\/admin\?.*dump=/], // [!code highlight]
  methods: ['GET'],
  limit: 1,
  window: '1 hour',
  blockFor: '1 day',
}
```

`paths` can be an exact string, a simple glob, or a regular expression:

| Form | What it matches |
| --- | --- |
| Exact string (no `*`) | The whole path is equal. `'/.env'` does not match `'/.env.local'` |
| `*` | Any characters inside one segment; does not cross `/`. `'/wp-*.php'` matches `/wp-login.php`, not `/wp/admin.php` |
| `**` | Can cross segments. `'/a/**/c'` matches `/a/b/d/c`, not `/a/c` |
| Trailing `/**` | The directory itself and any deeper path. `'/.git/**'` matches `/.git` and `/.git/config`, and does not catch `/.github` by mistake |
| Regular expression | Tested against “path + query string,” for example `/^\/admin\?.*dump=/` |

Globs look at the path only; the query string is ignored. Use a regex when the query must be part of the test. Braces are not expansion syntax; they match literally. An empty `paths` throws when the instance is created.

Add `methods: ['GET']` when you only want to count GET. If `methods` is omitted, POST to a honeypot path also counts.

Putting a real business path in the honeypot (for example `'/admin'`) blocks the admin as soon as they open the console. `limit` of 0 or a fraction throws when the instance is created.

## Accumulate by error status: http-error

A short burst of 404 / 401 is often scanning APIs or stuffing credentials. Several `statusCodes` in the same strategy share one count. This only runs inside `.web()`, and only after the response finishes.

| Field | Required | What it does |
| --- | --- | --- |
| `strategy` | Yes | Always `'http-error'` |
| `statusCodes` | Yes | Status codes to count; must not be empty |
| `paths` | No | Count only these paths; same forms as honeypot. Omit to count this status site-wide |
| `methods` | No | Count only these methods; omit to count every method |
| `limit` / `window` / `blockFor` | Yes | Same as honeypot |

```typescript
{
  strategy: 'http-error',
  statusCodes: [404], // [!code highlight]
  paths: ['/api/**'],
  methods: ['GET', 'POST'],
  limit: 50,
  window: '15 minutes',
  blockFor: '2 hours',
}
```

Fits scanning. If login 401s should be tighter, write a separate strategy with `paths: ['/auth/login']`; do not mix them into the same `statusCodes` array as site-wide 404.

Temporarily set `limit` to `3`, then request three missing `/api/...` URLs in a row: the first three stay 404; from the fourth, the same IP should become **403**.

Putting 401 and 404 in one strategy with a small `limit` can block a user who mistyped a password once and then opened a few dead links. An empty `statusCodes` array throws when the instance is created.

## Business reports: fake token probes (ip-abuse)

Some APIs return the same status on success and failure. Logout, for example: present or missing token, you still return 204. HTTP status cannot help; you report “this looks suspicious” from business code. Use an `ip-abuse` strategy and call `abuse.ipAbuse` in the route.

`reason` is the bucket name; a string is enough, and it must match the strategy. A `reason` that was never configured throws at runtime. One `reason` maps to one strategy.

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'ip-abuse',
      reason: 'logout-miss',
      limit: 5,
      window: '1 hour',
      blockFor: '6 hours',
    },
  ],
});
```

```typescript
// src/routers/auth.router.ts
import { Router } from '@aomex/web';
import { abuse } from '@/services/abuse.service';

export const router = new Router();

router.post('/logout', {
  action: async (ctx) => {
    const token = ctx.request.headers['authorization'];
    const hit = await deleteLoginToken(token);
    if (!hit) { // [!code focus:3]
      await abuse.ipAbuse(ctx.request.ip, 'logout-miss');
    }
    ctx.send(204);
  },
});
```

Replace `deleteLoginToken` with the function that actually clears login state in your project. After the same IP hits “token mismatch but still logout” 5 times in a row, the 6th request should 403 because of the block. The report itself still returns your original 204.

When there are many `reason` values, gather them in a TypeScript `enum` so magic strings do not scatter. Pass the enum member in both the strategy and `ipAbuse`; members that were never configured, and a casual `'logout-miss'`, are caught by types.

```typescript
enum IpAbuseReason {
  LogoutMiss = 'logout-miss',
  TokenProbe = 'token-probe',
}

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'ip-abuse',
      reason: IpAbuseReason.LogoutMiss,
      limit: 5,
      window: '1 hour',
      blockFor: '6 hours',
    },
  ],
});

await abuse.ipAbuse(ctx.request.ip, IpAbuseReason.LogoutMiss);
```

Numeric enums work too. Values are stored as strings first, so `1` and `'1'` share a bucket.

## Business reports: account dimension (user-abuse)

“This user looks suspicious” after coupon abuse or credential stuffing should be counted per user. Use `user-abuse`. When the count is full, only `onBanUser` runs; you update the store and kick login state.

| Field | Required | What it does |
| --- | --- | --- |
| `strategy` | Yes | Always `'user-abuse'` |
| `reason` | Yes | Matches the second argument of `userAbuse` |
| `limit` / `window` | Yes | Same as other strategies |
| `banFor` | No | Suggested ban length, passed out through the callback; the package does not ban the account |

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'user-abuse',
      reason: 'order-probe',
      limit: 10,
      window: '1 day',
      banFor: '7 days',
    },
  ],
  onBanUser: async (id, reason, detail) => { // [!code focus:7]
    await banUserInDatabase({
      userId: Number(id),
      reason,
      bannedUntil: new Date(Date.now() + (detail.banFor ?? 0)),
    });
  },
});
```

Replace `banUserInDatabase` with your own write. `detail` has `count`, `limit`, and `banFor` converted to milliseconds (`undefined` if the strategy omitted it).

Report from a business route:

```typescript
await abuse.userAbuse(userId, 'order-probe');
```

`userId` may be a string or a number. The same user and the same `reason` trigger `onBanUser` at most once inside the window. If the callback throws, this attempt does not count as a successful ban, and the window allows another trigger so you can retry the write.

With an `enum`, `reason` on the strategy, `userAbuse`, and `onBanUser` all collapse to the members you declared.

`user-abuse` without `onBanUser` throws when the service is created. Logging in the callback without writing the store makes it look like the user was never banned. `userAbuse` with a `reason` that was never configured throws at runtime.

## Options on `.web()`

`abuse.web()` can take no arguments. Pass an object when you need to allow health checks, or change the default 403.

### bypass

When it returns `true`, this request skips the block check and also skips honeypot / error-code accumulation. It may return sync or a Promise. If you omit it, nothing is skipped.

```typescript
abuse.web({
  bypass: (ctx) => {
    return ctx.request.pathname === '/health'; // [!code highlight]
  },
});
```

Put this layer back on `src/web.ts`’s `mount`. After an IP is blocked, `/health` should still succeed; other paths stay 403.

If health checks are not allowed through, probe IPs can be blocked by 404 accumulation. If `bypass` is too wide, abuse protection might as well be unmounted.

### blockedError

The error thrown when an IP is already blocked; use it to change status and body. If you omit it, the status is **403**.

When you want clients to treat it like rate limit (“try later”), use 429. For custom JSON, pass an `HttpError`.

```typescript
import { HttpError } from '@aomex/web';

mount: [
  abuse.web({
    blockedError: new HttpError(429, 'blocked', { code: 'ABUSE_BLOCKED' }), // [!code highlight]
  }),
  routers('./src/routers'),
],
```

A blocked IP should then see 429, not 403. If the site mounted [error format](/en/web/errors), the final JSON shape still comes from that layer.

## Block, unblock, and query by hand

Ops can block an IP without waiting for a strategy to fill. All three methods live on the same `abuse` instance:

| Method | What it does |
| --- | --- |
| `blockIP(ip, duration)` | Manual block. If not yet blocked, writes and calls `onBlockIP`; if already blocked, skips |
| `unblockIP(ip)` | Lift the block |
| `isIPBlocked(ip)` | Whether it is still blocked; returns `true` / `false` |

`duration` is also `'1 day'` or milliseconds, and must be positive.

```typescript
await abuse.blockIP('203.0.113.8', '1 day');

const blocked = await abuse.isIPBlocked('203.0.113.8');
if (blocked) {
  await abuse.unblockIP('203.0.113.8');
}
```

You can call these from an admin route. After a manual block, that IP should 403 on business APIs; after `unblockIP` it should recover. Calling `blockIP` again on an already blocked IP does not refresh remaining time.

```typescript
router.post('/admin/abuse/block', {
  action: async (ctx) => {
    await abuse.blockIP('203.0.113.8', '1 day'); // [!code highlight]
    const blocked = await abuse.isIPBlocked('203.0.113.8');
    ctx.send({ blocked });
  },
});
```

In production, put admin auth on admin routes; see [Authentication](/en/web/auth/).

Abuse blocks lean toward “caught, closed for a while”; site-wide soft limits still belong on [Rate limit](/en/web/security/rate-limit). Both can be mounted: rate limit sits forward and absorbs spikes; abuse accumulates by strategy, then blocks. Real client IP is on [proxyIP](/en/web/#proxyip).
