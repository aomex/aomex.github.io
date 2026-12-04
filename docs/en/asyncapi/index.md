---
outline: deep
---

# Generate AsyncAPI

OpenAPI describes HTTP; realtime channels use **AsyncAPI**. On Channels you already declare shapes with `payload()` / `emit()`—the generator scans those into AsyncAPI 3.x for frontend, partners, or [AsyncAPI UI](/en/asyncapi/asyncapi-ui).

Events without payload / emit leave empty sections in the doc. The service still runs; the contract is incomplete and partners must guess.

```bash
pnpm add @aomex/asyncapi-generator
```

## Declare the contract on Channels first

Inbound: `payload()`. Outbound: `emit()`. Runtime validation and narrowing share the same source—change once, both update.

```typescript
// src/channels/chat.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:18]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().max(2000),
    }),
    emit({
      event: 'chat.message',
      description: 'Chat message in room',
      data: {
        from: rule.string(),
        text: rule.string(),
      },
    }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
  },
});
```

## Generate in a script

`generateAsyncapi` accepts a Channel directory (or instance array). You must set `docs.asyncapi` (`3.0.0` or `3.1.0`)—the generator does not guess:

```typescript
import { writeFile } from 'node:fs/promises';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

const document = await generateAsyncapi({ // [!code focus:8]
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});

await writeFile('asyncapi.json', JSON.stringify(document, null, 2));
```

Patch fields the generator does not own (e.g. `servers`) in `fix`:

```typescript
await generateAsyncapi({
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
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

## Console to disk (for CI)

Same pattern as OpenAPI: mount on `ConsoleApp`, run one terminal command. Default `commandName` is `asyncapi`; default `saveToFile` is `asyncapi.json`, or `.yaml` / `.yml` (format by extension).

```typescript
import { asyncapi } from '@aomex/asyncapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'en-US',
  mount: [ // [!code focus:12]
    asyncapi({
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
```

```bash
pnpm aomex asyncapi
# or: node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs asyncapi
```

For human diff or YAML-only repos, set `saveToFile` to `.yaml` / `.yml` (same rules as OpenAPI disk export):

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.yaml',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

Multiple Channel trees → mount `asyncapi()` multiple times with different `commandName` and `saveToFile`:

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

The CLI may show spinner steps (find → parse → save → validate). Prefer `generateAsyncapi` in your own scripts for assertions without spinner.

## Next steps

- [AsyncAPI UI](/en/asyncapi/asyncapi-ui) — browse in the browser
- Outbound [emit](/en/websocket/emit) / inbound [payload](/en/websocket/payload)
- [Event routing](/en/websocket/channel)