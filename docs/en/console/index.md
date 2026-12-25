---
outline: deep
---

# Console app entry

Console is aomex’s terminal command entry: you type `pnpm aomex some-command` in the project root, the process runs that command, then exits. A [Web app](/en/web/) stays listening on an HTTP port. Console fits database migrations, cache warm-ups, writing OpenAPI to a file, and [Cron](/en/console/cron). Database queries, third-party calls, and cache reads go into the same [service layer](/en/core/service) on both sides. Logs use the same [Logger](/en/core/logger), and argument checks use the same [validators](/en/validators/).

If you do not have a project yet, generate one with [Quick installation](/en/starting/installation). The scaffold requires Node.js `>=26.13.0` and writes `src/cli.ts`, `src/services/logger.service.ts`, and the `aomex` script in `package.json`. The sections below walk those files so you can check them.

Get a `hello` command running first. How to split commands across files is on [Command routing](/en/console/commander). Flags such as `--out` are on [Input options](/en/console/options).

|          | Web                                         | Console                                                                                          |
| -------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Trigger  | Browser or client sends an HTTP request     | You type `pnpm aomex command-name` in the terminal                                               |
| Match    | HTTP method + path (for example `GET /users`) | Command name (for example `hello`, `cache:warm`)                                               |
| Input    | query / body / params                       | Command-line options, collected into `ctx.options` by [`options()`](/en/console/options)         |
| Language | Can negotiate from request headers          | One language code, written in config                                                             |
| After    | The process keeps listening                 | A one-shot command usually `run`s, then `exit`s, then the process ends                            |

## Install packages and add the aomex script

If you created the project yourself and did not use the scaffold, run this in the **project root**. `@aomex/console` peers on `@aomex/common` and `@aomex/logger`; install those too if they are missing:

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

A scaffold project usually already has these packages. You can skip the install.

`@aomex/console` no longer ships a global `aomex` command. The real entry is the subpath **`@aomex/console/bin`**. Open `package.json` in the project root and confirm `scripts` has this line (the scaffold usually already wrote it):

```json
{
  "scripts": {
    "aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"
  }
}
```

- `--config-file`: Node reads `node.config.json` in the project root (the scaffold usually already includes this file).
- `--env-file-if-exists=.env`: loads `.env` in the project root when the file exists; missing `.env` does not error.

Cron child processes first inherit these Node flags from the scheduler, then append their own flags from [`child`](/en/console/cron#child-process-flags-child) on the Cron page. Put the Node flags the CLI needs on this one script.

`@aomex/console/bin` looks for an entry file in the project root or under `src/`. The name can be `cli.ts`, `cli.js`, `cli.mts`, or `cli.mjs`. If none is found, the terminal prints something like:

```text
CLI entry file is not found, Did you forget to create file "cli.ts" or "src/cli.ts"
```

Then confirm the path is `src/cli.ts` (or `cli.ts` in the project root), and that you typed the command in the **project root**.

## Write the entry file and run hello

If `src/cli.ts` does not exist yet, create it under `src/`. Paste the whole block below. This first version writes a `hello` command in the entry file so you can run it immediately. Later you will move commands into `src/commanders/`.

If the scaffold already runs `pnpm aomex hello`, compare with the file below; you do not need to overwrite it. Wrap `app.run()` / `app.exit()` in `import.meta.main` so importing this file from another script does not run the command by accident.

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const commander = new Commander();
commander.create('hello', { // [!code focus:5]
  action: async () => {
    logger.info('hello from console');
  },
});

const app = new ConsoleApp({
  logger,
  language: 'en-US',
  mount: [commanders([commander])],
});

if (import.meta.main) {
  const code = await app.run();
  await app.exit(code);
}

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

In `new ConsoleApp({ logger, language, mount })`, `logger` and `language` are required. If you leave one out, the editor marks it. `mount` is how you attach middleware or commands to the app. Here `commanders([commander])` attaches the command above.

`import.meta.main` is true only when you run this file directly. Then `await app.run()` executes the command from the terminal, and `await app.exit(code)` cleans up. If a test or another script `import`s this module, `import.meta.main` is false, so the command does not run and services are not shut down by accident.

The `declare module` at the end adds types for fields that the global `mount` puts on the context. Nothing is on the context yet, so copy it for now. If you skip it, a field may exist at runtime and still be missing from the types.

Business code uses the `logger` you imported above. `ctx.logger` is the same instance; it is for middleware that only receives `ctx`.

If you do not have a logger yet, create `src/services/logger.service.ts` from [Logger](/en/core/logger), then come back. The path alias `@/` points at `src/`. If you have no alias, use a relative path such as `./services/logger.service.js`.

In the **project root**:

```bash
pnpm aomex hello
```

You can also skip the script and call the same entry. The result is the same:

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs hello
```

On success the terminal prints an info line similar to `hello from console` (the exact format depends on your Logger transports), then the prompt returns. This line confirms the exit code is `0`:

```bash
echo $?
```

Typing `pnpm aomex` or `pnpm aomex -h` with no command name prints the list of registered commands. Adding `--help` to a command prints that command’s option help.

If something is wrong:

- Wrong command name: the terminal prints `Command "xxx" does not exist`, exit code `1`.
- Forgot to attach the command in `mount`: the file has `create`, but the CLI still cannot find the command.
- `src/cli.ts` path or file name is wrong: startup reports that the CLI entry is missing.

When a command fails, the exit code should be non-zero. If it ends quietly and the exit code stays `0`, CI treats that as success. Throw, or let `run` return a non-zero code.

## Do not start HTTP when the Web entry is imported

Console dumping OpenAPI, tests, and other scripts often `import { app } from '@/web'`. If `src/web.ts` calls `app.listen(...)` at the top of the file, running `pnpm aomex openapi` also starts HTTP as a side effect, and the port may already be taken.

Wrap **`app.listen()` in `if (import.meta.main) { … }`**. The process listens only when you run `src/web.ts` directly (for example to start HTTP locally). When Console imports the file, HTTP does not start.

Open `src/web.ts` and change the listen lines to the block below. Leave the earlier `new WebApp({ … })` as it already is in your project:

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000, () => { // [!code --]
  console.log('HTTP server started'); // [!code --]
}); // [!code --]
if (import.meta.main) { // [!code ++]
  app.listen(3000, () => { // [!code ++]
    console.log('HTTP server started'); // [!code ++]
  }); // [!code ++]
} // [!code ++]
```

After the change, `pnpm start` (or however you usually start HTTP) still opens the site. In another terminal, `pnpm aomex -h` should no longer print the HTTP start log. Full OpenAPI dump usage is on [Generate OpenAPI](/en/openapi/).

## logger

`logger` is a [`Logger`](/en/core/logger) instance (`new Logger({ transports })`). After you pass it into ConsoleApp, framework error logs and `ctx.logger` both use this instance.

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger, // [!code highlight]
  language: 'en-US',
  mount: [commanders('./src/commanders')],
});
```

If you omit `logger`, TypeScript errors and the app does not construct. Transports connect on the first log write. `app.exit()` tears them down with the rest of the services.

## language

The CLI has no browser `Accept-Language` header, so `language` is a single language-code string, for example `en-US` or `zh-CN`. That is the same as fixing the whole app to one language: `options()` validation messages, and framework copy such as “command does not exist”, all use that language.

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'en-US', // [!code highlight]
  mount: [commanders('./src/commanders')],
});
```

