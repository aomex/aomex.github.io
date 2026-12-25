---
outline: deep
---

# Rate limit

When a script hammers the same API, or a login page is hit many times in a short window, you want this client to make at most N requests in a small window, then return **429**. `@aomex/rate-limit` counts by identifier on HTTP and rejects when the window is over. Inbound message rate limit on WebSocket is on [Rate limit (WebSocket)](/en/websocket/rate-limit).

Site-wide IP / connection limits belong on Nginx in production (for example `limit_req`): the request is stopped before Node, and several replicas do not need Redis first. In-app `rateLimit()` fits: count by user / API Key, tighten login or SMS on a single route, or stand in locally when there is no reverse proxy.

Counts live on a required [`Caching`](/en/core/cache). Use memory locally; several replicas must share one Redis-backed `Caching`, or each process counts on its own and the total cap is about `limit × replica count`. The scaffold usually already exports `cache` from `src/services/cache.service.ts`; if it is missing, set it up from [Cache](/en/core/cache). Rate limit and login sessions should pass the same instance.

By default rate limit buckets by `ctx.request.ip`. Where that IP comes from depends on `proxyIP` in [Web app entry](/en/web/#proxyip). Local debugging can use `{ mode: 'detect' }`; public production should use `specify` and trust only headers your own reverse proxy writes, or clients can forge an IP. If the HTTP server is not running yet, see [Web app entry](/en/web/).

## Install

In the project root:

```bash
pnpm add @aomex/rate-limit
```

Rate limit also needs the cache package. If the project does not have it:

```bash
pnpm add @aomex/cache
```

Install the Redis adapter when several instances must share counts; see [Cache](/en/core/cache). The HTTP entry is `import { rateLimit } from '@aomex/rate-limit'`.

## Mount a site-wide limit

If the edge already limits by IP, the app does not need another tight site-wide `rateLimit()`. When you need a business key, or you talk to Node locally, put `rateLimit()` in `src/web.ts`’s `mount`, and put it before `routers`: over the window the response is 429, and you do not count by hand in every action.

`store` is required — pass the composition-root `Caching`:

```typescript
// src/web.ts
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:8]
    rateLimit({
      store: cache,
      limit: 100,
      window: '1 minute',
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`window` is the count window; you can write milliseconds or a readable duration such as `'1 minute'`, `'30s'`, `'1 hour'`. Units are in [Cache: DurationInput](/en/core/cache#durationinput). `limit` is how many requests the same identifier may make in that window.

With no extra options: 2500 per IP per hour. For local debugging, tighten it to “100 per minute” as above: easy to hit the cap, and you are not locked out for long.

After start, request the same API in a row:

```bash
curl -i http://localhost:3000/
```

While under the cap, the response headers show:

| Response header | Meaning |
| --- | --- |
| `X-RateLimit-Limit` | Total allowed in the window; equal to your `limit` |
| `X-RateLimit-Remaining` | How many are left after this request |
| `X-RateLimit-Reset` | Window reset time, in UTC seconds (not milliseconds) |

Temporarily set `limit` to `2`; the third hit from the same IP should show **429**, plus `Retry-After` (suggested wait in seconds). After the window ends, requests are allowed again. The memory adapter keeps data in process memory and clears it on restart.

If several replicas still each use memory, requests that land on different processes count separately, and it looks like rate limit is off. In production switch to one shared Redis-backed `Caching`.

## store

Where request counts live. Must be a [`Caching`](/en/core/cache) instance. Import the `cache` already built at the composition root; do not `new Caching(...)` again inside rate limit.

```typescript
rateLimit({
  store: cache, // [!code highlight]
  limit: 100,
  window: '1 minute',
});
```

If you omit `store`, TypeScript reports an error. If each plugin `new`s its own memory store, login sessions and rate limit do not line up, and several processes cannot share counts.

## window

How long the count window is. After the window ends, the same identifier starts over. Default `'1 hour'`.

Login anti-abuse can be `'1 minute'` or `'15 minutes'`; a site-wide soft limit can stay at hours. Too short, and a normal user refreshing a few times gets 429; too long, and a false hit waits a long time.

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute', // [!code highlight]
});
```

You can also write milliseconds: `window: 60_000`. An illegal duration (for example a negative number, or a string with no unit) throws when the middleware is created, and the app will not start.

## limit

How many requests the same `id` may make in one window. Default `2500`.

Site-wide can be looser; hot routes such as login and SMS should be much tighter; see “Limit a single route” below.

```typescript
rateLimit({
  store: cache,
  window: '1 minute',
  limit: 10, // [!code highlight]
});
```

After the first successful request, `X-RateLimit-Remaining` should be `9` (if `limit` is 10). A `limit` lower than health-check frequency also 429s probes.

## id

Decides “who we count.” Return a string; the same string shares a bucket. Return `false` to skip counting and rate limiting for this request. If you omit it, `ctx.request.ip` is used. `id` must return sync; it cannot be `async`.

Logged-in APIs fit user id or API Key buckets better. Behind NAT, a whole office shares one egress IP; counting only by IP is easy to over-block. Health checks can return `false` to skip.

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => { // [!code focus:10]
    if (ctx.request.pathname === '/health') {
      return false;
    }
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string' && key.length > 0) {
      return key;
    }
    return ctx.request.ip;
  },
});
```

Repeated `/health` should not 429; requests with different `x-api-key` values should count separately.

If auth already ran, you can bucket by login identity, but `rateLimit` must sit after auth, or `ctx.auth` is still empty. The more common approach: keep site-wide by IP, then tighten hot routes by user. API Key cases can also follow [API Key strategy](/en/web/auth/auth-api-key-strategy).

A constant `id` (for example always `'all'`) puts everyone in one bucket; one client flooding an API 429s the whole site. An empty string lumps unrelated requests together.

## headers

Whether to write the cap into response headers, and what the three headers are named. Omit it, or pass `{}`, and headers are written as `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `X-RateLimit-Limit`.

