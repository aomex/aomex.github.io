---
outline: deep
---

# 指令路由

Console 用**指令名**匹配你要跑的活，例如 `hello`、`cache:warm`。你在某个文件里用 `Commander` 登记这些指令，再在 [Console 应用入口](/zh/console/) 的 `mount` 里用 `commanders(...)` 挂上，终端才能跑到。

Web 是每个文件一个 Router，再用 `routers('./src/routers')` 挂上。Console 同一套路：按领域拆文件，入口只负责挂载。

先确认 [Console 应用入口](/zh/console/) 里的 `pnpm aomex hello` 已经能跑，并且 `package.json` 的 `aomex` 脚本指向 `@aomex/console/bin`。`--key` 这类参数见 [输入参数](/zh/console/options)。本页先把指令怎么登记、怎么挂上做完。做完后，项目根目录能跑 `pnpm aomex cache:warm`，`pnpm aomex -h` 里也能看到这条指令。

## 新建一条指令并挂上目录

在 `src/commanders/` 下新建 `cache.cmd.ts`（脚手架约定文件名是 `xxx.cmd.ts`）。把下面整段贴进去。

- **Commander**：一组相关指令的容器。你可以给它加前缀，例如 `cache:`。
- **prefix（前缀）**：拼在指令名前面。`prefix: 'cache:'` 加上 `create('warm')`，对外就是 `cache:warm`。

```typescript
// src/commanders/cache.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'cache:',
});

commander.create('warm', { // [!code focus:11]
  docs: { summary: '预热缓存' },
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
  docs: { summary: '清空缓存' },
  action: async () => {
    logger.info('cache cleared');
  },
});
```

请一定 **`export` 出这个 Commander 实例**。`commanders('./src/commanders')` 会扫目录，把文件里导出的 Commander 收集起来。导出名用 `commander` 即可，和脚手架一致。忘了 `export` 时，文件在、指令却挂不上。

`create` 的第一个参数是指令名。写成字符串数组时，几个名字指向同一条指令：上面的 `flush` 和 `clear` 都会执行同一段 `action`，方便旧脚本名和新名字并存。

`create` 的第二个参数里，这一步先记住：

- `docs.summary`：出现在 `pnpm aomex -h` 的列表标题里。
- `mount`：这条指令自己的中间件。上面挂了 `options({ … })`，所以 `action` 里能读 `ctx.options.key`。
- `action`：真正干活的函数。查库、调第三方仍放到 [服务层](/zh/core/service)，这里只做编排。

`action` 里抛错（包括 `await` 失败）时，这条指令会以失败结束，进程退出码是 `1`。失败时直接 `return`、外面看起来像成功，CI 会当成跑完了。

指令文件写好了，还要在入口里挂上。打开 `src/cli.ts`，改成扫描目录。入口里原先手写的 `hello` 可以拿掉；脚手架自带的 `hello` 若已在 `src/commanders/hello.cmd.ts`，扫目录后仍能跑。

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
  language: 'zh-CN',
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

`commanders('./src/commanders')` 的意思是：到这个目录里找出所有导出的 Commander，挂到应用上。以后你再往这个目录加 `user.cmd.ts`，不用改 `cli.ts`。

也可以传入实例数组，测试或只想挂一部分指令时用：

```typescript
import { commander as cacheCommander } from '@/commanders/cache.cmd';

mount: [commanders([cacheCommander])],
```

目录里有不想扫进去的文件时，可以写成对象。`pattern` 是要扫的路径，`ignore` 是排除项：

```typescript
mount: [
  commanders({
    pattern: ['./src/commanders/*.cmd.ts'],
    ignore: ['./src/commanders/*.spec.ts'],
  }),
],
```

忘了在 `ConsoleApp` 的 `mount` 里写 `commanders(...)` 时，`cache.cmd.ts` 即使写对了，终端里也找不到 `cache:warm`。

## 跑起来，看终端

在**项目根目录**执行：

```bash
pnpm aomex cache:warm --key users
pnpm aomex cache:clear
pnpm aomex -h
```

成功时：

- 第一条会打出类似 `warming users` 的日志。不传 `--key` 时，因为字段是可选的，会打出 `warming all`。
- 第二条会打出 `cache cleared`。`cache:flush` 效果相同。
- `pnpm aomex -h` 的列表里能看到 `cache:warm`、`cache:flush`、`cache:clear`，标题分别是你写的 `summary`。

看某一条指令的选项说明：

```bash
pnpm aomex cache:warm --help
```

