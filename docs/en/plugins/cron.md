---
outline: deep
---

# Cron scheduled tasks

Run existing commands on a schedule in the Console process: manual `aomex report:daily` and cron triggers use the **same** action and `options()`. `crons()` starts the scheduler and control HTTP port; `cron()` on a command’s mount declares the schedule. Multiple replicas need a shared store or jobs fire repeatedly.

```bash
pnpm add @aomex/cron
```

## Mount `crons()` on ConsoleApp

`crons()` starts the scheduler in the Console process: it scans commands under `commanders` that have `cron()`, and at schedule time runs the action through the same path as the CLI. It also exposes a local HTTP control port (`port` is required). **Console only**—do not mount on WebApp.

::: warning
Mounting on `WebApp.mount` mixes HTTP and scheduled entrypoints—keep them separate.
:::

```typescript
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'en-US',
  mount: [
    // [!code focus:7]
    crons({
      commanders: './src/commanders', // [!code highlight]
      port: 9786,
    }),
    commanders('./src/commanders'),
  ],
});
```

`commanders` must be the **same directory** as `commanders()` below so the scheduler can find `cron()`. `port` is for local status and stop (valid range 1–65535).

Child tasks **inherit** the scheduler process’s `process.execArgv` as-is (`--config-file`, `--env-file`, `--import`, etc.); the framework no longer auto-adds flags based on `node.config.json` in cwd. Pass the Node flags you need when starting the Cron process in scripts / launch commands so children get them too.

Declare the schedule on the command (same file as [command routing](/en/console/commander) is fine):

```typescript
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';

export const commander = new Commander();

commander.create('report:daily', {
  // [!code focus:6]
  mount: [cron('0 9 * * *')], // [!code highlight]
  action: async (ctx) => {
    await sendReport();
  },
});
```

String form equals `{ time: '...' }` (five fields from minute, or six with seconds). Use field objects when you do not want to memorize full expressions (omitted fields default to `*` / second field defaults to `0`):

```typescript
commander.create('heartbeat', {
  mount: [
    cron({
      // [!code focus:4]
      minute: '*/15',
      hour: '9-17',
      dayOfWeek: '1-5', // Mon–Fri, every 15 minutes during work hours
    }),
  ],
  action: async () => {
    await ping();
  },
});
```

When the same schedule may **overlap runs** (for example throughput-style exports), raise `concurrent` or set `'infinity'`:

```typescript
cron({
  time: '0 * * * *',
  concurrent: 'infinity', // [!code highlight]
});
```

Operation: the process often runs as a long-lived service; you can still run the same command through the `aomex` CLI for troubleshooting. `crons()` also registers control subcommands (such as `cron:stats`, `cron:stop`, etc.—see package `--help`).

## Long jobs: `ctx.cron`

Scheduled actions share Console context with manual CLI runs. In long-running jobs, **ctx.cron** gives you this round’s schedule times and two different “still alive” checks—**use them separately**, do not mash them into one loop condition.

- `scheduleTime` / `executionTime` / `nextScheduleTime`: logging and audit
- `isAlive()`: respond to ops stop
- `isCurrentEpoch()`: whether this schedule window has not expired yet

Each call to `isAlive()` / `isCurrentEpoch()` also **restarts** the stuck-timeout countdown from now (the return value does not affect renewal)—semi-permanent loops that keep checking will not be killed by the default stuck timeout by mistake.

For audit logs in cron tasks, read the three `Date` values directly (on manual CLI runs they are usually all close to `now`):

```typescript
import { logger } from '@/services/logger.service';

commander.create('report:daily', {
  mount: [cron('0 9 * * *')],
  action: async (ctx) => {
    logger.info({
      scheduleTime: ctx.cron.scheduleTime.toISOString(),
      executionTime: ctx.cron.executionTime.toISOString(),
      nextScheduleTime: ctx.cron.nextScheduleTime.toISOString(),
    });
    await sendReport();
  },
});
```

### `isAlive()`: semi-permanent loops listen for stop

