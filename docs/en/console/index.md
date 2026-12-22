---
outline: deep
---

# Console app entry

Build a terminal command entry that **shares** the services bag, logger, and validators with Web, but the stage is the CLI. Fits migrations, cache warm-ups, OpenAPI dump, Cron—run and exit, no HTTP port.

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

Put the entry at the project root or under `src/` (`cli.ts` / `cli.js`, …) with `new ConsoleApp` and `await app.run()`. `@aomex/console` **no longer** ships a global `aomex` bin—use the `@aomex/console/bin` subpath: it finds that cli file and sets `AOMEX_RUNTIME=cli`.

Add a local script in `package.json`, then you can run `pnpm aomex …`. `--config-file` loads root `node.config.json`; `.env` loads when present. Cron children inherit these `execArgv` first, then append their own Node flags from [`child`](/en/plugins/cron#child-process-flags-child), so keep the CLI flags on this one script:

```json
{
  "scripts": {
    "aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"
  }
}
```

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const commander = new Commander();
commander.create('hello', {
  action: async () => {
    logger.info('hello from console');
  },
});

// [!code focus:5]
const app = new ConsoleApp({
  logger, // [!code highlight]
  language: 'en-US',
  mount: [commanders([commander])], // [!code highlight]
});

const code = await app.run();
await app.exit(code);

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

```bash
pnpm aomex hello
# or: node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs hello
```

Business code uses the imported `logger` directly (same reference as `ctx.logger`; `ctx.logger` is for third-party and in-app middleware). With `options({ ... })`, `ctx.options` matches your shape. `app.run()` only **runs the command and returns an exit code** (0 = success); it does not destroy services and does not call `process.exit`—easy to assert the return value in tests. For one-shot command entries, call `await app.exit(code)` after `run` (next section).

::: warning
Do not silently `return` on failure with exit code 0—CI treats that as success. Throw or let `run` return a non-zero code.
:::

## run with an explicit command

`app.run()` parses and runs one command, returning the exit code. With no args it reads `process.argv` (same as `pnpm aomex cache:warm`); tests and scripts can pass the command name and args without mutating argv:

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

## exit: destroy services after the command

After the command finishes, Logger, DB, and cache connections often still hold handles, so the event loop never empties and the process hangs. Call **`await app.exit(code)`**: destroy registered `combineServices` / `registerLifecycle`, set `process.exitCode` to the passed `0 | 1`, and emit the **`exit` event**. The framework does **not** call `process.exit`—once handles are gone the process should **exit on its own** with that code; leftover handles keep it hanging so you can diagnose the lifecycle. If destroy throws, it `console.error`s, sets the code to `1`, and emits (no Logger here, so destroy does not lazily reconnect and keep handles).

```typescript
const code = await app.run();
await app.exit(code);
```

Omit `code` on success to **leave** any existing `process.exitCode` alone (still `emit('exit', 0)`); on failure set it to `1`. `SIGINT` / `SIGTERM` / `beforeExit` take that no-arg path so they do not overwrite a failure code you already set. `exit()` is idempotent: a second call does not run `onDestroy` again and finishes only once.

In tests you can `await app.run(...)` and assert the return code without `exit` (the test runner tears the process down). Long-lived entries (for example a [Cron](/en/plugins/cron) scheduler) must **not** call `exit` right after `run`, or services are torn down and scheduling stops.

::: warning
**Avoid** listening for `exit` only to call `process.exit`—that hides “connections / timers not closed” problems and breaks hang diagnostics. If the process hangs, fix `onDestroy` / `registerLifecycle` first. Only use the blunt tool below when you truly must force-exit with a code:

```typescript
app.on('exit', (code) => {
  // code: passed value on a clean finish (or 0 when omitted); 1 if destroy failed
  process.exit(code);
});
```

:::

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

|           | Web                                     | Console                                                                       |
| --------- | --------------------------------------- | ----------------------------------------------------------------------------- |
| Match     | method + path                           | command name                                                                  |
| Input     | query / body / params                   | `options()`                                                                   |
| Language  | can negotiate per request               | fixed only                                                                    |
| Lifecycle | listen + signal shutdown → `exit` event | `app.exit(code)` after `run` → `exit` event; signals / `beforeExit` same path |

Business services and mixin middleware work on both sides. Put ops-facing work on Console. Keep DB / third-party access in [services](/en/core/service)/—do not maintain separate HTTP and CLI stacks.

## Next steps

- [Commands](/en/console/commander)
- [CLI options](/en/console/options)
- [Generate OpenAPI](/en/openapi/)
- [Cron](/en/plugins/cron)
