---
outline: deep
---

# Console 应用入口

Console 是 aomex 的终端指令入口：你在项目根目录敲 `pnpm aomex 某条指令`，进程跑完这条指令就退出。[Web 应用](/zh/web/) 一直听着 HTTP 端口；Console 适合数据库迁移、预热缓存、把 OpenAPI 写成文件，以及 [定时任务 Cron](/zh/console/cron)。查库、调第三方、读写缓存，两边都放进 [服务层](/zh/core/service)，日志走同一份 [Logger](/zh/core/logger)，参数校验走同一套 [验证器](/zh/validators/)。

还没有项目时，先按 [快速安装](/zh/starting/installation) 生成一份。脚手架要求 Node.js `>=26.13.0`，并会带好 `src/cli.ts`、`src/services/logger.service.ts`，以及 `package.json` 里的 `aomex` 脚本。下面按文件再对一遍，方便你核对。

先把一条 `hello` 跑通。指令怎么按文件拆开，见 [指令路由](/zh/console/commander)；`--out` 这类开关见 [输入参数](/zh/console/options)。

|          | Web                                      | Console                                                                 |
| -------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| 怎么触发 | 浏览器或客户端发 HTTP 请求               | 你在终端敲 `pnpm aomex 指令名`                                          |
| 怎么匹配 | HTTP 方法 + 路径（如 `GET /users`）      | 指令名（如 `hello`、`cache:warm`）                                      |
| 输入从哪来 | query / body / params                    | 命令行选项，用 [`options()`](/zh/console/options) 收成 `ctx.options`   |
| 语言     | 可按请求头协商                           | 只能写死一种语言码                                                      |
| 跑完之后 | 进程继续听端口                           | 一次性指令通常 `run` 之后再 `exit`，然后进程退出                        |

## 装包，并写好 aomex 脚本

自己新建、没走脚手架时，在**项目根目录**执行。`@aomex/console` 的 peer 是 `@aomex/common` 和 `@aomex/logger`，缺了要一起装：

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

脚手架项目通常已经装好这几项，可以跳过安装。

`@aomex/console` 不再提供全局的 `aomex` 命令。真正的入口是包里的子路径 **`@aomex/console/bin`**。打开项目根目录的 `package.json`，确认 `scripts` 里有这一行（脚手架通常已经写好）：

```json
{
  "scripts": {
    "aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"
  }
}
```

- `--config-file`：让 Node 读项目根的 `node.config.json`（脚手架一般已带这份文件）。
- `--env-file-if-exists=.env`：项目根有 `.env` 就加载；没有也不会报错。

