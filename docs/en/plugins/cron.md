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
  // [!code focus:7]
  mount: [
    crons({
      commanders: './src/commanders', // [!code highlight]
      port: 9786,
    }),
    commanders('./src/commanders'),
  ],
});
```

`commanders` must be the **same directory** as `commanders()` below so the scheduler can find `cron()`. `port` is for local status and stop (valid range 1–65535).

Child tasks **inherit** the scheduler process’s `process.execArgv` as-is (`--config-file`, `--env-file`, `--import`, etc.); the framework no longer auto-adds flags based on `node.config.json` in cwd. Pass the Node flags you need when starting the Cron process in scripts / launch commands so children get them too. Heap limits and thread pools for a child process itself go through `child` below—changing the scheduler’s flags will not isolate one command.

Declare the schedule on the command (same file as [command routing](/en/console/commander) is fine):

```typescript
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';

export const commander = new Commander();

// [!code focus:6]
commander.create('report:daily', {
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

## Overlap control: `concurrent`

Long jobs default to **`concurrent: 1`**: while a run is still active, a new tick tries to take an execution slot. It waits at most **1 minute**, and **never past the next trigger**—if the slot is still busy then, the tick is dropped. When a run finishes, the slot is released immediately; the next tick does not wait out a leftover lease. Raise `concurrent` or set `'infinity'` when overlaps across schedule times are OK.

At one schedule instant the cluster runs at most `concurrent` times; once that quota is claimed it is not refunded. Wait time for a slot is not configurable; runtime limits stay under [stuck timeout `stuckTimeout`](#stuck-timeout-stucktimeout) below.

When the previous run often finishes slightly late, keep the default so the new tick can retry within that minute:

```typescript
commander.create('reconcile', {
  mount: [
    cron({
      time: '*/5 * * * *',
      concurrent: 1,
    }),
  ],
  action: async (ctx) => {
    await reconcile();
  },
});
```

If a semi-permanent loop may run past the next trigger, the next tick can take the freed slot instead of skipping the whole round because the previous run still “owned” the quota. The loop should still stop in-window with `isCurrentEpoch()`—the scheduler will not trim business work for you.

## Child process flags: `child`

Each scheduled run `spawn`s its own Node child to execute the action. `child` applies only to those children, not to the `cron:start` scheduler. Even if you omit `child`, this library still applies a more memory-tight default set—when many jobs run in parallel, a little less RSS per process lets the machine host more of them.

| Option | Library default if omitted | Maps to |
| --- | --- | --- |
| `optimizeForSize` | `true` | `--optimize-for-size` |
| `maxOldSpaceSize` | not injected | Heap limit left to Node; inherited `--max-old-space-size` / `--max-old-space-size-percentage` from the scheduler still apply |
| `uvThreadpoolSize` | `2` | env `UV_THREADPOOL_SIZE` (libuv’s own default is 4) |
| `v8PoolSize` | `1` | `--v8-pool-size=1` (Node is often 4 when unset) |
| `mallocArenaMax` | `2` | env `MALLOC_ARENA_MAX` (meaningful on Linux glibc) |

If the defaults are enough, skip `child`. To cap heap when many children share one machine, set a global default on `crons()`:

```typescript
crons({
  commanders: './src/commanders',
  port: 9786,
  child: { // [!code focus:3]
    maxOldSpaceSize: 512, // MiB; a 1 GiB container can leave headroom outside the heap
  },
});
```

A number is MiB and must be an integer greater than 0. You can also pass a percentage string such as `'15%'` (greater than 0 and at most 100); that injects `--max-old-space-size-percentage`. `0`, a fraction, `'20 %'`, or `'120%'` throws when you mount `crons()` / `cron()`, and the process will not start.

When one command needs different values, put `child` on that `cron()`. Fields **override** the same names on `crons()`; omitted fields keep the global values:

```typescript
commander.create('report:heavy', {
  mount: [
    cron({
      time: '0 3 * * *',
      child: { // [!code focus:5]
        optimizeForSize: false, // CPU-heavy; prefer speed
        maxOldSpaceSize: '50%',
        uvThreadpoolSize: 4,
      },
    }),
  ],
  action: async () => {
    await heavyReport();
  },
});
```

`optimizeForSize: true` (the default) shrinks per-process RSS and slows execution. For heavy regex or latency-sensitive runs, set `false` to inject `--no-optimize-for-size`.

`uvThreadpoolSize` must be an integer from 1 to 1024. Raise to 4 when the job often does parallel file I/O, compression, async crypto, or `dns.lookup()`; go to 8 or higher if concurrency is higher. HTTP / TCP do not use this pool.

`v8PoolSize` must be an integer from 1 to 16. Use 2 or 4 when startup compiles many modules, or a batch is clearly stuck on background compile / GC.

`mallocArenaMax` must be an integer greater than 0. On Linux glibc the default 2 holds down RSS growth from many arenas; raise to 4 if the job uses many `worker_threads` and native allocation slows down. On Alpine, macOS, and other non-glibc hosts, changing this usually does nothing useful.

To drop this library’s default and follow the scheduler again, set the field to `'system'`: that flag is not injected / that env var is not overwritten. If the scheduler already has the same flag or env var, the child still inherits it.

```typescript
cron({
  time: '0 * * * *',
  child: {
    optimizeForSize: 'system',
    uvThreadpoolSize: 'system',
    v8PoolSize: 'system',
    mallocArenaMax: 'system',
  },
});
```

`child` flags are appended **after** the inherited `execArgv`, so the child’s copy wins for the same Node flag. `UV_THREADPOOL_SIZE` / `MALLOC_ARENA_MAX` also override the values inherited from the scheduler.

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

| Case                                                                           | Behavior                                                                    |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Schedule interval **less than** 20 minutes                                     | Kill if stuck **more than 20 minutes** from start                           |
| Schedule interval **≥** 20 minutes                                             | Send `SIGTERM` **before the next trigger**; `SIGKILL` if still running then |
| Next trigger already reached                                                   | This round no longer takes a slot or starts a child                         |
| After start, calls `isAlive()` / `isCurrentEpoch()` (no custom `stuckTimeout`) | Reset countdown to **20 minutes** from now                                  |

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
