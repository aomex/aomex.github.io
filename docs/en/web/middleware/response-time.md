---
outline: deep
---

# Response time

When you debug “is this API slow,” the easiest signal is **what this response itself carries**. `responseTime()` from `@aomex/response-time` writes server handling time on every HTTP response. The header name is `X-Response-Time`; the value looks like `12.345ms`. The browser Network panel, a gateway, and API tests can all read it.

There are no options: mount it if you want the header, leave it off if you do not. It **does not write a log file**. To send duration into a log platform and alert by route, use `duration` from [HTTP access log](/en/web/middleware/access-log). The header is for whoever is looking at this one request; logs are for later aggregation. You already have a running [Web app](/en/web/). Middleware lives in the `src/web.ts` `mount` array; entries closer to the front see the request first. If that is new, see [Middleware](/en/core/middleware).

In the project root:

```bash
pnpm add @aomex/response-time
```

## Mount it and read duration in curl

`responseTime()` has no options; do not pass an object. Put it before `routers`, near the access log, so both success and failure responses get the header. If the access log is not installed yet, you can mount only `responseTime()` and `routers`.

```typescript
// src/web.ts
import { responseTime } from '@aomex/response-time';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    responseTime(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

If you already mounted `httpAccessLog()` from [HTTP access log](/en/web/middleware/access-log), put the duration header next to it:

```typescript
import { httpAccessLog } from '@aomex/access-log';
import { responseTime } from '@aomex/response-time';

mount: [ // [!code focus:5]
  responseTime(),
  httpAccessLog(),
  routers('./src/routers'),
],
```

In the project root run `pnpm start`, then:

```bash
curl -i http://localhost:3000/users
```

On success the response headers include a line (case-insensitive; the number changes each time):

```http
X-Response-Time: 3.421ms
```

Open the same URL in the browser, click the request in Network, and you can read the header there too. Hit an API that returns 400 on purpose; the header should still appear. Business actions do not need to, and should not, write this header by hand.

`responseTime()` does not add fields to `ctx`.

Mounted **after** `routers`, the route already sent the response; the header is never added, and `curl -i` shows no `X-Response-Time`.

## What interval this number measures

`X-Response-Time` measures: **from the request entering this middleware until the framework is ready to hand the response out**. It is handy for comparing “how long this call spent in Node before and after a route change.”

It is **not** the user’s total time from click to seeing the page. DNS, TLS, gateway queueing, and downloading the body still sit in front. If the header says `5ms` and the user waited 2 seconds, the slow part may not be in this Node process at all. Use [async trace](/en/core/async-trace) for the whole path.

If a public API should not show server duration to callers, strip `X-Response-Time` on Nginx / the gateway. Internal networks and your own frontend can usually leave it on. With only the header and no files, peak debugging still needs duration from the access log or gateway logs, because you cannot keep every response header.

| What you see | Who uses it | What happens without it |
| --- | --- | --- |
| Response header `X-Response-Time` | Browser, gateway, test assertions | You rely on logs or a stopwatch |
| Duration in the access log | Log platform, aggregation by route | See [HTTP access log](/en/web/middleware/access-log) |

Production often turns this on together with `httpAccessLog()`; the access log still prefers the gateway. If you only watch terminal logs locally, the access log alone is enough; mount this middleware when you want duration in Network.

There is no “threshold” or “sample rate” option. To attach extra tracing on slow requests, use async trace or your own middleware.
