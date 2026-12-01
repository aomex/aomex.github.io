---
outline: deep
---

# Console app entry

Build a terminal command entry that **shares** the services bag, logger, and validators with Web, but the stage is `aomex <command>`. Fits migrations, cache warm-ups, OpenAPI dump, Cron—run and exit, no HTTP port.

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

```typescript
import { Commander, commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const commander = new Commander();
commander.create('hello', {
  action: async () => {
    logger.info('hello from console');
  },
});

const app = new ConsoleApp({ // [!code focus:5]
  logger, // [!code highlight]
  language: 'en-US',
  mount: [commanders([commander])], // [!code highlight]
});

const code = await app.run();
process.exit(code);

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

```bash
npx aomex hello
```

Business code uses the imported `logger` directly (same reference as `ctx.logger`; `ctx.logger` is for third-party and in-app middleware). With `options({ ... })`, `ctx.options` matches your shape. `app.run()` returns an **exit code** (0 = success); the framework does not call `process.exit` for you—easy to assert in tests. On `SIGINT` / `SIGTERM` it destroys registered services / lifecycles and still **does not** force `process.exit` (empty event loop exits naturally; leftover handles hang on purpose).

::: warning
Do not silently `return` on failure with exit code 0—CI treats that as success. Throw or let `run` return a non-zero code.
:::

## run with an explicit command

`app.run()` parses and runs one command, returning the exit code. With no args it reads `process.argv` (same as `npx aomex cache:warm`); tests and scripts can pass the command name and args without mutating argv:

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

## language

CLI has **no** Accept-Language: `language` is a string only (`en-US`, `zh-CN`), like Web’s fixed mode—`options()` failures and framework messages use that one language. Do not pass Web’s `{ mode, header }` object.

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'en-US', // [!code highlight]
  mount: [commanders('./src/commanders')],
});
```

Use hyphenated codes, not `en_US`. For Web negotiation see [Web app entry · language](/en/web/#language). Product copy still goes through [Advanced: business i18n](/en/advanced/i18n).

## Compared with Web

| | Web | Console |
| --- | --- | --- |
| Match | method + path | command name |
| Input | query / body / params | `options()` |
| Language | can negotiate per request | fixed only |
| Lifecycle | listen + signal shutdown → `exit` | `run` finishes the job; signals only destroy services |

Business services and mixin middleware work on both sides. Put ops-facing work on Console. Keep DB / third-party access in [services](/en/core/service)/—do not maintain separate HTTP and CLI stacks.

## Next steps

- [Commands](/en/console/commander)
- [CLI options](/en/console/options)
- [Generate OpenAPI](/en/openapi/)
- [Cron](/en/plugins/cron)
