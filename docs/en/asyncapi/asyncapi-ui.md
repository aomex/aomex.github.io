---
outline: deep
---

# AsyncAPI UI

Serve a human-readable page for realtime channels, built on the official `@asyncapi/react-component`. You need an AsyncAPI document first—either `asyncapi.json` from CI, or generated on each request.

Preview the UI: [official demo](https://asyncapi.github.io/asyncapi-react/). How to produce the spec: [Generate AsyncAPI](/en/asyncapi/).

It mounts on **WebApp** as ordinary middleware (not on `WebsocketApp`)—the doc page itself is HTTP.

```bash
pnpm add @aomex/asyncapi-ui
```

## Read a file on disk (most common)

After CI runs `pnpm aomex asyncapi` and writes a file, mount and open `/asyncapi` (or `/asyncapi/index.html`). Under the same prefix you usually get `asyncapi.json` raw:

```typescript
import { asyncapiUI } from '@aomex/asyncapi-ui';

mount: [
  asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code highlight]
  routers('./src/routers'),
],
```

`asyncapi` may also be a `.yaml` / `.yml` path.

## Generate on every request

When you do not want the spec committed, pass a function that calls `generateAsyncapi`. Default `uriPrefix` is `/asyncapi`; change it when you need another path:

```typescript
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

mount: [ // [!code focus:14]
  asyncapiUI({
    uriPrefix: '/asyncapi',
    asyncapi: async () => { // [!code highlight]
      return generateAsyncapi({
        channels: './src/channels',
        docs: {
          asyncapi: '3.1.0',
          info: { title: 'Realtime', version: '1.0.0' },
        },
      });
    },
  }),
  routers('./src/routers'),
],
```

## Do not expose production bare

Default `/asyncapi` is easy to guess. Scaffold-style setups add a random segment and gate the public internet with `enable` (IP / login). The random segment is **not** authentication—only raises scanning cost. You can mount alongside Swagger / Redoc if prefixes do not collide. Add `headTags` when you need favicon or extra `<head>` entries.

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e', // [!code highlight]
  enable: (ctx) => {
    return ctx?.request.ip === '127.0.0.1';
  },
});
```

Custom favicon matches OpenAPI doc UIs—use `headTags`:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  headTags: [
    {
      tag: 'link',
      props: {
        rel: 'shortcut icon',
        type: 'image/x-icon',
        href: '/favicon.ico',
      },
    },
  ],
});
```

## Next steps

- [Generate AsyncAPI](/en/asyncapi/)
- [WebSocket app entry](/en/websocket/)
- HTTP doc UI comparison: [Choose a doc UI](/en/openapi/choose-ui)