Write language codes with a hyphen: `en-US`. `en_US` fails the type check. Pass a string language code here. Web’s `{ mode, header }` object is for HTTP. If Web should negotiate from request headers, see [Web app entry · language](/en/web/#language). Your own copy is on [Advanced: business i18n](/en/advanced/i18n).

## mount

`mount` is the list of middleware attached to the whole Console app. If you omit `mount`, the app still constructs, but the terminal has no business commands.

The common entries are:

- `commanders('./src/commanders')`: scan a directory of commands, see [Command routing](/en/console/commander).
- `crons({ … })`: start the scheduler, see [Cron](/en/console/cron).
- `openapi({ … })`: write OpenAPI to a file, see [Generate OpenAPI](/en/openapi/).

If the global `mount` puts fields on the context, keep the `declare module` at the end of the file.

## Run a command: app.run()

`app.run()` parses and runs one command, then returns an exit code: `0` means success, `1` means failure.

With no arguments it reads the current process command line, the same as typing `pnpm aomex cache:warm`. In tests or orchestration scripts you can pass the command name and arguments directly, without changing the command line:

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

`run()` only finishes this one command and returns the exit code. It does not destroy database connections, Logger, or other services, and it does not end the process for you. In tests you can `await app.run('hello')` and assert that the return value is `0` or `1`.

If the command throws, `run()` returns `1`. By default the error is written to the `logger` you passed in. If you already wrote `app.on('error', …)`, the framework does not add that default log; you need to record it in the callback.

## Clean up after the command: app.exit()

After a one-shot command finishes, Logger, the database, and cache connections often still hold handles. The event loop never goes idle, so the process hangs. Call **`await app.exit(code)`**:

1. Destroy registered services (`combineServices` / `registerLifecycle`).
2. Set `process.exitCode` to the `0` or `1` you passed.
3. Emit the app’s **`exit` event**.

The framework does not call `process.exit`. After every handle is released, the process should exit on its own with the code you set. If a connection or timer is still open, the process hangs, which makes the lifecycle easier to find. If destroy throws, the error is printed with `console.error`, the exit code is set to `1`, and the `exit` event still fires. Destroy does not go through Logger, so teardown does not reconnect and hold handles again.

```typescript
if (import.meta.main) {
  const code = await app.run();
  await app.exit(code);
}
```

If you omit `code`: on success it does not rewrite a `process.exitCode` you already set, but it still emits `exit` (the event argument is `0`); on failure it sets the code to `1`. Ctrl+C and process shutdown signals take this no-code path, so they do not overwrite a failure code you set earlier.

You can call `exit()` more than once: cleanup still runs only once.

In tests you usually call only `run()` and do not wait for the process to exit. The test runner can tear the process down.

A [Cron](/en/console/cron) scheduler command (for example `cron:start`) keeps `run()` waiting until the scheduler stops. The order is still: `run` returns, then `exit`. If you `exit` while the scheduler is still running, services are torn down and scheduled tasks stop.

::: warning
Avoid listening for `exit` and then calling `process.exit` to force the process down. That hides “connections or timers were not closed” problems, and a hung process is harder to diagnose. Check the destroy logic of your services first. Use the form below only when you explicitly want to force-exit with a code:

```typescript
app.on('exit', (code) => {
  // code: the value you passed on a clean finish (or 0 if you omitted the code); 1 if destroy failed
  process.exit(code);
});
```

:::

To split commands across files, see [Command routing](/en/console/commander). Command-line flags are on [Input options](/en/console/options). To run the same command on a schedule, see [Cron](/en/console/cron).
