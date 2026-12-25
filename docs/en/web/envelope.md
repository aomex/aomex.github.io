---
outline: deep
---

# Response envelope

Some teams want: **success and failure both use the same JSON wrapper** (for example `{ success, data, statusCode }`), and the outer HTTP status code stays **200**. The real business status lives in the body. The frontend only parses this one structure, instead of branching on each API’s HTTP code.

The `envelope` option on `WebApp` does that: before the response goes to the client, it wraps the original body and status code in the structure you declared. Routes still `ctx.send(201, …)` / `ctx.throw(400, …)` as usual. You do not hand-write the wrapper in every action.

Without `envelope`, the HTTP status is whatever you wrote in `send` / `throw`, and the body is not wrapped. If the server is not up, or routes cannot `send` / `throw` yet, see [Web app entry](/en/web/) and [Response constraints](/en/web/response). Mount `formatError` first as on [Error format](/en/web/errors), so failure `data` is JSON rather than a piece of plain text. Import `envelope` from `@aomex/web`, in the same `src/web.ts` as `WebApp`. When you generate OpenAPI, pass **the same** `app` that has envelope configured. See [Generate OpenAPI](/en/openapi/).

## Turn wrapping on at the entry

Open `src/web.ts`. `envelope.content` describes which keys the wrapper has. The most common shape: `success` is the outcome, `statusCode` is the original HTTP code, `data` is the original body.

Also mount `formatError` before `routers`.

```typescript
// src/web.ts
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:7]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
  },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Then prepare two routes, one that succeeds and one that fails (you can put them in `src/routers/hello.router.ts`):

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(400, 'invalid id');
  },
});
```

After start:

```bash
curl -i -X POST http://localhost:3000/users
curl -i http://localhost:3000/users/0
```

Both responses have **HTTP status 200**. The first body looks like:

```json
{ "success": true, "statusCode": 201, "data": { "id": 1 } }
```

The second looks like:

```json
{
  "success": false,
  "statusCode": 400,
  "data": { "code": "ERROR", "message": "invalid id" }
}
```

The client must look at `success` / `statusCode` in the body. **It cannot look only at the HTTP status code.** Redirects and responses with no body are exceptions; see “Which responses stay as-is” below.

If you only turn on envelope and do not mount formatError, failure `data` is often a plain-text string. If the client still treats “HTTP not 200” as failure, it will treat business failures as success.

## content and description

| Option | Required | What it does |
| --- | --- | --- |
| `content` | Yes | Structure of the wrapper JSON |
| `description` | No | Description written into OpenAPI on the wrapped 200 response |

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
  },
  description: 'Unified business envelope',
},
```

`content` can nest ordinary objects. Every leaf can only be one of the built-in slots below, or `envelope.slot(...)`. Do not write `rule.string()` directly—that rule has no “where the value comes from at runtime”.

## Three built-in slots

| Slot | What it fills at runtime |
| --- | --- |
| `envelope.success` | Whether the original status code was less than 400. Less than 400 is `true` |
| `envelope.payload` | Response body before wrapping (JSON object, string, or empty) |
| `envelope.statusCode` | HTTP status code before wrapping. After write-out, the outer status is still changed to 200 |

You choose the key names on the wrapper. To call it `result` instead of `data`, attach `envelope.payload` to `result`:

```typescript
envelope: {
  content: {
    ok: envelope.success,
    result: envelope.payload, // [!code highlight]
  },
},
```

## Put a version or the current path in the wrapper

When the wrapper also needs a version, the current path, and similar values, use `envelope.slot(rule, getter)`. The first argument is for OpenAPI. The second is called when the response is actually written.

The getter’s first argument is `{ success, payload, statusCode }` (the same as the three built-in slots). The second argument is the current request ctx. You can read the path, request headers, and so on.

When you only need a constant, you can ignore those two arguments:

```typescript
import { rule } from '@aomex/common';
import { envelope } from '@aomex/web';

