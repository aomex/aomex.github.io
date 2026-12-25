---
outline: deep
---

# Cron scheduled tasks

Cron runs Console commands you already wrote **on a schedule**: you type `pnpm aomex report:daily` by hand during the day, and at the scheduled time the framework runs the same command with the same [`options()`](/en/console/options). The scheduler lives in the Console process. The HTTP entry still serves Web only.

The two APIs split the work:

- **`crons({ … })`**: attached on `ConsoleApp` `mount`. It starts the scheduler, opens a local control port, and registers control commands such as `cron:start`.
- **`cron(…)`**: attached on one command’s `mount`. It declares when that command should run.

First confirm you can run `pnpm aomex …` from the [Console app entry](/en/console/), and that `src/cli.ts` wraps `run` / `exit` in `import.meta.main`. A scheduled task reuses the same `action`. If you write a second business function only for Cron, the manual run and the scheduled run will disagree. If the command takes arguments, attach `options()` first as on [Input options](/en/console/options). The `args` you pass to Cron must use the same field names.

When you are done, one command has a daily schedule, `pnpm aomex cron:start` keeps the scheduler running, and you know how to set each public option.

## Install the package and mount crons() on the entry

In the **project root**:

```bash
pnpm add @aomex/cron
```

`@aomex/cron` depends on Console. Confirm the project already has `@aomex/console`. If the scaffold already installed Cron, you can skip the install.

Open `src/cli.ts`. Attach both `crons({ … })` and `commanders('./src/commanders')` in `mount`. Both directories must point at the same place, or the scheduler cannot find commands that attached `cron()`.

