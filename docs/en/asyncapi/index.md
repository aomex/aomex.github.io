---
outline: deep
---

# Generate AsyncAPI

[OpenAPI](https://spec.openapis.org/oas/latest.html) describes HTTP APIs: which path, which method, what the request body looks like. [AsyncAPI](https://www.asyncapi.com/docs) describes realtime channels: which events exist, what the inbound payload is, and which messages the server will push. Frontend teams and partners can read the contract from this document without reading your Channel source first.

On Channels you declare inbound with `payload()` and outbound with `emit()`. The generator scans those declarations into an AsyncAPI 3.x document. You can get the object from a script, or dump `asyncapi.json` with a Console command, then open it in the browser with [AsyncAPI UI](/en/asyncapi/asyncapi-ui).

Events without `payload()` / `emit()` leave empty sections in the document. The service still runs. The contract is incomplete, and during wiring the other side has to guess.

If you do not have WebSocket Channels yet, start with [Inbound payload](/en/websocket/payload) and [Outbound emit](/en/websocket/emit). Console dump also needs the project to run commands. The entry is on [Console app entry](/en/console/). `package.json` usually already has an `aomex` script that points at `@aomex/console/bin`.

`WebsocketApp` still lives in its own `src/ws.ts` and is exported from there. Generating AsyncAPI reads Channel declarations. The argument name is `channels`. It does **not** take a `WebsocketApp` instance, and it does not need `attach`. Do not start HTTP just to generate docs. The Console process only reads Channel files. OpenAPI takes `app` so it can include HTTP global mount and the envelope. The realtime contract lives on Channels, and that is a different argument.

## Install

In the project root:

```bash
pnpm add @aomex/asyncapi-generator
```

It depends on `@aomex/websocket`. If the project cannot yet `import { Channel } from '@aomex/websocket'`, install the realtime channel first as on [App entry](/en/websocket/).

## Write the contract on Channels first

Inbound is `payload()`. Outbound is `emit()`. Runtime validation, TypeScript types, and the docs all come from the same declarations. When you change a field, change only the Channel, then generate again.

If you do not have an example Channel yet, create `src/channels/ping.channel.ts`:

```typescript
// src/channels/ping.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('ping', { // [!code focus:17]
  mount: [
    payload({
      at: rule.int().optional(),
    }),
    emit({
      event: 'pong',
      description: 'Heartbeat response',
      data: {
        at: rule.int(),
      },
    }),
  ],
  action: async (ctx) => {
    await ctx.send('pong', { at: ctx.payload.at ?? Date.now() });
  },
});
```

The generator scans the Channel directory and reads the declarations on each event. It does not read the global `mount` on `WebsocketApp`, so access log, rate limit, and similar global middleware do not automatically become fields in the document. The contract belongs on Channel / event `mount`.

`src/ws.ts` still only creates and exports `ws`, for the HTTP entry to `attach` and for routes to push. If Console is only dumping docs, it does not need to import `ws`. If a command also needs `ws.room().send`, it can import, but it must not `attach`.

## Generate in a script

`generateAsyncapi` takes a Channel directory (or an array of `Channel` instances) in `channels`. You must write the `docs.asyncapi` version yourself. It can only be `'3.0.0'` or `'3.1.0'`. The generator does not guess. Spec notes are on [AsyncAPI 3.1](https://www.asyncapi.com/docs/reference/specification/v3.1.0).

`info.title` / `info.version` can be omitted. When they are empty, they fall back to `name` / `version` in the project-root `package.json`. For a public document, still write them clearly.

Create `scripts/generate-asyncapi.ts` (create the directory first if it is missing):

```typescript
// scripts/generate-asyncapi.ts
import { writeFile } from 'node:fs/promises';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

const document = await generateAsyncapi({ // [!code focus:9]
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});

await writeFile('asyncapi.json', JSON.stringify(document, null, 2));
```

In the project root:

```bash
node --import tsx/esm scripts/generate-asyncapi.ts
```

If it worked, `asyncapi.json` appears in the root. Open it in the editor. You should see channels / operations related to `ping` and `pong`. If the file is almost an empty skeleton, check that the Channel `export const channel = new Channel()`, and that the event is actually registered. Events with `disabled: true` do not appear.

`channels` can also take an array of instances, which fits unit tests:

```typescript
import { generateAsyncapi } from '@aomex/asyncapi-generator';
import { channel } from '../src/channels/ping.channel';

const document = await generateAsyncapi({
  channels: [channel], // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

Do not pass `ws` or another `WebsocketApp` to the generator. The type has no `app` argument, and passing one will not compile.

## Add servers and other fields the generator does not own

The generator writes `channels`, `operations`, and `components`. `servers`, `id`, `defaultContentType`, and other fields on `info` can go in `docs`; they are kept when generating. If you want to change the whole document after generation, use `fix`:

```typescript
await generateAsyncapi({
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
    servers: {
      local: {
        host: 'localhost:3000',
        pathname: '/ws',
        protocol: 'ws',
      },
    },
  },
  fix: (data) => { // [!code focus:9]
    data.servers = {
      production: {
        host: 'api.example.com',
        pathname: '/ws',
        protocol: 'wss',
      },
    };
  },
});
```

Locally use `ws`. After HTTPS, the public protocol is usually `wss`. `pathname` must match `path` on `WebsocketApp`. The default is `/ws`.

`fix` can be an async function. It mutates the document object that is about to be returned (or written to disk).

## Dump with Console, for CI

Same habit as OpenAPI dump: attach `asyncapi()` on `ConsoleApp` `mount`, then run one terminal command. The terminal walks through init, finding Channel files, parse, save, and validate.

Open the Console entry (usually `src/cli.ts`) and add `asyncapi(...)` to `mount`. Keep the existing `commanders(...)`:

```typescript
// src/cli.ts
import { asyncapi } from '@aomex/asyncapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'en-US',
  mount: [
    asyncapi({ // [!code focus:9]
      commandName: 'asyncapi',
      channels: './src/channels',
      docs: {
        asyncapi: '3.1.0',
        info: { title: 'Realtime', version: '1.0.0' },
      },
      saveToFile: 'asyncapi.json',
    }),
    commanders('./src/commanders'),
  ],
});

