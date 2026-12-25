---
outline: deep
---

# Command routing

Console matches the work you want to run by **command name**, for example `hello` or `cache:warm`. You register those commands with a `Commander` in a file, then attach them with `commanders(...)` in the `mount` of the [Console app entry](/en/console/). Only then can the terminal run them.

Web uses one Router per file, then `routers('./src/routers')` to attach them. Console follows the same habit: split files by domain, and let the entry only attach them.

First confirm `pnpm aomex hello` already runs from the [Console app entry](/en/console/), and that the `aomex` script in `package.json` points at `@aomex/console/bin`. Flags such as `--key` are on [Input options](/en/console/options). This page covers how to register a command and attach it. When you are done, the project root can run `pnpm aomex cache:warm`, and `pnpm aomex -h` lists that command.

## Create a command and attach the directory

Create `cache.cmd.ts` under `src/commanders/` (the scaffold convention is `xxx.cmd.ts`). Paste the whole block below.

- **Commander**: a container for related commands. You can give it a prefix, for example `cache:`.
- **prefix**: prepended to the command name. `prefix: 'cache:'` plus `create('warm')` is `cache:warm` from the outside.

```typescript
// src/commanders/cache.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'cache:',
});

commander.create('warm', { // [!code focus:11]
  docs: { summary: 'Warm the cache' },
  mount: [
    options({
      key: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    logger.info(`warming ${ctx.options.key ?? 'all'}`);
  },
});

commander.create(['flush', 'clear'], {
  docs: { summary: 'Clear the cache' },
  action: async () => {
    logger.info('cache cleared');
  },
});
```

You **must `export` this Commander instance**. `commanders('./src/commanders')` scans the directory and collects Commanders exported from those files. Name the export `commander`, matching the scaffold. If you forget `export`, the file is there but the command is not attached.

The first argument of `create` is the command name. An array of strings means several names point at the same command: `flush` and `clear` above run the same `action`, so an old script name and a new name can live together.

On the second argument of `create`, remember for this step:

- `docs.summary`: the title in the `pnpm aomex -h` list.
- `mount`: middleware for this command only. The example above attaches `options({ … })`, so `action` can read `ctx.options.key`.
- `action`: the function that does the work. Database queries and third-party calls still go in the [service layer](/en/core/service). This function only orchestrates.

If `action` throws (including a failed `await`), the command ends as a failure and the process exit code is `1`. If you `return` on failure and it looks like success from the outside, CI treats the run as finished.

The command file is ready, but you still need to attach it in the entry. Open `src/cli.ts` and switch to scanning the directory. You can drop the handwritten `hello` in the entry. If the scaffold already has `hello` in `src/commanders/hello.cmd.ts`, scanning the directory still runs it.

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console'; // [!code --]
import { commanders, ConsoleApp } from '@aomex/console'; // [!code ++]
import { logger } from '@/services/logger.service';

const commander = new Commander(); // [!code --]
commander.create('hello', { // [!code --]
  action: async () => { // [!code --]
    logger.info('hello from console'); // [!code --]
  }, // [!code --]
}); // [!code --]