envelope: {
  content: {
    meta: {
      ok: envelope.success,
      code: envelope.statusCode,
      version: envelope.slot(rule.string(), () => { // [!code highlight]
        return '1.0';
      }),
    },
    result: envelope.payload,
  },
},
```

To take a value from the current request, use the second argument `ctx`:

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
    path: envelope.slot(rule.string(), (_vars, ctx) => { // [!code highlight]
      return ctx.request.pathname;
    }),
  },
},
```

The getter’s return value must match the rule in the first argument. Extra returned fields make types error.

Hit any API. The body should gain a field such as `"path": "/users"`.

## How this works with formatError and response()

[formatError](/en/web/errors) first collects `ctx.throw` into unified error JSON, which then becomes `envelope.payload` inside the wrapper. Configure them together.

[response()](/en/web/response) still declares success / failure body shapes against the **original** status codes. Wrapping does not change how the action send / throw. It only changes the wrapper that is finally written. Business code keeps writing `send(201)`, `throw(404)`. Do not change it to “always send 200”.

When a few status codes should not wrap, register them with `response({ skipEnvelope: true })`. See “Export APIs should not wrap” below.

If some middleware already serialized JSON to a string, and Content-Type is `application/json`, wrapping parses it back to an object before putting it in `data`, so `data` does not become one long escaped string.

## Which responses stay as-is

These responses are **written as-is**. They are not wrapped, and they are not changed to HTTP 200:

| Case | Why |
| --- | --- |
| **3xx** redirect | Redirects rely on the `Location` header. They cannot become a JSON wrapper |
| **204 / 205 / 304** and similar with no body | There is no body to wrap |
| **SSE** (`text/event-stream`) | Events are pushed one by one. They cannot collapse into one JSON |
| File streams, Buffer | Downloads or binary. Not a fit for a JSON wrapper |

Ordinary JSON, strings, and empty bodies (including the default 404 when no route matched) are wrapped.

If [ETag](/en/web/middleware/etag) is also mounted, wrapping rewrites the body and then drops the original ETag, so the validator does not disagree with the wrapped content. For APIs that need conditional cache, confirm this, or skip wrapping for that exit.

## Export APIs should not wrap

When the whole site has envelope on, and a few exits still need the original response (downloads, old clients, HTML docs pages), there are two writes.

**Business routes should prefer `response({ skipEnvelope: true })`.** It only skips that status code in this declaration. Other status codes still wrap. The docs record this too.

```typescript
// src/routers/export.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/export.csv', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'text/csv',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send('id,name\n1,Ada\n');
  },
});
```

On the route above: success returns CSV text directly. If validation fails and the status is 422, it still uses the site-wide wrapper.

```bash
curl -i http://localhost:3000/export.csv
```

On success you should see the CSV body, not a `{ success, data }` wrapper.

The same route can mount `response()` more than once, each deciding whether to `skipEnvelope`.

Docs pages, and returning OpenAPI JSON directly, can write `ctx.response.skipEnvelope = true` in the action: this response is not wrapped, whatever the final status. Business APIs should prefer `response({ skipEnvelope: true })`, so the docs can point at a specific status.

```typescript
action: async (ctx) => {
  ctx.response.skipEnvelope = true;
  ctx.send({ openapi: '3.2.0' });
},
```

## Pass the same app when generating OpenAPI

When you call `generateOpenapi` or Console `openapi()`, pass **the same** `WebApp` (`app`) that already has envelope configured. In the generated result, original 2xx and 4xx / 5xx collapse into the wrapper under HTTP **200** (success and failure are often two branches, with `success` `true` / `false`). Statuses that do not wrap, such as 3xx and 204, and statuses registered with `skipEnvelope: true`, stay as-is.

If the same API has both “200 that skips wrapping” and success / failure that still wrap, the docs for that 200 JSON list both shapes. `envelope.description` is written onto the collapsed 200 description.

If you omit this `app`, the docs may still say “201 + original body” while production is “200 + wrapper”, and integrators will trip. Details: [Generate OpenAPI](/en/openapi/).