```typescript
// src/cli.ts
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'en-US',
  mount: [
    crons({ // [!code focus:4]
      commanders: './src/commanders',
      port: 9786,
    }),
    commanders('./src/commanders'),
  ],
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

`crons()` runs with this minimal config first. Add `store` and `child` later if you need them.

**commanders** tells the scheduler which directory (or set of paths) to scan for `cron()` declarations in command files. It is required. The string `'./src/commanders'` is the usual form; keep it the same as `commanders('./src/commanders')` below. If the directory is wrong, or it is not the same place as `commanders()`, `cron:start` may find no schedules, the process ends quickly, and your command never runs at the scheduled time.

**port** is the local control port. `cron:stats` and `cron:stop` connect to this port to list running tasks or tell the scheduler to stop. It is also required, and the valid range is **1–65535**. Pick a free high port on the machine, for example `9786`. Do not share one port across environments or processes. If you write `0`, `70000`, or a decimal, starting `cron:start` reports that Cron is using an invalid server port, and the process does not start. If the port is already taken, the scheduler also fails to start.

**store** is how processes race for “who runs this round”. If you omit it, the default is in-memory on the current process, which only covers this machine and this one scheduler process. If this machine runs a single Console scheduler, you can leave it out. After you run multiple replicas (several Pods, several machines), switch to a store every process can reach. Otherwise every replica runs the job when the time comes. See [Shared store for multiple replicas](#shared-store-for-multiple-replicas) later.

**child** sets Node flags for task child processes (heap limit, thread pool, and so on). It does not change the `cron:start` scheduler process itself. The defaults are usually enough; you can leave it out. Set it when one machine runs many child processes in parallel, or one task uses a lot of memory. Each field is covered under [Child process flags child](#child-process-flags-child).

`crons()` belongs on `ConsoleApp` only. Attaching it to `WebApp` mixes HTTP with the scheduled-task entry.

## Add a daily report at 9:00

`cron()` goes on the command’s `mount`. Manual runs and scheduled runs share the same `action`. The example below sends a daily report at 9:00. Open or create `src/commanders/report.cmd.ts`:

```typescript
// src/commanders/report.cmd.ts
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('report:daily', { // [!code focus:7]
  docs: { summary: 'Send the daily report' },
  mount: [cron('0 9 * * *')],
  action: async (ctx) => {
    logger.info(`daily report at ${ctx.cron.scheduleTime.toISOString()}`);
  },
});
```

`cron('0 9 * * *')` is the string form, the same as `{ time: '0 9 * * *' }`. You can check what each field of a cron expression means on [crontab.guru](https://crontab.guru).

`ctx.cron` is also readable on a manual run: the three times are all close to “now”, and `isAlive()` / `isCurrentEpoch()` are `true`. That way the same command can be run by hand while debugging, or handed to the scheduler. The fields on `ctx.cron` are covered later.

If a command with several names, such as `create(['flush', 'clear'])`, also attaches `cron()`, the scheduled run uses the first name in the list. Scheduled scripts should use that name.

## Confirm the schedule, then start the scheduler

`crons()` registers these control commands (use `pnpm aomex -h` locally as the source of truth):

| Command       | What it does                          |
| ------------- | ------------------------------------- |
| `cron:start`  | Start the scheduler; the process stays up |
| `cron:stats`  | Show tasks that are running now       |
| `cron:stop`   | Ask the scheduler to stop             |
| `cron:eject`  | Print the list of collected schedules |

First confirm the schedule was collected:

```bash
pnpm aomex cron:eject
```

On success the terminal prints a line similar to this (normalized time expression first, then the command name):

```text
0 9 * * * aomex report:daily
```

If nothing prints, check that `cron()` is on an exported Commander, that the directory matches `crons({ commanders })`, and that `disabled` did not turn the command off. When there are no schedules, `cron:start` ends immediately instead of waiting.

Open a terminal you will leave running, and start the scheduler from the project root:

```bash
pnpm aomex cron:start
```

On success that terminal stays there and does not return to the prompt: the scheduler is waiting for the next time. `await app.run()` in `src/cli.ts` waits until the scheduler stops, then `app.exit()`. That is expected.

Open another terminal and check status:

```bash
pnpm aomex cron:stats
```

If the scheduler is not running, you see something like `cron not started with port: 9786`. If the scheduler is running and no task is active, you see an empty table or only the header. While a task is running, you see columns such as PID, command name, and schedule expression. Press Ctrl+C in this terminal when you are done looking. The scheduler process keeps running.

To stop the scheduler, run this in another terminal:

```bash
pnpm aomex cron:stop
```

You can also press Ctrl+C in the terminal that is running `cron:start`. A long-running loop should check liveness inside the loop; see `isAlive()` later.

While debugging you can still run the same business command by hand, without waiting for the next hour:

```bash
pnpm aomex report:daily
```

## How to write the time

### String time

Declare the schedule with one cron expression. It must be **5 fields** (starting at minutes) or **6 fields** (seconds first). One field too few or too many is rejected.

```typescript
commander.create('report:daily', {
  mount: [cron({ time: '0 9 * * *' })], // [!code highlight]
  action: async () => {
    logger.info('send daily report');
  },
});
```

Replace the log line with your own service method. Five fields, `0 9 * * *`, means every day at 9:00. If you need seconds, write six fields, for example `'0 0 9 * * *'`.

If you write a too-short expression such as `'*/2'` or `'* *'`, collecting schedules reports that the Cron expression is invalid, and the scheduler does not start.

### Split into fields

If you do not want to remember the whole expression, combine object fields. Omitted fields: seconds default to `0`; the rest default to `*` (any value for that field).

| Field        | Meaning | Range in the type hints |
| ------------ | ------- | ----------------------- |
| `second`     | Second  | 0–59                    |
| `minute`     | Minute  | 0–59                    |
| `hour`       | Hour    | 0–23                    |
| `dayOfMonth` | Day     | 1–31                    |
| `month`      | Month   | 1–12; `1` is January, `12` is December |
| `dayOfWeek`  | Weekday | 0–6; `0` is Sunday, `1` is Monday |

Weekdays from 9:00 to 17:00, every 15 minutes:

```typescript
commander.create('heartbeat', {
  docs: { summary: 'Heartbeat during work hours' },
  mount: [
    cron({ // [!code focus:5]
      minute: '*/15',
      hour: '9-17',
      dayOfWeek: '1-5',
    }),
  ],
  action: async () => {
    logger.info('heartbeat');
  },
});
```

Add `second` only when you need seconds, for example every 10 seconds: `second: '*/10'`. Months follow crontab and start at 1. Do not use JavaScript `Date` numbering (0–11). If you are unsure, use the string `time` and check it on [crontab.guru](https://crontab.guru/).

## Pass arguments with args

A scheduled run can pass command-line arguments, the same as typing those flags by hand. If the command attached `options()`, the scheduled run must supply the same fields. `args` is an array of strings or numbers, in the order you would type them in the terminal.

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { cron } from '@aomex/cron';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  docs: { summary: 'Export CSV' },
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

When the time comes, the child process runs the equivalent of:

```bash
pnpm aomex export --out /data/nightly.csv --limit 1000
```

If `args` says `--output` while `options()` declared `out`, validation fails, this round of the task fails, and the scheduler still waits for the next run. Keep field names the same as the manual command. The production directory `/data` must already exist, and the process must have write permission.

## Prevent overlap with concurrent

`concurrent` limits how many copies of the same schedule can run at once. The default is `1`. If the previous round is still running, a new trigger races for a slot. If it cannot get one, it waits at most **1 minute**, and if the next trigger still cannot get a slot it gives up this round, so two copies do not stack. When the task finishes, the slot is released immediately.

If tasks at different times may overlap (for example a high-throughput export), set `concurrent` to a number greater than `1`. To remove the limit, write `'infinity'`.

```typescript
commander.create('reconcile', {
  docs: { summary: 'Reconcile' },
  mount: [
    cron({
      time: '*/5 * * * *',
      concurrent: 1, // [!code highlight]
    }),
  ],
  action: async () => {
    logger.info('reconcile');
  },
});
```

If the previous round often runs a little long, and you want a new trigger to retry within 1 minute, keep the default `1`.

Allow the same schedule to overlap:

```typescript
cron({
  time: '0 * * * *',
  concurrent: 'infinity',
});
```

At one scheduled instant, the whole cluster runs at most `concurrent` copies. The wait for a slot is fixed. How long a single run may last is `stuckTimeout` below.

If a long loop can still be running at the next trigger, the next round races for a slot that has already been freed. The loop should still stop inside this round’s window with [`isCurrentEpoch()`](#iscurrentepoch-finish-inside-this-window).

## Stuck timeout: stuckTimeout

If a child process runs too long and still does not exit (an infinite loop, stuck on an `await`, a loop that never checks whether it should stop), the scheduler ends it at this limit: first it asks the process to stop; if it still does not exit, it kills the process.

The value must be greater than 0. You can write milliseconds, or a duration with a unit such as `'10m'` or `'1 hour'`. The clock starts when the **child process starts**.

If you know this report takes about 40 minutes at most, set an explicit cap so a zombie process does not keep a slot:

```typescript
commander.create('report:hourly', {
  docs: { summary: 'Hourly report' },
  mount: [
    cron({
      time: '0 * * * *',
      stuckTimeout: '45m', // [!code highlight]
    }),
  ],
  action: async () => {
    logger.info('heavy report');
  },
});
```

If you omit `stuckTimeout`, there is still an automatic cap:

| Situation | Behavior |
| --- | --- |
| Schedule interval is under 20 minutes | Stop the task only after it has been stuck for more than **20 minutes** from start |
| Schedule interval is ≥ 20 minutes | Request stop **before the next trigger**; if it still has not exited at the next trigger, force-stop |
| The next trigger has already arrived | This round does not start a new child process |
| After start, the task called `isAlive()` or `isCurrentEpoch()` (and you still did not write `stuckTimeout`) | The countdown restarts from now at **20 minutes** |

In a long loop, every call to `isAlive()` or `isCurrentEpoch()` restarts the stuck countdown from now (true or false does not change that renewal). So as long as the loop keeps checking, the default 20 minutes will not kill it by mistake. The countdown only runs out when the loop stops checking, or when it is stuck on an `await` and no longer calls:

```typescript
commander.create('queue:drain', {
  docs: { summary: 'Keep draining the queue' },
  mount: [
    cron({
      minute: '*',
      stuckTimeout: '10m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    while (ctx.cron.isAlive()) {
      // Every isAlive call renews; if this round of work takes more than 10 minutes, it is still stopped
      logger.info('drain queue');
    }
  },
});
```

If you write `0` or a negative number, collecting schedules reports that the stuck timeout is invalid, and the scheduler does not start.

If the business `action` has already returned but the process still does not exit because a connection or timer is open, the scheduler waits a short extra time, then warns and force-stops. That is a separate path from the stuck timeout. In the normal case, let `action` finish and let the process exit on its own.

## Use ctx.cron in a long task

A scheduled run and a manual CLI run share the Console context. In a long task, use **`ctx.cron`** to see this round’s times, and to tell two liveness checks apart. The two checks have different jobs; pick the one that matches the task.

When you run the same command by hand, the three times are usually close to now, and both checks are `true`. A manual debug run will not exit just because it is outside a scheduler window.

### Three times: logs and audit

- `scheduleTime`: when this round was scheduled
- `executionTime`: when this round actually started
- `nextScheduleTime`: when the next round is scheduled

`logger.info` takes a string. Put the times into the message:

```typescript
commander.create('report:daily', {
  mount: [cron('0 9 * * *')],
  action: async (ctx) => {
    logger.info( // [!code highlight]
      `schedule=${ctx.cron.scheduleTime.toISOString()} execution=${ctx.cron.executionTime.toISOString()} next=${ctx.cron.nextScheduleTime.toISOString()}`,
    );
    logger.info('send daily report');
  },
});
```

### isAlive(): a long loop must be able to stop

For work that keeps going until someone asks it to stop, such as draining a queue or polling an external status, use `while (ctx.cron.isAlive())`. After ops run `cron:stop`, this becomes `false`, and the loop should exit. If you never check, the child process can spin until you kill it by hand, or until the stuck timeout force-stops it.

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    logger.info('drain queue');
  }
};
```

### isCurrentEpoch(): finish inside this window

When a batch of work must finish before the next scheduled time (reconcile, scan a table), check `isCurrentEpoch()` before each step. While it is still `true`, the next schedule has not arrived. When it becomes `false`, stop and leave the rest for the next round, so the two rounds do not overlap.

```typescript
action: async (ctx) => {
  const chunks = [1, 2, 3];
  for (const chunk of chunks) {
    if (!ctx.cron.isCurrentEpoch()) { // [!code highlight]
      break;
    }
    logger.info(`process chunk ${chunk}`);
  }
};
```

## Which start flags a child process inherits

When a scheduled task fires, a separate Node process is started to run that command. The behavior you need to know:

1. The child first inherits the scheduler’s Node flags as-is. When you start with `pnpm aomex cron:start`, flags from the script such as `--config-file` and `--env-file-if-exists=.env` are passed to the child.
2. The framework does not add flags just because `node.config.json` exists in the project root. Flags the scheduler itself did not have will not appear on the child. Put the Node flags you need on the start command (the `aomex` script in `package.json`).
3. Then, according to `child`, extra flags are appended for the child. If a flag exists on both, the child’s value wins.
4. Heap limit and thread pool for one task are overridden field by field with `child`. Changing only the scheduler’s flags cannot control one task on its own.

The `package.json` script is on [Console app entry](/en/console/).

## Child process flags child

`child` can go on `crons({ child: { … } })` as the default for every task, or on one `cron({ child: { … } })`. If both are set, fields override: a field written on the task uses the task value; a field not written still uses the value from `crons()`.

If you omit `child`, the child still gets a more memory-sparing default set, so one machine can run several tasks at once.

| Field | Default when omitted | How to think about it |
| --- | --- | --- |
| `optimizeForSize` | `true` | Prefer lower memory per process; execution can be slower |
| `maxOldSpaceSize` | No extra limit | Heap limit is left to Node; if the scheduler already has a heap-limit flag, the child inherits it |
| `uvThreadpoolSize` | `2` | Thread pool size for async file I/O, compression, some crypto, and `dns.lookup()` |
| `v8PoolSize` | `1` | Thread pool size for background compile and garbage collection |
| `mallocArenaMax` | `2` | Limits Linux glibc memory arenas, which reduces slow memory growth on long-running processes |

If the defaults are enough, you do not need to write `child`.

If a number or percentage is illegal, mounting `crons()` / `cron()` throws, and the process does not start. The terminal shows the field name and the reason.

### optimizeForSize

When this is on, the child prefers smaller memory, and execution is slower. The default stays `true`. If one task is CPU-heavy, uses a lot of regex, or is sensitive to single-run time, set `false` on that task only.

```typescript
cron({
  time: '0 3 * * *',
  child: {
    optimizeForSize: false,
  },
});
```

To skip this default and follow the scheduler process completely, write `'system'`: this flag is no longer set extra. If the scheduler was started with the matching flag, the child still inherits it.

```typescript
cron({
  time: '0 * * * *',
  child: {
    optimizeForSize: 'system',
  },
});
```

### maxOldSpaceSize

Caps the child’s heap. This value only limits how much heap it may use. The process still uses memory according to what it actually allocates.

The default is unset. On a small 1 GiB container, or when one machine runs many child processes in parallel, set an explicit cap so one task cannot take the whole machine. If the task itself needs a large heap, raise the cap.

A number is MiB and must be an integer greater than 0. You can also write a percentage string such as `'15%'`, which must be greater than 0 and at most 100.

Cluster default (in `crons()` in `src/cli.ts`):

```typescript
crons({
  commanders: './src/commanders',
  port: 9786,
  child: {
    maxOldSpaceSize: 512,
  },
});
```

`512` means 512 MiB. On a 1 GiB container this leaves room outside the heap.

If one task needs a larger heap, write it on that `cron()` and override the same field from the cluster default:

```typescript
commander.create('report:heavy', {
  docs: { summary: 'Heavy report' },
  mount: [
    cron({
      time: '0 3 * * *',
      child: {
        maxOldSpaceSize: '50%', // [!code highlight]
      },
    }),
  ],
  action: async () => {
    logger.info('heavy report');
  },
});
```

If you write `0`, a decimal, `'20 %'` (a space before the percent sign), or `'120%'`, the process does not start.

### uvThreadpoolSize

Sets the child’s thread pool size for async file I/O, compression, some async crypto, and `dns.lookup()`. HTTP / TCP themselves do not use this pool.

The default is `2`. If the task often does several of those operations at once, change it to `4`. For higher concurrency, raise it to `8` or more based on measurements. The legal range is an integer from **1–1024**.

```typescript
cron({
  time: '0 * * * *',
  child: {
    uvThreadpoolSize: 4,
  },
});
```

If you write `'system'`, this value is not changed; if the scheduler already set it, the child still inherits it. If you write `0` or `1025`, the process does not start.

### v8PoolSize

Sets the child’s thread pool size for background compile and garbage collection.

The default is `1`. If startup compiles a lot of modules, or a batch job clearly waits on background compile / collection, change it to `2` or `4`. The legal range is an integer from **1–16**.

```typescript
cron({
  time: '0 * * * *',
  child: {
    v8PoolSize: 4,
  },
});
```

If you write `'system'`, this is not set extra; if the scheduler already has the matching flag, the child still inherits it. If you write `0` or `17`, the process does not start.

### mallocArenaMax

On Linux with glibc, limits the number of memory arenas and reduces slow memory growth when several child processes run for a long time.

On Linux glibc, keep the default `2`. If the task starts many worker threads and allocation is clearly slower, change it to `4`. The value must be an integer greater than 0. On Alpine, macOS, and similar environments this value usually does not help; you can keep the default.

```typescript
cron({
  time: '0 * * * *',
  child: {
    mallocArenaMax: 4,
  },
});
```

If you write `'system'`, this value is not changed; if the scheduler already set it, the child still inherits it. If you write `0`, the process does not start.

### Override several fields on one task

When a few tasks differ from the cluster default, change only the fields you need:

```typescript
commander.create('report:heavy', {
  mount: [
    cron({
      time: '0 3 * * *',
      child: { // [!code focus:5]
        optimizeForSize: false,
        maxOldSpaceSize: '50%',
        uvThreadpoolSize: 4,
      },
    }),
  ],
  action: async () => {
    logger.info('heavy report');
  },
});
```

If `crons()` already set `maxOldSpaceSize: 512`, this task uses `'50%'` instead. `optimizeForSize` and `uvThreadpoolSize` also use the task’s values. Fields you did not write, `v8PoolSize` and `mallocArenaMax`, still use the cluster values (or the defaults if the cluster did not set them either).

To follow the scheduler process for all four:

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

## Shared store for multiple replicas

The default `store` is memory in the current process. That is enough when this machine runs one scheduler. After you run several replicas, each process still fires the job at the scheduled time: two daily-report emails, two reconcile runs. That is usually the cause.

To run several replicas, but have the same schedule race for slots only up to `concurrent` across the cluster, pass a shared [`Caching`](/en/core/cache) (usually Redis) into `crons()`. Scheduling and mutual exclusion are coordinated by that store. You do not add a distributed lock in the business `action`.

If the project does not have a Redis adapter yet, install it in the project root:

```bash
pnpm add @aomex/cache @aomex/cache-redis-adapter
```

If the scaffold already has `src/services/cache.service.ts` and it already uses Redis, pass that `cache` as `store`:

```typescript
// src/cli.ts
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { cache } from '@/services/cache.service';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'en-US',
  mount: [
    crons({
      commanders: './src/commanders',
      port: 9786,
      store: cache, // [!code highlight]
    }),
    commanders('./src/commanders'),
  ],
});
```

You can also `new Caching(...)` inside `crons()`. A single local process does not need Redis.

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

crons({
  commanders: './src/commanders',
  port: 9786,
  store: new Caching( // [!code highlight]
    new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }),
  ),
});
```

Replace `host` / `port` with your Redis address. If it cannot connect, the scheduler cannot race for slots reliably, and multiple replicas may still run the same job twice.

If multiple replicas still use the default in-memory store, the same schedule fires once on every replica.

If you only need a very simple timer and can live without in-process mutual exclusion, the system crontab can run `pnpm aomex some-command` on a schedule. When you need to share `options()`, need mutual exclusion, and need `cron:stats` control, use the in-process Cron on this page.

When you stop the scheduler in a container, leave enough time for shutdown, or a running task may be cut off immediately. For example Docker can wait longer (`docker stop -t 600`); in an orchestrator, raise the graceful-exit time to match.

Commands and prefixes are on [Command routing](/en/console/commander). CLI arguments are on [Input options](/en/console/options). The entry is on [Console app entry](/en/console/).
