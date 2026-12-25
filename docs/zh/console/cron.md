---
outline: deep
---

# 定时任务 Cron

Cron 让已经写好的 Console 指令**按时间表自动跑**：你平时手敲 `pnpm aomex report:daily`，到点后框架会用同一条指令、同一套 [`options()`](/zh/console/options) 再跑一遍。调度跑在 Console 进程里。HTTP 入口继续只负责 Web。

两个入口分工如下：

- **`crons({ … })`**：挂在 `ConsoleApp` 的 `mount` 上，负责起调度、提供本机管控口，并注册 `cron:start` 等管控指令。
- **`cron(…)`**：挂在某一条指令的 `mount` 上，声明「这条指令什么时候跑」。

先确认能跑 [Console 应用入口](/zh/console/) 的 `pnpm aomex …`，且 `src/cli.ts` 里用 `import.meta.main` 包住了 `run` / `exit`。定时任务复用同一条 `action`，另写一套业务函数只给定时用，手跑和到点的结果会对不上。指令要带参数时，先按 [输入参数](/zh/console/options) 挂好 `options()`。定时传入的 `args` 必须和这套字段名一致。

做完后，你会给一条指令加上每天的计划，用 `pnpm aomex cron:start` 把调度跑起来，并知道每个公开选项怎么配。

## 装包，并在入口挂上 crons()

在**项目根目录**执行：

```bash
pnpm add @aomex/cron
```

`@aomex/cron` 依赖 Console，请确认项目里已有 `@aomex/console`。脚手架若已装过 Cron，可以跳过安装。

打开 `src/cli.ts`。在 `mount` 里同时挂上 `crons({ … })` 和 `commanders('./src/commanders')`。两边的目录要指向同一处，调度才能扫到带了 `cron()` 的指令。

