---
outline: deep
---

# Input options

In the terminal you write flags such as `--out ./a.csv` and `-d 2024-01-01`. `options()` collects them into **`ctx.options`**, using the same [validators](/en/validators/) as Web query / body. After validation, `ctx.options.limit` is already a number, so you do not call `Number(...)` yourself. If validation fails, the command never enters `action`, and the process exits with a non-zero code.

The command line can pass almost only flat strings. Prefer splitting a nested structure into several flat fields. Stuffing JSON into one string and calling `JSON.parse` yourself loses both types and failure messages.

First confirm `pnpm aomex …` already runs from the [Console app entry](/en/console/), and that you can `create` a command under `src/commanders/` as on [Command routing](/en/console/commander). Shared `optional()`, `default()`, and `min()` forms are on [Common chains](/en/validators/chain). This page covers how they work on the command line. When you are done, a successful export prints a start log; if you omit or mistype a flag on purpose, you can match the validation message and exit code `1`.

## Attach options() to export

Create `export.cmd.ts` under `src/commanders/` (create the directory first if it does not exist). Paste the whole block below. Confirm `src/cli.ts` already has `commanders('./src/commanders')` in `mount`.

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  docs: { summary: 'Export CSV' },
  mount: [
    options( // [!code focus:13]
      {
        out: rule.string().docs({ description: 'Output path' }),
        date: rule.date('yyyy-MM-dd').optional(),
        limit: rule.int().min(1).default(100),
        verbose: rule.boolean().default(false),
      },
      {
        out: ['o'],
        date: ['d'],
        verbose: ['v'],
      },
    ),
  ],
  action: async (ctx) => {
    const { out, date, limit, verbose } = ctx.options;
    if (verbose) {
      logger.info(`export start out=${out} date=${date} limit=${limit}`);
    }
    logger.info(`would write ${limit} rows to ${out}`);
  },
});
```

`options()` takes two arguments:

1. **Field table**: each key is the long option name on the command line. `out` is `--out`, `limit` is `--limit`.
2. **Alias table (optional)**: `out: ['o']` means `-o` and `--out` write the same field. Aliases are expanded before validation, so the short and long forms do not become two fields.

After you attach it, the shape of `ctx.options` matches the field table:

- `out` is a required string. If the command line has no `--out`, validation fails.
- `limit` has `default(100)`, so omitting it still gives the number `100`. The type always includes this field.
- `verbose` defaults to `false`. Writing `--verbose` or `-v` on the command line makes it `true`.
- `date` is optional. If you pass `2024-01-01` in the right format, validation succeeds and the value is a `Date`. If you omit it, the value is `undefined`.

`rule.int().min(1)` means limit must be an integer ≥ 1. For page numbers and counts that start at 1, putting `min(1)` on the rule is more reliable than checking after you enter `action`.

Field copy uses `docs({ description: '…' })` and appears in `pnpm aomex export --help`. Rule chains themselves are on [Common chains](/en/validators/chain). Date formats are on [rule.date()](/en/validators/rules/date).

Do not parse `process.argv` yourself in `action`. That path has no types, and a validation failure will not become a shared non-zero exit.

## Run it, then pass a bad value on purpose

In the **project root**:

```bash
pnpm aomex export --out ./a.csv -d 2024-01-01 --limit 50 -v
pnpm aomex export --help
```

The first command includes `-v`. On success the terminal prints info lines similar to the following (layout depends on the Logger transports), then the prompt returns with exit code `0`:

```text
export start out=./a.csv date=... limit=50
would write 50 rows to ./a.csv
```

If you omit `--limit`, `ctx.options.limit` is `100`. If you omit `-v`, `verbose` is `false`, and the first start line above is not printed.

`pnpm aomex export --help` lists `out` / `date` / `limit` / `verbose`, the aliases `-o`, `-d`, and `-v`, and the default `100` for `limit`.

Omit the required `--out` on purpose:

```bash
pnpm aomex export --limit 50
echo $?
```

Then **`action` does not run**, so you will not see `would write …`. With `language: 'en-US'`, the terminal shows an error-level log similar to:

```text
out is required
```

`echo $?` prints `1`. In CI, assert the exit code. Do not only look for a line of text.

Then try a type error: set limit to `0` (the rule requires at least 1):

```bash
pnpm aomex export --out ./a.csv --limit 0
```

The terminal shows an error similar to `limit is outside the allowed numeric range`, and the exit code is still `1`. Change `--limit` to `50`, or omit it (the default 100), and the command runs again.

The language code chooses which language these messages use. See [Console app entry · language](/en/console/#language).

## How to pass a boolean flag

`rule.boolean()` on the command line usually works like this:

- Write `--verbose` or `-v`: you get `true`
- Omit it: if you set `default(false)`, you get `false`
- To turn it off explicitly, write `--no-verbose` (you get `false`)

Add `verbose` to the field table already in your file. The short command below is enough to confirm the switch:

```typescript
commander.create('export', {
  mount: [
    options({
      verbose: rule.boolean().default(false), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    logger.info(`verbose=${ctx.options.verbose}`);
  },
});
```

This block is longer than four lines, so highlight marks the default. If you neither set `default(false)` nor write `optional()`, omitting `--verbose` fails as a required field.

## Migration script: direction, steps, dry run

Database migrations and batch jobs often need three flags: which way to migrate, how many steps, and whether this is a dry run that does not write. Declare them with `rule.enum()` and `rule.boolean()` inside `options()`. Manual runs and CI pass the same `--dry-run`. A validation failure exits non-zero, which is more reliable than parsing strings in `action`.

Create `src/commanders/migrate.cmd.ts`:

```typescript
// src/commanders/migrate.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('migrate', {
  docs: { summary: 'Run database migrations' },
  mount: [
    options({ // [!code focus:5]
      direction: rule.enum(['up', 'down'] as const).default('up'),
      steps: rule.int().min(1).optional(),
      dryRun: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => {
    const { direction, steps, dryRun } = ctx.options;
    if (dryRun) {
      logger.info(`dry-run direction=${direction} steps=${steps ?? ''}`);
      return;
    }
    logger.info(`migrate direction=${direction} steps=${steps ?? 'all'}`);
  },
});
```

```bash
pnpm aomex migrate --dry-run
pnpm aomex migrate --direction down --steps 1
```

With `--dry-run` you only get the dry-run log; the real migrate path after that does not run. `--direction` must be `up` or `down`. Writing `sideways` fails validation, exit code `1`.

Put the real database work in the [service layer](/en/core/service). The `logger.info('migrate …')` above is a placeholder so you can confirm the arguments arrived first.

## Share the same options with Cron

When [Cron](/en/console/cron) fires, it concatenates `args` into the same command line you would type by hand, then runs the **same** `options()`. Field names and types must match `pnpm aomex export --out …`. Otherwise the schedule can fire and still fail at validation.

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { cron } from '@aomex/cron';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  mount: [
    cron({
      time: '0 2 * * *',
      args: ['--out', '/data/nightly.csv', '--limit', '1000'], // [!code highlight]
    }),
    options({
      out: rule.string(),
      limit: rule.int().min(1).default(100),
    }),
  ],
  action: async (ctx) => {
    logger.info(`export out=${ctx.options.out} limit=${ctx.options.limit}`);
  },
});
```

For `cron()` to take effect, Console still needs the scheduler attached. See [Cron](/en/console/cron). Names in `args` must be `out` and `limit`. Writing `--output` does not match `out` in `options()`. The production directory `/data` must already exist, and the process must have write permission.

Cron `args` and manual scripts use the same option names. Split nested structures into flat fields. Locally, use `--help` to check fields. On failure, read the exit code and the validation message.

How to split command files and add prefixes is on [Command routing](/en/console/commander). Rule chains are on [Common chains](/en/validators/chain) and [Validators](/en/validators/).
