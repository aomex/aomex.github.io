---
outline: deep
---

# AsyncAPI UI

After you generate an [AsyncAPI](https://www.asyncapi.com/docs) contract, you still need a page people can read: list the events, the inbound payloads, and the messages the server will push. `@aomex/asyncapi-ui` is based on the official [`@asyncapi/react-component`](https://github.com/asyncapi/asyncapi-react) and renders this contract as a browser docs page.

To see what the UI looks like first, open the [official demo](https://asyncapi.github.io/asyncapi-react/). Where the contract comes from is on [Generate AsyncAPI](/en/asyncapi/). How to choose HTTP API docs is on [How to choose a docs UI](/en/openapi/choose-ui).

The docs page is ordinary HTTP. Attach the middleware on **WebApp**, not on `WebsocketApp`. The realtime connection is still exported from `src/ws.ts` and `attach`ed in the HTTP entry. Console only imports `ws` to push messages. It does not attach.

The project needs a Web app that can start, with `new WebApp` in `src/web.ts`. If not, follow [Web app entry](/en/web/) first. You also need an AsyncAPI document: `asyncapi.json` / YAML on disk, or a runtime call to `generateAsyncapi`. If you have not generated one yet, finish [Generate AsyncAPI](/en/asyncapi/) first.

## Install

In the project root:

```bash
pnpm add @aomex/asyncapi-ui
```

If you plan to generate the contract when the page opens, also install the generator:

```bash
pnpm add @aomex/asyncapi-generator
```

## Read a file already on disk

This is the common setup: CI runs `pnpm aomex asyncapi` first, then the docs page reads the file. Confirm `asyncapi.json` is already in the project root. If not, dump it as on [Generate AsyncAPI](/en/asyncapi/).

Open `src/web.ts` and attach `asyncapiUI` in `mount`. Keep the prefix from colliding with business APIs. Keep the existing `routers(...)`:

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

`asyncapi` can also point at `.yaml` / `.yml`. The path is relative to the **process working directory**, usually the project root. If the file does not exist, opening the docs page fails.

Start from the project root:

```bash
node --import tsx/esm --watch src/web.ts
```

If the scaffold already has `pnpm start`, your project start command is fine too.

Open [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi) or [http://localhost:3000/asyncapi/index.html](http://localhost:3000/asyncapi/index.html) in the browser. You should see the AsyncAPI docs page. The title comes from `info.title` in the contract. [http://localhost:3000/asyncapi/asyncapi.json](http://localhost:3000/asyncapi/asyncapi.json) under the same prefix is the spec the page fetches for itself.

If you changed only a Channel and did not dump again, the page still shows the old contract. The middleware reads the contract into memory the first time the docs page opens. After that, if you change `asyncapi.json` on disk, **restart the HTTP process**, then refresh, to see the new content.

`import.meta.main` stops another script that imports `src/web.ts` from starting the server as a side effect. WebSocket still `attach`es only once, in this HTTP entry.

## Do not commit the contract file: generate on each first request

If you do not want to commit `asyncapi.json` to the repo, write `asyncapi` as a function and call `generateAsyncapi` inside it. The generator wants the Channel directory. The argument name is `channels`, the same as dump. Do not pass `WebsocketApp`.

`uriPrefix` defaults to `/asyncapi`. Write it only when you need another path.

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { generateAsyncapi } from '@aomex/asyncapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code --]
    asyncapiUI({ // [!code ++]
      uriPrefix: '/asyncapi', // [!code ++]
      asyncapi: async () => { // [!code ++]
        return generateAsyncapi({ // [!code ++]
          channels: './src/channels', // [!code ++]
          docs: { // [!code ++]
            asyncapi: '3.1.0', // [!code ++]
            info: { title: 'Realtime', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

After start, open [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi). The page should list events declared on Channels. If it is almost empty, check that the Channel `export const channel`, and that events attached `payload()` / `emit()`.

The function also runs only once, the first time the docs page opens. After you change a Channel, restart HTTP and refresh. If the `channels` path is wrong, you get a document with almost no events. The page still opens; the list is just empty.

The scaffold extracts this logic into `src/middleware/asyncapi.md.ts` and adds a random string to the path. You can write the whole block in `src/web.ts` first to get it running, then split files the way your project prefers.

## Change the docs URL: uriPrefix

The default prefix is `/asyncapi`. That URL is easy to guess. The scaffold writes a prefix like `/asyncapi-7c3e9a1f02b48d6e`, so a scan of common paths is less likely to find the docs page. The random string is not auth. It only raises the cost of stumbling onto the page. On the public internet, still combine it with `enable` below, a private network, or a gateway.

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
});
```

After the change, the browser must open the new URL, for example [http://localhost:3000/asyncapi-7c3e9a1f02b48d6e](http://localhost:3000/asyncapi-7c3e9a1f02b48d6e). Visiting `/asyncapi` still falls through to another route, often 404.

If you also attach Swagger / Redoc / Scalar, keep each prefix separate.

## Whether the docs page is open: enable

`enable` is a function. Every GET of the docs page asks it once. The page renders only when it returns `true`. When it returns `false`, the request continues down the stack and usually becomes a business 404. The type must be a function. You cannot write `enable: false`.

Turn the whole site off:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return false;
  },
});
```

Open only outside production:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return process.env.NODE_ENV !== 'production';
  },
});
```

In production, add a localhost or request-header gate:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

When `enable` returns false, the browser cannot open the docs page. That is expected. Leaving the docs page open on the public internet hands over a map of the realtime channel’s events.

The real IP depends on `proxyIP` on the Web app. Behind a reverse proxy, if every address is the gateway, configure proxy IP on [Web app entry](/en/web/) first, or `enable` will block the wrong people.

## Add an icon to the docs page: headTags

Insert tags into the docs HTML `<head>`, for example a site icon. `selfClosing` defaults to `true`.

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  headTags: [ // [!code highlight]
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

Refresh the docs page. The tab icon should become your `/favicon.ico`. If `href` is wrong, the icon breaks; the docs themselves still open.

## How to attach in production

The default path `/asyncapi` is too easy to guess. A common setup is a random string, plus an IP or login gate with `enable` on the public internet:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => {
    return ctx?.request.ip === '127.0.0.1';
  },
});
```

The scaffold also skips the docs middleware entirely in production with `.skip(...)`. Changing only the prefix does not stop someone who is scanning on purpose.

How to generate the contract and dump it with Console is still on [Generate AsyncAPI](/en/asyncapi/). How to attach the realtime channel to HTTP is on [WebSocket app entry](/en/websocket/).
