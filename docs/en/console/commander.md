---
outline: deep
---

# Command routing

Define Console **verb phrases** (e.g. `cache:warm`), not HTTP method + path. Multiple commands can share one Commander and prefix—mirrors Web `Router` + `routers()`.

```typescript
// src/commanders/cache.cmd.ts
import { logger } from '@/services/logger.service';

import { Commander, commanders, ConsoleApp, options } from '@aomex/console';
import { rule } from '@aomex/common';

export const commander = new Commander({
  prefix: 'cache:', // [!code highlight]
});

commander.create('warm', {
  docs: { summary: 'Warm cache' },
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
  action: async (ctx) => {
    logger.info('cache cleared');
  },
});

// ConsoleApp.mount
commanders('./src/commanders');
// or commanders([commander])
```

```bash
aomex cache:warm --key users
aomex cache:clear
```

With `options({ ... })`, `ctx.options` matches the field table (same `rule` as Web query/body). The `action` return value participates in exit semantics; async errors bubble per framework rules.

`create` shape:

```typescript
commander.create(commandName | string[], {
  disabled?: boolean;
  mount?: ConsoleMiddleware[];
  docs?: { summary?: string; description?: string };
  action: (ctx) => any;
});
```

Names join the constructor `prefix`; `disabled: true` skips registration (handy for env toggles).

## prefix

`prefix` is the command name prefix: after `new Commander({ prefix: 'cache:' })`, `create('warm')` is `aomex cache:warm`. Domain prefixes (`cache:`, `user:`) reduce cross-file collisions and group related commands in `--help`.

When nothing matches, the app usually exits **non-zero** and prints help—assert exit codes in CI, not only stdout. Forgetting `commanders(...)` on `ConsoleApp.mount` means commands never register.

## commanders registration

| Style | Notes |
| --- | --- |
| `commanders('./dir')` | Directory as registry, fewer imports |
| `commanders([a, b])` | Tests or partial mounts |
| One domain per file | `cache.cmd.ts`, `user.cmd.ts` |
| Share with Cron | Cron and manual runs share file and `action`; Cron `args` must use the same `options()`, see [Cron](/en/console/cron) |
| OpenAPI to disk | `openapi()` beside `commanders()` on Console `mount`, see [Generate OpenAPI](/en/openapi/) |

## docs and disabled

`docs.summary` is the `--help` list title; long text in `docs.description` (may include newlines), complementary to [options](/en/console/options) field docs. Use the first parameter array on `create` for legacy aliases (`flush` / `clear`).

```typescript
commander.create('report:monthly', {
  docs: {
    summary: 'Generate last month report',
    description: `
Pull last month aggregates from the warehouse and write to exports/.

Without options: all tenants; with --tenant: one tenant only.
`,
  },
  action: async (ctx) => {
    await buildMonthlyReport();
  },
});
```

Feature flag:

```typescript
commander.create('sync', {
  disabled: process.env['FEATURE_SYNC'] !== '1', // [!code highlight]
  action: async (ctx) => {
    await runSync();
  },
});
```

## Next steps

- Validated args: [Console options](/en/console/options)
- Scheduling: [Cron](/en/console/cron)
- Entry and exit codes: [Console app](/en/console/)