定时任务的子进程会先原样继承调度进程的这些 Node 启动参数，再按 Cron 页的 [`child`](/zh/console/cron#子进程启动参数-child) 追加自己的参数。CLI 需要的 Node 旗标写在这一条脚本里即可。

`@aomex/console/bin` 会在项目根或 `src/` 下找入口文件，名字可以是 `cli.ts`、`cli.js`、`cli.mts`、`cli.mjs`。找不到时，终端会报类似：

```text
CLI entry file is not found, Did you forget to create file "cli.ts" or "src/cli.ts"
```

这时先确认文件路径是 `src/cli.ts`（或项目根的 `cli.ts`），并且你是在**项目根目录**敲的命令。

## 写出入口文件，跑通 hello

如果还没有 `src/cli.ts`，在 `src/` 下新建这个文件。把下面整段贴进去。这里先把一条 `hello` 指令直接写在入口里，方便你马上跑通；后面会把指令拆到 `src/commanders/`。

脚手架若已经能跑 `pnpm aomex hello`，对照下面的文件即可，不必整份覆盖。建议把 `app.run()` / `app.exit()` 包进 `import.meta.main`，被别的脚本 import 时才不会误跑指令。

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
  language: 'zh-CN',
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

`new ConsoleApp({ logger, language, mount })` 里，`logger` 和 `language` 是必填；漏掉时编辑器会直接标红。`mount` 就是把中间件或指令挂到应用上。这里用 `commanders([commander])` 把上面那条指令挂上去。

`import.meta.main` 只有直接跑这份文件时才为真。此时才 `await app.run()` 执行终端里的指令，再 `await app.exit(code)` 收尾。测试或别的脚本 `import` 这份模块时，`import.meta.main` 为假，不会误跑指令、也不会误关服务。

末尾的 `declare module` 给全局 `mount` 往上下文里挂的字段补类型。现在还没往上下文挂字段，先照抄即可；漏写时运行时可能有值、类型里却没有。

业务代码里直接用上面引入的 `logger`。`ctx.logger` 和它是同一份实例，留给只拿得到 `ctx` 的中间件用。

还没有 logger 时，先按 [日志](/zh/core/logger) 建好 `src/services/logger.service.ts` 再回来。路径别名 `@/` 指向 `src/`；没有别名时，改成相对路径，例如 `./services/logger.service.js`。

在**项目根目录**执行：

```bash
pnpm aomex hello
```

也可以不走脚本，直接调同一份入口，效果一样：

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs hello
```

成功时，终端大概会打出一行 info 日志，内容类似 `hello from console`（具体格式取决于你的 Logger 出口），然后进程回到提示符。用下面这行可以确认退出码是 `0`：

```bash
echo $?
```

什么都不跟指令名、只敲 `pnpm aomex` 或 `pnpm aomex -h`，会打印当前已注册的指令列表。给某条指令加 `--help`，会打印这条指令的选项说明。

配错时常见现象：

- 指令名写错：终端打出「命令「xxx」不存在」，退出码是 `1`。
- 忘了把指令挂进 `mount`：文件里写了 `create`，CLI 里仍然找不到这条指令。
- `src/cli.ts` 路径不对或文件名不对：启动时就会报找不到 CLI 入口。

指令失败时，退出码应是非零。静默结束却仍让退出码保持 `0`，CI 会当成成功。应抛错，或让 `run` 得到非零退出码。

## Web 入口不要在 import 时起服

Console 落盘 OpenAPI、测试、别的脚本经常会 `import { app } from '@/web'`。如果 `src/web.ts` 在文件顶层就调用 `app.listen(...)`，你一跑 `pnpm aomex openapi`，HTTP 也会被副作用拉起来，端口可能被占住。

把 **`app.listen()` 包进 `if (import.meta.main) { … }`**。只有你直接跑 `src/web.ts`（例如本地起 HTTP）时才听端口；被 Console import 时不会起服。

打开 `src/web.ts`，把听端口的那几行改成下面这样。前面的 `new WebApp({ … })` 保持你项目里原样：

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000, () => { // [!code --]
  console.log('HTTP 服务已启动'); // [!code --]
}); // [!code --]
if (import.meta.main) { // [!code ++]
  app.listen(3000, () => { // [!code ++]
    console.log('HTTP 服务已启动'); // [!code ++]
  }); // [!code ++]
} // [!code ++]
```

改完后：`pnpm start`（或你平时起 HTTP 的方式）仍能打开站点；再在另一个终端跑 `pnpm aomex -h`，不应该再看到 HTTP 启动日志。OpenAPI 落盘的完整写法见 [生成OpenAPI](/zh/openapi/)。

## logger

`logger` 是 [`Logger`](/zh/core/logger) 实例（`new Logger({ transports })`）。把它传进 ConsoleApp 后，框架打错误日志、以及 `ctx.logger`，都走这一份。

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger, // [!code highlight]
  language: 'zh-CN',
  mount: [commanders('./src/commanders')],
});
```

漏传 `logger` 时，TypeScript 会报错，应用建不起来。第一次写日志时才会真正连上出口；`app.exit()` 时会随服务一起收尾。

## language

CLI 没有浏览器那种 `Accept-Language` 请求头，所以 `language` 只能是一个字符串语言码，例如 `zh-CN`、`en-US`。效果等于整站固定一种语言：`options()` 校验失败的提示、以及「命令不存在」这类框架文案，都走这一种。

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'zh-CN', // [!code highlight]
  mount: [commanders('./src/commanders')],
});
```