```typescript
// src/cli.ts
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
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

`crons()` 先用上面这份最小配置跑起来。后面再按需补 `store` 和 `child`。

**commanders** 告诉调度去哪个目录（或哪组路径）收集指令文件里的 `cron()` 声明。它是必填项。字符串 `'./src/commanders'` 是最常见写法，与下面的 `commanders('./src/commanders')` 保持一致。目录写错或和 `commanders()` 不是同一处时，`cron:start` 可能扫不到任何计划，进程很快结束，到点也不会跑你的指令。

**port** 是本机管控口。`cron:stats`、`cron:stop` 会连这个端口，查看正在跑的任务、或通知调度停下来。它也是必填项，有效范围是 **1–65535**。选一个本机空闲的高位端口，例如 `9786`。多份环境、多份进程不要共用同一个端口。写成 `0`、`70000` 或小数时，启动 `cron:start` 会报「定时任务使用了无效的服务端口」，进程起不来。端口已被占用时，调度也起不来。

**store** 给多进程之间抢「这一轮谁来跑」用。不传时，默认用当前进程内存，只约束这一台、这一个调度进程。本机只跑一个 Console 调度进程时，可以不写。上了多副本（多个 Pod、多台机器）后，必须换成大家都能访问的存储，否则每个副本到点都会各跑一遍。详见下文 [多副本换共享 store](#多副本换共享-store)。

**child** 给任务子进程设 Node 启动参数（堆上限、线程池等）。它不改 `cron:start` 这个调度进程自己。默认值通常够用，可以不写。单机要并行很多子进程、或某一条任务特别吃内存时再配。每个子字段的用法见 [子进程启动参数 child](#子进程启动参数-child)。

`crons()` 只挂在 `ConsoleApp` 上。挂到 `WebApp` 会把 HTTP 和计划任务入口混在一起。

## 给日报加上每天 9 点

`cron()` 写在指令的 `mount` 里。手跑和定时走同一段 `action`。下面以每天 9:00 发日报为例，打开或新建 `src/commanders/report.cmd.ts`：

```typescript
// src/commanders/report.cmd.ts
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('report:daily', { // [!code focus:7]
  docs: { summary: '发送日报' },
  mount: [cron('0 9 * * *')],
  action: async (ctx) => {
    logger.info(`daily report at ${ctx.cron.scheduleTime.toISOString()}`);
  },
});
```

`cron('0 9 * * *')` 是字符串写法，等价于 `{ time: '0 9 * * *' }`。时间表达式可以先在 [crontab.guru](https://crontab.guru) 上对一下各段含义。

`action` 里的 `ctx.cron` 在手跑时也能读到：三个时间都接近「现在」，`isAlive()` / `isCurrentEpoch()` 为 `true`。这样同一条指令既可以手跑排障，也可以交给调度。`ctx.cron` 各字段见后文。

`create(['flush', 'clear'])` 这种多名指令若也挂了 `cron()`，到点跑的是列出的第一个名字。定时相关的脚本请用这个名字。

## 确认计划，再把调度跑起来

`crons()` 会注册这些管控指令（名字以你本地 `pnpm aomex -h` 为准）：

| 指令          | 做什么                         |
| ------------- | ------------------------------ |
| `cron:start`  | 启动调度，进程会一直挂着       |
| `cron:stats`  | 查看当前正在跑的任务           |
| `cron:stop`   | 通知调度停止                   |
| `cron:eject`  | 打印已收集到的计划列表         |

先确认计划已经被收集到：

```bash
pnpm aomex cron:eject
```

成功时，终端会打出类似下面的一行（前面是规范化后的时间表达式，后面是指令名）：

```text
0 9 * * * aomex report:daily
```

若什么都没打印，检查 `cron()` 是否写在已导出的 Commander 上、目录是否和 `crons({ commanders })` 一致、以及 `disabled` 是否把指令关掉了。一条计划都没有时，`cron:start` 会马上结束，不会挂着等。

再开一个一直不要关的终端，在项目根目录启动调度：

```bash
pnpm aomex cron:start
```

成功时，这个终端会停在那里，不再回到提示符——调度在等下一个时间点。`src/cli.ts` 里的 `await app.run()` 会一直等到调度停下来才返回，然后再 `app.exit()`。这是预期行为。

另开一个终端查看状态：

```bash
pnpm aomex cron:stats
```

若调度没在跑，大概会看到「定时任务未启动，端口：9786」。调度已启动、当前没有任务在跑时，会看到一张空表或只有表头；任务正在跑时，能看到 PID、指令名、计划表达式等列。看完后在这个终端按 Ctrl+C 即可，调度进程继续跑。

要停调度时，另开终端执行：

```bash
pnpm aomex cron:stop
```

也可以在跑着 `cron:start` 的那个终端按 Ctrl+C。半永久循环的任务应在循环里检查存活，见下文 `isAlive()`。

排障时仍可手跑同一条业务指令，不必等下一个整点：

```bash
pnpm aomex report:daily
```

## 时间怎么写

### 字符串 time

用一段 cron 表达式声明计划。必须是 **5 段**（从「分」开始）或 **6 段**（最前面多一段「秒」）。少一段或多一段都会被拒绝。

```typescript
commander.create('report:daily', {
  mount: [cron({ time: '0 9 * * *' })], // [!code highlight]
  action: async () => {
    logger.info('send daily report');
  },
});
```

把日志那一行换成你自己的服务方法。五段 `0 9 * * *` 表示每天 9:00。需要精确到秒时写成六段，例如 `'0 0 9 * * *'`。

写成 `'*/2'` 或 `'* *'` 这种过短的表达式时，收集计划阶段就会报「Cron 表达式无效」，调度起不来。

### 拆成字段

不想记整段表达式时，用对象字段组合。没写的字段：秒默认为 `0`，其余默认为 `*`（表示这一段任意）。

| 字段         | 含义     | 类型提示里的范围 |
| ------------ | -------- | ---------------- |
| `second`     | 秒       | 0–59             |
| `minute`     | 分       | 0–59             |
| `hour`       | 时       | 0–23             |
| `dayOfMonth` | 日       | 1–31             |
| `month`      | 月       | 1–12；`1` 是一月，`12` 是十二月 |
| `dayOfWeek`  | 星期     | 0–6；`0` 为周日，`1` 为周一 |

工作日 9 点到 17 点、每 15 分钟一次：

```typescript
commander.create('heartbeat', {
  docs: { summary: '工作时段心跳' },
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

需要秒级时再补 `second`，例如每 10 秒：`second: '*/10'`。月份按 crontab 习惯从 1 起算，不要写成 JavaScript 的 `Date` 那种 0–11。拿不准时改用字符串 `time`，到 [crontab.guru](https://crontab.guru/) 核对。

## 定时带参 args

定时触发时附带命令行参数，效果等于你手敲这些选项。指令挂了 `options()`，定时跑也要给出同样的字段。`args` 是字符串或数字组成的数组，按你在终端里会敲的顺序排列。

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { cron } from '@aomex/cron';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  docs: { summary: '导出 CSV' },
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

到点后，子进程执行的相当于：

```bash
pnpm aomex export --out /data/nightly.csv --limit 1000
```

`args` 里写成 `--output`，而 `options()` 声明的是 `out`，校验失败，这一轮任务失败，调度本身仍会继续等下一次。字段名与手跑命令保持一致。生产目录 `/data` 要事先存在且进程有写权限。

## 防止重叠 concurrent

`concurrent` 限制同一条计划同时能跑几趟。默认是 `1`。上一轮还没跑完，新到点的触发会去抢执行名额。抢不到最多等 **1 分钟**，并且等到下次触发仍没抢到就放弃这一轮，避免两趟叠在一起。任务一结束，名额马上释放。

不同时间点的任务允许重叠（例如吞吐型导出）时，把 `concurrent` 写成大于 `1` 的数字；完全不限制时写 `'infinity'`。

```typescript
commander.create('reconcile', {
  docs: { summary: '对账' },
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

上一轮经常稍微超时、希望新触发在 1 分钟内再试一次时，保持默认 `1` 即可。

允许同一计划重叠跑：

```typescript
cron({
  time: '0 * * * *',
  concurrent: 'infinity',
});
```

同一到点时刻，全集群最多跑 `concurrent` 趟。等名额的最长时间是固定的。单次任务最多跑多久，看下面的 `stuckTimeout`。

半永久循环若可能拖过下一次触发，下一趟会去抢已经空出来的名额。循环里仍应按 [`isCurrentEpoch()`](#iscurrentepoch-本轮时间窗内做完就收) 在本轮时间窗内收工。

## 卡住超时 stuckTimeout

子进程跑太久还不退出时（死循环、卡在某个 `await`、循环里忘了查是否该停），调度按这个时限强制收尾：先请求进程结束，仍不退出再强制杀掉。

必须大于 0。可以写毫秒数，或 `'10m'`、`'1 hour'` 这种带单位的时长。计时从**子进程启动**算起。

已知这份报表最久大约 40 分钟时，显式封顶，避免僵尸进程一直占着名额：

```typescript
commander.create('report:hourly', {
  docs: { summary: '小时报' },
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

不写 `stuckTimeout` 时也有自动上限：

| 情况 | 行为 |
| --- | --- |
| 调度间隔小于 20 分钟 | 从启动起卡住超过 **20 分钟** 才终止 |
| 调度间隔 ≥ 20 分钟 | **下次触发前**先请求停止；到达下次触发仍未退出再强制终止 |
| 已经到达下次触发 | 本轮不再启动新的子进程 |
| 跑起来后调用了 `isAlive()` 或 `isCurrentEpoch()`（仍未手写 `stuckTimeout`） | 倒计时从现在起按 **20 分钟** 重新计算 |

半永久循环里，每次调用 `isAlive()` 或 `isCurrentEpoch()` 都会把卡住倒计时从现在重新算一遍（返回值是真是假都不影响这次续期）。所以只要循环还在查，就不会被默认的 20 分钟误杀；停查、或卡在某个 `await` 里不再调用时，倒计时才会走到头：

```typescript
commander.create('queue:drain', {
  docs: { summary: '持续消费队列' },
  mount: [
    cron({
      minute: '*',
      stuckTimeout: '10m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    while (ctx.cron.isAlive()) {
      // 每次 isAlive 都续期；若这一轮干活超过 10 分钟，仍会被终止
      logger.info('drain queue');
    }
  },
});
```

写成 `0` 或负数时，收集计划阶段会报「卡住超时无效」，调度起不来。

业务 `action` 已经返回、但进程还因为没关的连接或定时器而不退出时，调度还会再等一小段时间，然后警告并强制结束。这和卡住超时是两条线。正常情况下，让 `action` 做完并让进程自己退出即可。

## 长任务里使用 ctx.cron

定时触发和手跑 CLI 共用 Console 上下文。跑得久的任务里，用 **`ctx.cron`** 看本轮时间，并区分两种存活判断。两种判断用途不同，按场景分开用。

手跑这条指令时，三个时间通常都接近当前时刻，两个判断都为 `true`，所以手跑排障不会因为不在调度窗内而直接退出。

### 三个时间：打日志、做审计

- `scheduleTime`：这一轮计划触发的时间
- `executionTime`：这一轮实际开始执行的时间
- `nextScheduleTime`：下一轮计划触发的时间

`logger.info` 收的是字符串。把时间拼进文案即可：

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

### isAlive()：半永久循环要能停下来

消费队列、轮询外部状态这类一直转到有人喊停的逻辑，用 `while (ctx.cron.isAlive())`。运维执行 `cron:stop` 之后，这里会变成 `false`，循环应退出。从不检查的话，子进程可能一直空转，直到你手动杀进程，或拖到卡住超时被强制终止。

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    logger.info('drain queue');
  }
};
```

### isCurrentEpoch()：本轮时间窗内做完就收

一批工作需要在下一次计划触发之前收尾（对账、扫表）时，每处理一步之前查 `isCurrentEpoch()`。仍为 `true` 表示下一次调度还没到；变成 `false` 就停，把剩下的留给下一轮，避免和下一趟叠在一起。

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

## 子进程会继承哪些启动参数

每条定时任务到点后，会再拉起一个独立的 Node 进程去跑这条指令。你需要知道的行为是：

1. 子进程先原样继承调度进程的 Node 启动参数。你用 `pnpm aomex cron:start` 启动时，脚本里的 `--config-file`、`--env-file-if-exists=.env` 等会带到子进程。
2. 框架不会因为项目根有没有 `node.config.json` 就自动补参数。调度进程自己没带的旗标，子进程也不会凭空出现。所以启动命令（`package.json` 的 `aomex` 脚本）里要带上你需要的 Node 旗标。
3. 然后按 `child` 选项，给子进程追加自己的参数。同名旗标以子进程这份为准。
4. 某一条任务的堆上限、线程池，用 `child` 按字段覆盖。只改调度进程的旗标，无法单独管住其中一条任务。

`package.json` 脚本见 [Console 应用入口](/zh/console/)。

## 子进程启动参数 child

`child` 可以写在 `crons({ child: { … } })` 上，作为所有任务的默认；也可以写在某一条 `cron({ child: { … } })` 上。两边都写时，按字段覆盖：任务上写了的字段用任务的，没写的字段仍用 `crons()` 上的值。

不写 `child` 时，子进程仍会带上一套更省内存的默认值，方便一台机器同时跑多条任务。

| 字段 | 不配时的默认 | 你可以怎么理解 |
| --- | --- | --- |
| `optimizeForSize` | `true` | 优先压低单进程内存，执行会慢一些 |
| `maxOldSpaceSize` | 不额外限制 | 堆上限交给 Node；若调度进程已经带了堆上限旗标，子进程会继承 |
| `uvThreadpoolSize` | `2` | 异步文件、压缩、部分 crypto、`dns.lookup()` 用的线程池大小 |
| `v8PoolSize` | `1` | 后台编译、垃圾回收相关的线程池大小 |
| `mallocArenaMax` | `2` | 限制 Linux glibc 的内存分配区数量，减轻长期运行时内存慢慢涨上去 |

默认就够用时，不必写 `child`。

数字或百分比不合法时，在挂上 `crons()` / `cron()` 的阶段就会抛错，进程起不来。终端里能看到对应字段名和原因。

### optimizeForSize

打开后，子进程优先缩小内存占用，执行速度会下降。默认保持 `true`。某一条任务是 CPU 密集、正则很多、或对单次耗时敏感时，只给这一条设 `false`。

```typescript
cron({
  time: '0 3 * * *',
  child: {
    optimizeForSize: false,
  },
});
```

不想用这套默认、改回完全跟调度进程走时，写成 `'system'`：不再额外开关这项。若调度进程启动时已经带了对应旗标，子进程仍会继承。

```typescript
cron({
  time: '0 * * * *',
  child: {
    optimizeForSize: 'system',
  },
});
```

### maxOldSpaceSize

限制子进程的堆上限。这个值只卡住最多能用多少堆，进程仍按实际使用量占内存。

默认不设置。1 GiB 的小容器、或单机要并行很多子进程时，建议显式加上限，避免单个任务把整机内存吃光。任务本身就要吃很多堆时，把上限提高。

数字表示 MiB，必须是大于 0 的整数。也可以写百分比字符串，例如 `'15%'`，须大于 0 且不超过 100。

全集默认（写在 `src/cli.ts` 的 `crons()` 里）：

```typescript
crons({
  commanders: './src/commanders',
  port: 9786,
  child: {
    maxOldSpaceSize: 512,
  },
});
```

`512` 表示 512 MiB。1 GiB 容器可以这样留出堆以外的余量。

某一条任务需要更大堆时，写在那条 `cron()` 上，覆盖全集的同名字段：

```typescript
commander.create('report:heavy', {
  docs: { summary: '重量级报表' },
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

写成 `0`、小数、`'20 %'`（百分号前有空格）或 `'120%'` 时，进程起不来。

### uvThreadpoolSize

设置子进程里异步文件读写、压缩、部分异步 crypto、`dns.lookup()` 所用的线程池大小。HTTP / TCP 本身不走这个池。

默认 `2`。任务里经常同时做多次上述操作时改成 `4`；并发更高再按实际加到 `8` 或更大。合法范围是 **1–1024** 的整数。

```typescript
cron({
  time: '0 * * * *',
  child: {
    uvThreadpoolSize: 4,
  },
});
```

写成 `'system'` 时，不再改这个值；调度进程若已设置，子进程仍会继承。写成 `0` 或 `1025` 时，进程起不来。

### v8PoolSize

设置子进程后台编译、垃圾回收相关的线程池大小。

默认 `1`。启动时要编译大量模块、或单次批处理明显卡在后台编译 / 回收时，改成 `2` 或 `4`。合法范围是 **1–16** 的整数。

```typescript
cron({
  time: '0 * * * *',
  child: {
    v8PoolSize: 4,
  },
});
```

写成 `'system'` 时，不再额外设置；调度进程若已带对应旗标，子进程仍会继承。写成 `0` 或 `17` 时，进程起不来。

### mallocArenaMax

在 Linux 且使用 glibc 的环境里，限制内存分配区数量，减轻多个子进程长期跑下来内存慢慢涨高的问题。

Linux glibc 上保持默认 `2` 即可。任务里开了很多工作线程、并且分配明显变慢时，改成 `4`。必须是大于 0 的整数。Alpine、macOS 等环境改这个值通常没有收益，可以保持默认。

```typescript
cron({
  time: '0 * * * *',
  child: {
    mallocArenaMax: 4,
  },
});
```

写成 `'system'` 时，不再改这个值；调度进程若已设置，子进程仍会继承。写成 `0` 时，进程起不来。

### 一条任务上覆盖多个字段

个别任务和全集默认不一样时，只改需要改的字段：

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

若 `crons()` 上已经设了 `maxOldSpaceSize: 512`，上面这条会改用 `'50%'`，`optimizeForSize` 和 `uvThreadpoolSize` 也用任务自己的值；没写的 `v8PoolSize`、`mallocArenaMax` 仍用全集值（全集也没写则用默认）。

四项都改回跟调度进程走：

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

## 多副本换共享 store

默认 `store` 是当前进程内存：本机只跑一个调度进程时够用。上了多份副本后，每个进程各自到点都会跑一遍——日报发两封、对账跑两遍，通常就是这个原因。

要多副本一起跑、但同一计划在全集群只按 `concurrent` 抢名额，就给 `crons()` 传入大家共享的 [`Caching`](/zh/core/cache)（常用 Redis）。调度和互斥由这份存储协调，业务 `action` 里不必自己加分布式锁。

若项目里还没有 Redis 适配器，先在项目根目录安装：

```bash
pnpm add @aomex/cache @aomex/cache-redis-adapter
```

脚手架若已有 `src/services/cache.service.ts` 且里面已经是 Redis，直接把这份 `cache` 传给 `store`：

```typescript
// src/cli.ts
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { cache } from '@/services/cache.service';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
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

也可以在 `crons()` 里直接 `new Caching(...)`。本地单进程不必上 Redis。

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

把 `host` / `port` 换成你的 Redis 地址。连不上时，调度无法可靠抢名额，多副本仍可能重复执行。

多副本仍用默认内存 store 时，同一条计划会在每个副本各触发一次。

若你只需要极简定时、可以接受没有进程内互斥，也可以用系统的 crontab 定时执行 `pnpm aomex 某条指令`。需要和 `options()` 共用、需要互斥和 `cron:stats` 管控时，用本页的进程内 Cron。

容器里停调度时，给停止过程留足时间，否则任务可能被立刻掐断。例如 Docker 可把停止等待加长（`docker stop -t 600`），编排里对应加大优雅退出时间。

指令与前缀见 [指令路由](/zh/console/commander)。CLI 参数见 [输入参数](/zh/console/options)。入口见 [Console 应用入口](/zh/console/)。