const code = await app.run();
await app.exit(code);
```

`commandName` defaults to `asyncapi`. `saveToFile` defaults to `asyncapi.json`. In the project root:

```bash
pnpm aomex asyncapi
```

If the script is not set up yet, the equivalent is:

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs asyncapi
```

If it worked, the terminal shows the save path and file size, and prints the validation result. `asyncapi.json` appears in the root. If validation reports errors or warnings, the terminal lists the path and the reason. Go back to the Channel, fill in `payload()` / `emit()`, and run again.

When Console dumps, do not import the HTTP entry and `listen`, and do not `ws.attach`. The generator only needs Channels. If the HTTP entry runs in the Console process, it may take the port.

When you call it from your own script, prefer `generateAsyncapi` above: there is no step animation, and assertions are easier. The Console command is for people and CI in the terminal.

## Write YAML, or change file permissions

If you want the contract easy to diff by eye, or the repo only stores YAML, set `saveToFile` to `.yaml` / `.yml`. The generator picks the format from the extension:

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.yaml', // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

To set the system permission on the written file, also pass `fileMode`. The meaning is the same as Node write-file `mode`. Leave it out unless you have a special permission need. For example, owner read/write only:

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.json',
  fileMode: 0o644, // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

After the change, still run `pnpm aomex asyncapi`. If the permission is wrong, other people may be able to edit the file, or the CI account may fail to write it.

## One document per Channel set

When public channels and admin channels need two documents, attach `asyncapi()` more than once, and change `commandName` and `saveToFile` so they do not overwrite each other:

```typescript
mount: [
  asyncapi({
    commandName: 'asyncapi:public',
    channels: './src/channels/public',
    saveToFile: 'asyncapi-public.json',
    docs: { asyncapi: '3.1.0', info: { title: 'Public WS', version: '1.0.0' } },
  }),
  asyncapi({
    commandName: 'asyncapi:admin',
    channels: './src/channels/admin',
    saveToFile: 'asyncapi-admin.json',
    docs: { asyncapi: '3.1.0', info: { title: 'Admin WS', version: '1.0.0' } },
  }),
  commanders('./src/commanders'),
],
```

```bash
pnpm aomex asyncapi:public
pnpm aomex asyncapi:admin
```

The directory must exist, and the files in it must export a `Channel`. If the path is wrong, generation produces a document with almost no events.

Once the file exists, open it in the browser with [AsyncAPI UI](/en/asyncapi/asyncapi-ui). How to declare Channel events still comes from [Inbound payload](/en/websocket/payload) and [Outbound emit](/en/websocket/emit).