const app = new ConsoleApp({
  logger,
  language: 'en-US',
  mount: [commanders([commander])], // [!code --]
  mount: [commanders('./src/commanders')], // [!code ++]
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

`commanders('./src/commanders')` means: find every exported Commander in this directory and attach them to the app. When you later add `user.cmd.ts` to that directory, you do not change `cli.ts`.

You can also pass an array of instances, which is useful in tests or when you only want some commands:

```typescript
import { commander as cacheCommander } from '@/commanders/cache.cmd';

mount: [commanders([cacheCommander])],
```

If the directory has files you do not want scanned, pass an object. `pattern` is the path to scan; `ignore` is what to skip:

```typescript
mount: [
  commanders({
    pattern: ['./src/commanders/*.cmd.ts'],
    ignore: ['./src/commanders/*.spec.ts'],
  }),
],
```

If you forget `commanders(...)` in `ConsoleApp` `mount`, `cache:warm` still will not appear in the terminal even when `cache.cmd.ts` is correct.

## Run it and watch the terminal

In the **project root**:

```bash
pnpm aomex cache:warm --key users
pnpm aomex cache:clear
pnpm aomex -h
```

On success:

- The first command logs something like `warming users`. If you omit `--key`, the field is optional, so you see `warming all`.
- The second command logs `cache cleared`. `cache:flush` does the same.
- `pnpm aomex -h` lists `cache:warm`, `cache:flush`, and `cache:clear`, with the `summary` titles you wrote.

To see one command’s option help:

```bash
pnpm aomex cache:warm --help
```

If something is wrong:

- You omit the prefix, for example `pnpm aomex warm`: the terminal says the command does not exist, exit code `1`. If the name is close, you may also see `Command "warm" does not exist. Did you mean "aomex cache:warm"?`.
- The prefix is missing the colon: you write `prefix: 'cache'` and `create('warm')`, so the public name is `cachewarm`, which does not match `cache:warm` in docs or scripts.

## Group commands with a prefix

`prefix` is an optional string when you construct a Commander. The default is empty. Grouping by domain (`cache:`, `user:`, `report:`) reduces name clashes across files, and the help list is easier to scan for one group of commands.

```typescript
// src/commanders/user.cmd.ts
import { Commander } from '@aomex/console';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'user:', // [!code highlight]
});

commander.create('sync', {
  docs: { summary: 'Sync user profiles' },
  action: async () => {
    logger.info('user sync done');
  },
});
```

Then:

```bash
pnpm aomex user:sync
```

One Commander and one prefix per file is the simplest split. Do not `create` the same final command name twice under the same prefix.

## Share middleware across a group of commands

`mount` on `new Commander({ mount: […] })` runs for every command under that Commander. Use it when the whole group should do the same thing first, for example log a start line.

```typescript
// src/commanders/cache.cmd.ts
import { Commander } from '@aomex/console';
import { middleware } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'cache:',
  mount: [
    middleware.console(async (ctx, next) => { // [!code focus:4]
      logger.info(`start ${ctx.input.command}`);
      await next();
    }),
  ],
});

commander.create('warm', {
  action: async () => {
    logger.info('warming');
  },
});
```

`middleware.console` marks this as Console middleware. `await next()` continues down the chain and eventually reaches `action`. Here `ctx.input.command` is the current command name, already including the prefix.

A single command’s own `mount` (for example `options()` that only this command needs) goes in the second argument of `create`. Middleware is explained on [Middleware](/en/core/middleware).

## Help text: docs

The title in the `--help` list comes from `docs.summary`. Longer copy goes in `docs.description` and can contain line breaks. You see that copy when you run `pnpm aomex command-name --help`. Field-level copy lives on the rules in [options()](/en/console/options). The two complement each other.

Paste the block below into the matching Commander file and confirm `--help` shows the description. The file must already `import { logger } from '@/services/logger.service'` at the top. Real report generation belongs in the [service layer](/en/core/service).

```typescript
commander.create('report:monthly', {
  docs: { // [!code focus:8]
    summary: 'Generate last month’s report',
    description: `
Pull last month’s totals from the warehouse and write them under exports/.

With no extra arguments, every tenant is included.
`,
  },
  action: async () => {
    logger.info('monthly report');
  },
});
```

To hide a command from the help list, set `docs.showInHelp` to `false`. The command still runs; `pnpm aomex -h` simply does not list it. That fits internal debug commands. Typing `pnpm aomex debug:dump --help` then reports that no usage was found for the command. The snippet below also needs `logger` imported at the top of the file.

```typescript
commander.create('debug:dump', {
  docs: {
    summary: 'Dump debug info',
    showInHelp: false, // [!code highlight]
  },
  action: async () => {
    logger.info('debug dump');
  },
});
```

`showInHelp` defaults to `true`. Ordinary business commands do not need this field.

## Turn a command off by environment

When `disabled: true`, the command is not registered: it is missing from the help list, and running it from the terminal reports that the command does not exist. The default is `false`. Use an environment variable as a feature flag so you can turn a command off before a release if something goes wrong.

```typescript
commander.create('sync', {
  disabled: process.env['FEATURE_SYNC'] !== '1', // [!code highlight]
  docs: { summary: 'Sync external data' },
  action: async () => {
    logger.info('sync done');
  },
});
```

To run this command locally, set the environment variable in the current terminal first, for example `FEATURE_SYNC=1 pnpm aomex sync` (the exact form depends on your shell). If the variable is not `1`, you see that the command does not exist.

## Share the entry with Cron and OpenAPI

Scheduled runs and manual runs share the same command: attach `cron({ … })` on that command’s `mount`, see [Cron](/en/console/cron). Arguments passed by the schedule also go through the same `options()`.

To write OpenAPI to a file, attach both `openapi({ … })` and `commanders('./src/commanders')` on `ConsoleApp` `mount`, see [Generate OpenAPI](/en/openapi/).

How to declare arguments is on [Input options](/en/console/options). The entry and exit codes are on [Console app entry](/en/console/).