When you do not want clients to see the cap details, pass `false`. When a gateway or frontend already agreed on other names, rename with an object.

Turn headers off:

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: '1 minute',
  headers: false, // [!code highlight]
});
```

After that, successful responses should no longer include `X-RateLimit-*`. Over the cap is still 429; `Retry-After` is still sent so the client can wait.

Custom header names:

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: '1 minute',
  headers: {
    remaining: 'X-Quota-Remaining', // [!code highlight]
    reset: 'X-Quota-Reset',
    total: 'X-Quota-Limit',
  },
});
```

An omitted field keeps that field’s default header name. After a rename, frontend or monitoring must read the new names, or it looks like rate limit is off.

## errorMessage

The explanation in the 429 body when the cap is exceeded. If you omit it, the HTTP standard text is used, usually `Too Many Requests`.

Write it when you want the 429 body to be more specific for users. If the site already mounted [error format](/en/web/errors), the final JSON shape still comes from that layer.

```typescript
rateLimit({
  store: cache,
  limit: 10,
  window: '1 minute',
  errorMessage: 'Too many requests, try again later', // [!code highlight]
});
```

After you exceed the cap, `curl -i`; the 429 body should contain the sentence you wrote (when no custom error envelope is mounted).

## allowList

Allowlist. When the function returns `true`, this request is not rate-limited. It may return sync or a Promise. If you omit it, nobody is on the allowlist.

Internal health checks, local debug IPs, and health checks already limited at the edge belong here. Similar to `id` returning `false`, but `allowList` fits skipping a whole IP / subnet.

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  allowList: (ctx) => {
    return ctx.request.ip === '127.0.0.1'; // [!code highlight]
  },
});
```

From this machine at `127.0.0.1`, repeated requests should not 429; change to an IP not on the list (or change the check) and the limit applies again.

An allowlist that returns `true` for every request means rate limit might as well be unmounted. Before you put a whole office network on the allowlist in production, confirm those IPs cannot be forged; a wrong `proxyIP` makes the allowlist apply to the wrong clients.

## denyList

Denylist. When the function returns `true`, the response is **403** at once, and the count window is not used. It may return sync or a Promise. If you omit it, nobody is denied outright.

Use it for IPs you already decided to block, or obvious scan probes. A denylist means “do not come”; rate limit means the window is used up, and the status is 429.

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  denyList: (ctx) => {
    return ctx.request.ip === '203.0.113.9'; // [!code highlight]
  },
});
```

Visit with the listed IP (or change the check to `true` in a test); you should see **403**, not 429. The default body is `denied`.

Check order: denylist first, then `id` / allowlist, then counting. If the same request is on both lists, the denylist wins.

Putting ordinary over-limit into `denyList` makes users see 403, and clients treat it as “no permission” instead of “try later.” The denylist depends on `ctx.request.ip`; a wrong `proxyIP` blocks the wrong people, or blocks nobody.

## Limit a single route

Login and OTP APIs are often looser than they should be under a site-wide cap. Mount `rateLimit()` on that route’s `mount`, next to `body()`. If the site already has a looser limit, the route can add a tighter layer; both layers count their own totals.

Open or create `src/routers/auth.router.ts`:

```typescript
// src/routers/auth.router.ts
import { rateLimit } from '@aomex/rate-limit';
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { cache } from '@/services/cache.service';

export const router = new Router();

router.post('/login', {
  mount: [ // [!code focus:8]
    rateLimit({
      store: cache,
      limit: 10,
      window: '1 minute',
    }),
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

Hit `/login` more than 10 times in one minute; you should see 429. Other routes are not affected by this `limit: 10` (unless you also mounted a site-wide limit).

Password tries and a cooldown after they are used up fit [Attempt limit](/en/web/security/attempt-limit), which counts by account; do not rely on HTTP rate limit alone. Spending business quota in a time window (how many SMS a day) is on [Quota](/en/web/security/quota).

## Production replicas

If several Pods still each use memory, the total cap doubles. Pass the same Redis-backed [`Caching`](/en/core/cache) from the composition root as `store` — share it with Session, abuse protection, and OTP.

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { cache } from '@/services/cache.service';

rateLimit({ // [!code focus:12]
  store: cache,
  limit: 500,
  window: '1 hour',
  id: (ctx) => {
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string' && key.length > 0) {
      return key;
    }
    return ctx.request.ip;
  },
});
```

Locally the composition root can use the memory adapter; replicas switch to Redis. How to switch adapters is in [Cache](/en/core/cache).

When production has Nginx: prefer the gateway for IP / connection limits; keep the app layer for login, SMS, and per-Key quota. Do not stack the same tight IP cap on both the gateway and the app, or normal users are easy to over-block.

Login password stuffing cooldown is on [Attempt limit](/en/web/security/attempt-limit). Honeypots and error accumulation are on [Abuse protection](/en/web/security/abuse). Real client IP is on [proxyIP](/en/web/#proxyip).
