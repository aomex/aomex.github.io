---
outline: deep
---

# Console 应用入口

做一个能在终端跑的指令入口：和 Web **共用** services 袋、logger 与验证器，但舞台是 CLI 指令。适合迁移、预热缓存、落盘 OpenAPI、Cron——跑完就退出，不必占 HTTP 端口。

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

入口文件放在项目根或 `src/`（`cli.ts` / `cli.js` 等），里面 `new ConsoleApp` 并 `await app.run()`。`@aomex/console` **不再**发布全局 `aomex` bin——用子路径 `@aomex/console/bin`：它会找到这份 cli 文件，并设 `AOMEX_RUNTIME=cli`。

在 `package.json` 挂本地脚本，之后就能 `pnpm aomex …`。`--config-file` 读项目根 `node.config.json`；有 `.env` 再加载。Cron 子任务会先继承这些 `execArgv`，再按 [`child`](/zh/plugins/cron#子进程启动参数-child) 追加自己的 Node 参数，所以 CLI 旗标写在这一条脚本里即可：

```json
{
  "scripts": {
    "aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"
  }
}
```

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const commander = new Commander();
commander.create('hello', {
  action: async () => {
    logger.info('hello from console');
  },
});

// [!code focus:5]
const app = new ConsoleApp({
  logger, // [!code highlight]
  language: 'zh-CN',
  mount: [commanders([commander])], // [!code highlight]
});

const code = await app.run();
await app.exit(code);

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

```bash
pnpm aomex hello
# 或直接：node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs hello
```

业务里直接用上面引入的 `logger`（与 `ctx.logger` 同一引用；`ctx.logger` 给第三方中间件和 app 内中间件）。以后加上 options({ ... })，ctx.options 会收成你声明的形状。`app.run()` 只负责**跑完指令并返回退出码**（0 成功）；它不会销毁服务，也不会替你 `process.exit`——测试里好断言返回值。一次性指令入口在 `run` 之后再调 `await app.exit(code)`，见下一节。

::: warning
失败时别静默 return 却仍是退出码 0，CI 会当成功；应抛错或让 run 收到非零码。
:::

## run 指定子命令

`app.run()` 负责解析并执行一条指令，返回退出码。不传参数时从 `process.argv` 读（和终端里 `pnpm aomex cache:warm` 一样）；测试或编排脚本里也可以直接传入指令名和参数，不必改 argv：

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

## exit：跑完后销毁服务

指令跑完后，Logger、数据库、缓存连接等常还占着句柄，事件循环不会空，进程就挂着。这时调 **`await app.exit(code)`**：销毁已登记的 `combineServices` / `registerLifecycle`，把 `process.exitCode` 写成传入的 `0 | 1`，并触发 **`exit` 事件**。框架**不会**调用 `process.exit`——句柄放干净后进程应能**自己退出**（并带上刚才写的码）；还有残留句柄时进程会挂起，方便你排查生命周期。若销毁抛错，会 `console.error`、把码置为 `1` 并触发事件（此时不用 Logger，避免销毁后再懒连占住句柄）。

```typescript
const code = await app.run();
await app.exit(code);
```

不传 `code` 时：成功**不改写**已有 `process.exitCode`（仍 `emit('exit', 0)`）；失败置码为 `1`。`SIGINT` / `SIGTERM` / `beforeExit` 走这条无参路径，避免盖掉你已经设好的失败码。`exit()` 幂等：重复调用不会再跑一遍 `onDestroy`，也只收尾一次。

测试里可以只 `await app.run(...)` 断言返回码，不必调 `exit`（测完由测试框架收进程）。长期挂起的入口（例如 [Cron](/zh/plugins/cron) 调度进程）不要在 `run` 后立刻 `exit`，否则服务被拆掉、调度停了。

::: warning
**尽量不要**听 `exit` 再 `process.exit` 强行收尾——会盖掉「连接 / 定时器没关干净」的问题，也让挂起诊断失效。进程挂住时应先查 `onDestroy` / `registerLifecycle`。只有明确要按退出码强制结束进程的少数场景，才把下面当粗暴手段：

```typescript
app.on('exit', (code) => {
  // code：干净结束为传入值（或无参时的 0）；销毁失败为 1
  process.exit(code);
});
```

:::

## language

CLI **没有** Accept-Language，language 只能是字符串（如 `zh-CN`、`en-US`），效果和 Web 的 fixed 一样：options() 校验失败、框架提示都走这一种。别传 Web 那种 `{ mode, header }` 对象。

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'zh-CN', // [!code highlight]
  mount: [commanders('./src/commanders')],
});
```

语言码写连字符，别写 `zh_CN`。Web 若要按请求头协商，见 [Web 应用入口 · language](/zh/web/#language)。业务自己的词条仍看 [高级：业务国际化](/zh/advanced/i18n)。

## 和 Web 对照

|          | Web                             | Console                                                             |
| -------- | ------------------------------- | ------------------------------------------------------------------- |
| 匹配     | method + path                   | 指令名                                                              |
| 输入     | query / body / params           | `options()`                                                         |
| 语言     | 可按请求协商                    | 只能固定                                                            |
| 生命周期 | listen + 信号关停 → `exit` 事件 | `run` 后 `app.exit(code)` → `exit` 事件；信号 / `beforeExit` 同路径 |

业务 service、mixin 中间件两边都能挂。通常把「运维向」的活放 Console。查库、调第三方跟 Web 一样放进 [services](/zh/core/service)/，别让 HTTP 和 CLI 各维护一套。

## 下一步

- [指令路由](/zh/console/commander)
- [输入参数](/zh/console/options)
- [生成OpenAPI](/zh/openapi/)
- [定时任务 Cron](/zh/plugins/cron)
