---
outline: deep
---

# 定时任务 Cron

在 Console 进程里按时间表跑已有指令：手敲 aomex report:daily 与定时触发走**同一条** action 和 options()。crons() 起调度与管控口；cron() 挂在具体指令的 mount 上声明计划。多副本要共享 store，否则会重复触发。

```bash
pnpm add @aomex/cron
```

## ConsoleApp 挂 crons()

`crons()` 在 Console 进程里起调度器：扫 `commanders` 目录里带了 `cron()` 的指令，到点用与 CLI 相同的路径执行 action。还提供本机 HTTP 管控口（`port` 必填）。**只挂 Console**，不要挂 WebApp。

::: warning
挂到 `WebApp.mount` 会把 HTTP 与计划任务入口混在一起，应分开。
:::

```typescript
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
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

`commanders` 要和下面的 `commanders()` **同目录**，调度才能扫到 `cron()`。`port` 给本机查状态、停任务用（有效范围 1–65535）。

子任务**原样继承**调度进程的 `process.execArgv`（`--config-file`、`--env-file`、`--import` 等），框架不再根据 cwd 里有没有 `node.config.json` 自动补参数。起 Cron 进程时自己在 scripts / 启动命令里带上需要的 Node 旗标，子任务才会一起带上。

在指令上声明计划（与 [指令路由](/zh/console/commander) 同文件即可）：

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

字符串写法等价 `{ time: '...' }`（五段从分起，或六段含秒）。不想记整段表达式时，用字段组合（未写的字段按 `*` / 秒位默认 `0`）：

```typescript
commander.create('heartbeat', {
  mount: [
    cron({
      // [!code focus:4]
      minute: '*/15',
      hour: '9-17',
      dayOfWeek: '1-5', // 周一到周五，工作时段每 15 分钟
    }),
  ],
  action: async () => {
    await ping();
  },
});
```

同一计划允许**多趟重叠跑**（例如吞吐型导出）时把 `concurrent` 调大，或设 `'infinity'`：

```typescript
cron({
  time: '0 * * * *',
  concurrent: 'infinity', // [!code highlight]
});
```

运行：进程常作为常驻服务；也可只靠 aomex CLI 手跑同一条指令做排障。`crons()` 还会注册管控类子命令（如 `cron:stats`、`cron:stop` 等，以包内 `--help` 为准）。

## 长任务里用 ctx.cron

定时触发的 action 和手跑 CLI 共用 Console 上下文。跑得久的任务里，**ctx.cron** 给出本轮调度时间，以及两种不同用途的存活判断——按场景**分开用**，不要揉进同一个循环条件里硬套。

- `scheduleTime` / `executionTime` / `nextScheduleTime`：打日志、审计用
- `isAlive()`：响应运维叫停
- `isCurrentEpoch()`：本轮时间窗是否还没过期

每次调用 `isAlive()` / `isCurrentEpoch()` 还会把下面的**卡住超时**倒计时从现在重新算一遍（返回值本身不影响续期）——半永久循环只要还在查存活，就不会被默认超时误杀。

定时任务里打审计日志时，可以直接读这三个 `Date`（手跑 CLI 时它们通常都接近 `now`）：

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

### isAlive()：半永久循环要听停

消费队列、轮询外部状态这类「一直转到有人喊停」的逻辑，用 `while (ctx.cron.isAlive())`。运维执行 `cron:stop` 后会变 `false`，循环应退出；不查的话子进程可能空转到你手动杀，也可能拖到卡住超时被强制终止。

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    // [!code highlight]
    await drainQueue();
  }
};
```

### isCurrentEpoch()：本轮窗内做完就收

一批要在「下一次计划触发之前」收尾的工作（对账、扫表），处理每一步前查 `isCurrentEpoch()`：仍为 `true` 说明下一次调度还没到；变 `false` 就收工，把剩余留给下一轮，避免和下一趟 cron 叠车。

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