语言码用连字符，写成 `zh-CN`。`zh_CN` 过不了类型。这里填字符串语言码；Web 那种 `{ mode, header }` 对象留给 HTTP。Web 若要按请求头协商，见 [Web 应用入口 · language](/zh/web/#language)。业务自己的词条见 [高级：业务国际化](/zh/advanced/i18n)。

## mount

`mount` 是挂到整个 Console 应用上的中间件列表。不写 `mount` 时，应用能建起来，但终端里没有任何业务指令。

最常见的是：

- `commanders('./src/commanders')`：扫描目录里的指令，见 [指令路由](/zh/console/commander)。
- `crons({ … })`：起定时调度，见 [定时任务 Cron](/zh/console/cron)。
- `openapi({ … })`：把 OpenAPI 写成文件，见 [生成OpenAPI](/zh/openapi/)。

全局 `mount` 若往上下文挂了字段，记得保留文件末尾的 `declare module`。

## 执行指令：app.run()

`app.run()` 负责解析并执行一条指令，返回退出码：`0` 表示成功，`1` 表示失败。

不传参数时，从当前进程的命令行读取，和你在终端敲 `pnpm aomex cache:warm` 是同一回事。测试或编排脚本里，也可以直接把指令名和参数传进去，不必改命令行：

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

`run()` 只负责跑完这一条指令并返回退出码。它不会销毁数据库连接、Logger 等服务，也不会替你结束进程。测试里可以只 `await app.run('hello')`，断言返回值是 `0` 还是 `1`。

指令执行过程中如果抛错，`run()` 会返回 `1`。默认会把错误打到你传入的 `logger`。若你自己先写了 `app.on('error', …)`，框架就不再自动补这条默认日志，需要你在回调里自己记录。

## 跑完后收尾：app.exit()

一次性指令跑完后，Logger、数据库、缓存连接常常还占着句柄，事件循环空不下来，进程就会一直挂着。这时调用 **`await app.exit(code)`**：

1. 销毁已经登记的服务（`combineServices` / `registerLifecycle` 那一套）。
2. 把 `process.exitCode` 写成你传入的 `0` 或 `1`。
3. 触发应用上的 **`exit` 事件**。

框架不会调用 `process.exit`。句柄都放干净后，进程应能自己退出，并带上刚才写的退出码。如果还有连接或定时器没关，进程会挂住，方便你回头查生命周期。销毁过程若抛错，会用 `console.error` 打出来，把退出码写成 `1`，再触发 `exit` 事件。这时不再走 Logger，避免销毁之后又重新连上、把句柄占住。

```typescript
if (import.meta.main) {
  const code = await app.run();
  await app.exit(code);
}
```

不传 `code` 时：成功不会改写你已经设好的 `process.exitCode`，但仍会触发 `exit`（事件参数为 `0`）；失败则把码写成 `1`。你按 Ctrl+C、或进程收到结束信号时，走的是这条不传码的路径，避免盖掉你事先设好的失败码。

`exit()` 可以重复调用：只会真正收尾一次。

测试里通常只调 `run()`、不断言之后的进程退出，由测试框架收进程即可。

[Cron](/zh/console/cron) 的调度指令（例如 `cron:start`）会让 `run()` 一直等到调度停下来才返回。这时仍然是：`run` 返回之后再 `exit`。调度还在跑的时候提前 `exit`，服务会被拆掉，定时任务也会停。

::: warning
尽量不要监听 `exit` 再调用 `process.exit` 强行结束。那样会把「连接或定时器没关干净」的问题盖掉，进程挂起时也不好排查。应先检查服务的销毁逻辑。只有你明确要按退出码强制结束进程时，才考虑下面这种写法：

```typescript
app.on('exit', (code) => {
  // code：干净结束为传入值（或不传码时的 0）；销毁失败为 1
  process.exit(code);
});
```

:::

指令拆文件见 [指令路由](/zh/console/commander)。命令行开关见 [输入参数](/zh/console/options)。按时间表跑同一条指令见 [定时任务 Cron](/zh/console/cron)。