Queue draining, polling external state—“run until someone says stop”—use `while (ctx.cron.isAlive())`. After ops runs `cron:stop` it becomes `false` and the loop should exit; without checks the child may spin until you kill it manually or stuck timeout fires.

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    // [!code highlight]
    await drainQueue();
  }
};
```

### `isCurrentEpoch()`: finish inside this window

Work that must wrap up before the next scheduled trigger (reconcile, table scan)—check `isCurrentEpoch()` before each step: while still `true`, the next schedule has not arrived; when `false`, stop and leave the remainder for the next round to avoid overlapping with the next cron run.

```typescript
action: async (ctx) => {
  for (const chunk of chunks) {
    if (!ctx.cron.isCurrentEpoch()) {
      // [!code highlight]
      break;
    }
    await processChunk(chunk);
  }
};
```

## Overlap control: `concurrent` and `waitingTimeout`

Long jobs default to **`concurrent: 1`**: while a run is still active, new triggers go into a wait pool and retry for a slot; after **`waitingTimeout`** the trigger is dropped—no pile-up. Raise `concurrent` or set `'infinity'` when overlaps across schedule times are OK.

`waitingTimeout` defaults to **`10s`**; you can use milliseconds or duration strings like `30s` / `1m`; **`0`** means no wait (drop immediately if no slot). It governs **waiting for execution rights**, not how long the child runs—runtime limits are under [stuck timeout `stuckTimeout`](#stuck-timeout-stucktimeout) below.

When the previous run often runs slightly past the tick and you want new triggers to wait longer:

```typescript
commander.create('reconcile', {
  mount: [
    cron({
      // [!code focus:5]
      time: '*/5 * * * *',
      concurrent: 1,
      waitingTimeout: '30s', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    await reconcile();
  },
});
```

Explicitly skip queuing (drop the tick if no slot):

```typescript
cron({
  time: '0 * * * *',
  concurrent: 1,
  waitingTimeout: 0, // [!code highlight]
});
```

## Scheduled CLI args

When cron runs need CLI arguments, use **`args`**—they go through the same [options()](/en/console/options) validation as manual runs; field names must align:

```typescript
import { cron } from '@aomex/cron';
import { options } from '@aomex/console';
import { rule } from '@aomex/common';

commander.create('export', {
  mount: [
    cron({
      // [!code focus:6]
      time: '0 2 * * *',
      args: ['--out', '/data/nightly.csv', '--limit', '1000'], // [!code highlight]
    }),
    options({
      out: rule.string(),
      limit: rule.int().min(1).default(100),
    }),
  ],
  action: async (ctx) => {
    await exportCsv(ctx.options);
  },
});
```

## Stuck timeout `stuckTimeout`

When a child runs too long without exiting (infinite loop, stuck on an `await`, business code forgot to check `isAlive`), the scheduler forces shutdown per **stuckTimeout**: `SIGTERM` first, then `SIGKILL`. The timer starts when the **child starts**; must be greater than 0; milliseconds or strings like `10m`, `1 hour`.

When you know “this report takes at most 40 minutes”, cap it explicitly so a zombie does not hold the slot:

```typescript
commander.create('report:hourly', {
  mount: [
    cron({
      // [!code focus:5]
      time: '0 * * * *',
      stuckTimeout: '45m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    await heavyReport();
  },
});
```

Each **`isAlive()` / `isCurrentEpoch()`** call in semi-permanent loops resets the stuck countdown from now (return value does not affect renewal). So loops that keep checking alive will not die on the default 20 minutes; when you stop calling or deadlock inside `await` without calling again, the countdown eventually wins:

```typescript
commander.create('queue:drain', {
  mount: [
    cron({
      minute: '*',
      stuckTimeout: '10m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    while (ctx.cron.isAlive()) {
      // [!code highlight]
      // Each isAlive renews; stuck inside drainQueue > 10m still gets killed
      await drainQueue();
    }
  },
});
```

**Without** an explicit `stuckTimeout`, defaults apply:

| Case                                                                           | Behavior                                                                                                                                                                |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schedule interval **less than** 20 minutes                                     | Kill if stuck **more than 20 minutes** from start                                                                                                                       |
| Schedule interval **≥** 20 minutes                                             | Exit **10 seconds before** the next trigger; if already in that window when acquiring a slot, skip this round—**do not** start a child and release the slot immediately |
| After start, calls `isAlive()` / `isCurrentEpoch()` (no custom `stuckTimeout`) | Reset countdown to **20 minutes** from now                                                                                                                              |

If the process keeps the event loop alive after business work ends, the scheduler starts another forced-termination path (warn then kill)—separate from stuck timeout; normal actions should finish and let the process exit cleanly.

## Multi-replica: shared store

Default `store` is in-process `Caching` (memory)—fine for a single Console process. With multiple pods / hosts, each replica fires on schedule—duplicate daily reports and double reconcile runs often start here.

For multiple replicas but cluster-wide `concurrent` slots, give `crons()` a **shared `Caching`** (often Redis). Scheduling and mutual exclusion use the store; business actions do not need custom distributed locks.

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

crons({
  commanders: './src/commanders',
  port: 9786,
  store: new Caching(
    // [!code highlight]
    new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }),
  ),
});
```

::: warning
With multiple replicas on the default in-memory store, the same cron runs **once per** replica. A single local process does not need Redis.
:::

| Approach                           | When                                              |
| ---------------------------------- | ------------------------------------------------- |
| In-process `@aomex/cron`           | Shares with `options()`, mutex and control port   |
| System crontab calling `aomex xxx` | Minimal scheduling; OK without in-process locking |

## Next steps

- Commands and aliases: [Command routing](/en/console/commander)
- CLI parameters: [Input options](/en/console/options)
- Console entry: [Console app](/en/console/)