## 防重叠：concurrent 与 waitingTimeout

长任务默认 **`concurrent: 1`**：上一轮还没跑完，新到点的触发会进等待池，不断尝试抢槽；抢不到就等到 **`waitingTimeout`** 后丢掉，避免叠车。需要不同时间点允许重叠时再把 `concurrent` 调大，或设 `'infinity'`。

`waitingTimeout` 默认 **`10s`**，可写毫秒数或 `30s` / `1m` 这类时长；**`0` 表示不等待**（抢不到立刻丢）。它管的是「等执行权」，不是子进程跑多久——跑多久见下面的 [stuckTimeout](#卡住超时-stucktimeout)。

上一轮经常略超点、希望新触发多等一会儿时：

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

明确不要排队（到点抢不到就跳过）时：

```typescript
cron({
  time: '0 * * * *',
  concurrent: 1,
  waitingTimeout: 0, // [!code highlight]
});
```

## 定时带参 args

定时跑还要带 CLI 参数时，用 **`args`**——会再走一遍与手敲相同的 [options()](/zh/console/options) 校验，字段名必须对齐：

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

## 卡住超时 stuckTimeout

子进程跑太久还不退出（死循环、卡在某个 await、业务忘了查 `isAlive`）时，调度会按 **stuckTimeout** 强制收尾：到点先发 `SIGTERM`，仍不退出再 `SIGKILL`。计时从**子进程启动**算起；必须大于 0，可写毫秒或 `10m`、`1 hour` 这类时长。

已知「这份报表最久 40 分钟」时，显式封顶，避免僵尸占槽：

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

半永久循环里**每次** `isAlive()` / `isCurrentEpoch()` 都会把卡住倒计时从现在重算（返回值本身不影响续期）。所以只要循环还在查存活，就不会被默认 30 分钟误杀；停查或死锁在 `await` 里不再调用时，倒计时才会走到头：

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
      // 每次 isAlive 都续期；卡在 drainQueue 内部超过 10m 仍会被杀
      await drainQueue();
    }
  },
});
```

**不设置** `stuckTimeout` 时也有自动上限：

| 情况                                                                     | 行为                                                                                           |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| 调度间隔 **小于** 30 分钟                                                | 从启动起卡住超过 **30 分钟** 才终止                                                            |
| 调度间隔 **≥** 30 分钟                                                   | 在**下次触发前 10 秒**退出；抢到执行权时若已经进入这 10 秒，本轮放弃、**不启**子进程并立刻放槽 |
| 跑起来后调了 `isAlive()` / `isCurrentEpoch()`（仍未手写 `stuckTimeout`） | 倒计时从现在起按 **30 分钟** 重新算                                                            |

业务结束后进程若还占着事件循环不退出，调度也会另起一段强制终止（先警告再杀），与卡住超时是两条线——正常 action 里把活干完并让进程自然退出即可。

## 多副本换共享 store

默认 `store` 是进程内 `Caching`（memory）：单机 Console 够用。上了多 Pod / 多机后，每个进程各自到点都会跑一遍——日报发两封、对账跑两遍就从这儿来。

要多副本一起跑、但同一计划在全集群只按 `concurrent` 抢槽，就给 `crons()` 换**共享 `Caching`**（常用 Redis）。调度与互斥靠 store 协调，业务 action 不用自己加分布式锁。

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
多副本仍用默认内存 store 时，同一 cron 会在**每个**副本各触发一次。本地单进程不必上 Redis。
:::

| 方式                        | 什么时候用                          |
| --------------------------- | ----------------------------------- |
| 进程内 `@aomex/cron`        | 与 `options()` 共用、要互斥与管控口 |
| 系统 crontab 调 `aomex xxx` | 极简定时、可接受无进程内抢锁        |

## 下一步

- 指令与别名：[指令路由](/zh/console/commander)
- CLI 参数：[输入参数](/zh/console/options)
- Console 入口：[Console 应用](/zh/console/)
