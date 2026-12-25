---
outline: deep
---

# Pretty JSON

API JSON usually arrives as one squeezed line. While developing, a body like that in the browser or `curl` is hard to scan for a field. Pretty JSON reformats the same data with indentation and line breaks. Content-Type stays JSON; no field is dropped.

`prettyJson()` from `@aomex/pretty-json` formats JSON bodies into readable text after the route has written the response. Do not turn it on site-wide in production by default: indentation makes the body noticeably larger. A public API should not enlarge responses just because a query parameter is present. You already have a running [Web app](/en/web/) and a route that calls `ctx.send({ ... })`. Middleware lives in `src/web.ts`’s `mount`; if that is new, see [Middleware](/en/core/middleware).

In the project root:

```bash
pnpm add @aomex/pretty-json
```

## Mount it in development; curl should show indentation

`prettyJson()` with no arguments **pretty-prints by default** (`enable` defaults to `true`, 2 spaces per indent level). Locally you can mount the call with no options to save time. A safer approach is to turn it on by environment, so this config does not ship to production unchanged.

Open `src/web.ts`:

```typescript
// src/web.ts
import { prettyJson } from '@aomex/pretty-json';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    prettyJson({ // [!code focus:4]
      enable: process.env['NODE_ENV'] !== 'production',
      query: 'pretty',
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Prepare a route that returns an object, for example open or create `src/routers/demo.router.ts`:

```typescript
// src/routers/demo.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/demo/user', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

In the project root run `pnpm start`. When `NODE_ENV` is not `production`:

```bash
curl -s http://localhost:3000/demo/user
```

On success you should see something like:

```json
{
  "id": 1,
  "name": "Ada"
}
```

instead of `{"id":1,"name":"Ada"}`. Open the same URL in the browser; the page is indented text too.

`prettyJson()` does not add fields to `ctx`. Only bodies the framework treats as JSON are rewritten. Object-mode readable streams are also pretty-printed; a plain byte stream (for example text you already stringified and sent as a stream) is not. Fields whose value is `undefined` are already dropped from JSON, and they still do not appear after pretty-print.

Mounted **after** `routers`, the route already sent compact JSON; the body is not rewritten, and you still see one line.

`prettyJson()` is on by default. If production forgets to turn `enable` off, a large list can become several times the compact JSON size. Before you ship, `curl` the production config and check that the body is one line again.

## Site-wide switch: `enable`

`enable` decides whether to pretty-print when the query is ignored.

- Default: `true`.
- Keep `true` only when you run it on your own machine and can accept a larger body.
- In production, or any environment other people can reach, set `false`. After it is off, you can still turn it on per request with `query` below.

Turn site-wide pretty-print off in production:

```typescript
prettyJson({
  enable: false,
  query: 'pretty',
}),
```

Restart and `curl` `/demo/user`; the body should be one line again. If it is still indented, check whether the process `NODE_ENV` was never set to `production`, or whether `query` was triggered by mistake.

## Pretty-print only with a query parameter: `query`

`query` is the **parameter name** in the query string. When that key **appears** on the request, pretty-print runs even if `enable` is `false`. You do not need `?pretty=true`; `?pretty` is enough.

- Default: unset. Unset, adding `?pretty` to the URL **does nothing**.
- Set it when production is site-wide off and you want one switch for internal debugging, for example `/internal/debug/state?pretty`.
- Do not treat this switch as a public feature on public routes: anyone can add the parameter and enlarge the response.

```typescript
prettyJson({
  enable: false,
  query: 'pretty',
}),
```

```bash
curl -s 'http://localhost:3000/demo/user'
curl -s 'http://localhost:3000/demo/user?pretty'
```

The first should be one line; the second should be indented. The parameter name must match `query` exactly: if you set `'pretty'`, `?Pretty` or `?format=pretty` does nothing.

## How many spaces: `spaces`

`spaces` is how many spaces each indent level uses, the indent width when an object is formatted as JSON text.

- Default: `2`.
- Change it when the team uses 4 spaces, or when you want tighter or wider output.
- A larger value only lengthens the body; it does not change fields.

```typescript
prettyJson({
  enable: true,
  spaces: 4,
}),
```

Request `/demo/user` again; `"id"` should be preceded by 4 spaces, not 2. `spaces: 0` barely looks pretty-printed; keep 2 or 4 in general.

Pretty-printed bodies are longer. [Compress](/en/web/middleware/compress) can shrink some of that, but the root cause is still pretty-print expanding the text. Production should not treat “pretty-print then compress” as the default shape of public APIs. Locally you can use `enable: true`, or keep site-wide off and use only `?pretty`; production uses `enable: false`. JSON business shape is in [Response constraints](/en/web/response).