配错时：

- 指令名少了前缀，例如敲成 `pnpm aomex warm`：终端提示命令不存在，退出码 `1`。若名字比较接近，还可能看到「你是说 aomex cache:warm 吗？」。
- 前缀漏了冒号：你写成 `prefix: 'cache'` 再 `create('warm')`，对外会变成 `cachewarm`，和文档、脚本里的 `cache:warm` 对不上。

## 用前缀把一组指令收在一起

`prefix` 是构造 Commander 时的可选字符串，默认是空。按领域划分（`cache:`、`user:`、`report:`）可以减少不同文件之间重名，也方便在帮助列表里一眼扫到同一组命令。

```typescript
// src/commanders/user.cmd.ts
import { Commander } from '@aomex/console';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'user:', // [!code highlight]
});

commander.create('sync', {
  docs: { summary: '同步用户资料' },
  action: async () => {
    logger.info('user sync done');
  },
});
```

然后：

```bash
pnpm aomex user:sync
```

一个文件一个 Commander、一个前缀，是最省事的拆法。同一前缀下不要再 `create` 出重复的最终指令名。

## 给整组指令挂同一套中间件

`new Commander({ mount: […] })` 里的 `mount` 会作用在这个 Commander 下的每一条指令上。适合「这一组指令都要先做同一件事」——例如都打一行开始日志。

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

`middleware.console` 表示这是挂在 Console 上的中间件。`await next()` 表示继续往后走，最终进入 `action`。这里 `ctx.input.command` 是当前指令名（已经带上前缀）。

单条指令自己的 `mount`（例如这条指令才需要的 `options()`）写在 `create` 的第二个参数里。中间件概念见 [中间件](/zh/core/middleware)。

## 帮助文案 docs

`--help` 列表里的标题来自 `docs.summary`。更长的说明写在 `docs.description`，可以换行；执行 `pnpm aomex 指令名 --help` 时会看到这段说明。字段级说明写在 [options() 的规则](/zh/console/options) 上，两边互补。

先把下面这段贴进对应的 Commander 文件，确认 `--help` 能看到说明。文件顶部需要已经 `import { logger } from '@/services/logger.service'`。真正生成报表的逻辑放到 [服务层](/zh/core/service)。

```typescript
commander.create('report:monthly', {
  docs: { // [!code focus:8]
    summary: '生成上月报表',
    description: `
从数仓拉取上月汇总并写入 exports/。

不加额外参数时处理全部租户。
`,
  },
  action: async () => {
    logger.info('monthly report');
  },
});
```

某条指令不想出现在帮助列表里时，把 `docs.showInHelp` 设为 `false`。指令本身仍可执行，只是 `pnpm aomex -h` 不列出它。适合内部排障指令。这时再敲 `pnpm aomex debug:dump --help`，会提示找不到这条指令的用法。下面片段同样需要文件顶部已经引入 `logger`。

```typescript
commander.create('debug:dump', {
  docs: {
    summary: '导出调试信息',
    showInHelp: false, // [!code highlight]
  },
  action: async () => {
    logger.info('debug dump');
  },
});
```

`showInHelp` 默认为 `true`，普通业务指令不用写这一项。

## 按环境关掉某条指令

`disabled: true` 时，这条指令不会注册：帮助列表里没有，终端执行也会提示命令不存在。默认是 `false`。适合用环境变量做特性开关，出问题可以先关掉再发版。

```typescript
commander.create('sync', {
  disabled: process.env['FEATURE_SYNC'] !== '1', // [!code highlight]
  docs: { summary: '同步外部数据' },
  action: async () => {
    logger.info('sync done');
  },
});
```

本地要跑这条指令时，先在当前终端设好环境变量再执行，例如 `FEATURE_SYNC=1 pnpm aomex sync`（具体写法随你的 shell 而定）。变量没设成 `1` 时，你会看到命令不存在。

## 和定时、OpenAPI 共用入口

定时任务和手跑共用同一条指令：在 `create` 的 `mount` 里再挂 `cron({ … })`，见 [定时任务 Cron](/zh/console/cron)。定时传入的参数也要走同一套 `options()`。

把 OpenAPI 写成文件：在 `ConsoleApp` 的 `mount` 里同时挂 `openapi({ … })` 和 `commanders('./src/commanders')`，见 [生成OpenAPI](/zh/openapi/)。

参数怎么声明，见 [输入参数](/zh/console/options)。入口与退出码见 [Console 应用入口](/zh/console/)。
