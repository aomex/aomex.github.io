---
outline: deep
---

# 生成 AsyncAPI

[OpenAPI](https://spec.openapis.org/oas/latest.html) 描述的是 HTTP 接口：哪个路径、什么方法、请求体长什么样。[AsyncAPI](https://www.asyncapi.com/docs) 描述的是实时通道：有哪些事件、入站载荷是什么、服务端会推出哪些消息。前端、对接方可以拿这份文档看契约，而不必先读你的 Channel 源码。

你在 Channel 上用 `payload()` 声明入站、用 `emit()` 声明出站。生成器把这些声明扫成一份 AsyncAPI 3.x 文档。既可以在脚本里拿到对象，也可以用 Console 指令落盘成 `asyncapi.json`，再交给 [AsyncAPI UI](/zh/asyncapi/asyncapi-ui) 在浏览器里翻。

没挂 `payload()` / `emit()` 的事件，文档里对应段落会是空的。服务照样能跑，只是契约不完整，联调时对方只能猜。

还没有 WebSocket Channel 的话，先看 [入站 payload](/zh/websocket/payload) 和 [出站 emit](/zh/websocket/emit)。Console 落盘还需要项目能跑指令，入口见 [Console 应用入口](/zh/console/)。`package.json` 里通常已有 `aomex` 脚本，指向 `@aomex/console/bin`。

`WebsocketApp` 仍然放在独立的 `src/ws.ts` 里导出。生成 AsyncAPI 读的是 Channel 声明，参数名是 `channels`。它**不接收** `WebsocketApp` 实例，也不需要 `attach`。不要为了生成文档去启动 HTTP。Console 进程只读 Channel 文件。OpenAPI 要传 `app`，是为了带出 HTTP 全局 mount 和套壳。实时契约写在 Channel 上，和那一套不是同一个参数。

## 安装

在项目根目录：

```bash
pnpm add @aomex/asyncapi-generator
```

它依赖 `@aomex/websocket`。若项目还不能 `import { Channel } from '@aomex/websocket'`，先按 [应用入口](/zh/websocket/) 把实时通道装好。

## 先在 Channel 上把契约写全

入站靠 `payload()`，出站靠 `emit()`。运行时校验、TypeScript 类型和文档来自同一份声明。改字段时只改 Channel，再重新生成即可。

若还没有示例 Channel，新建 `src/channels/ping.channel.ts`：

```typescript
// src/channels/ping.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('ping', { // [!code focus:17]
  mount: [
    payload({
      at: rule.int().optional(),
    }),
    emit({
      event: 'pong',
      description: '心跳响应',
      data: {
        at: rule.int(),
      },
    }),
  ],
  action: async (ctx) => {
    await ctx.send('pong', { at: ctx.payload.at ?? Date.now() });
  },
});
```

生成器会扫描 Channel 目录，读取每个事件上的声明。它不会去读 `WebsocketApp` 的全局 `mount`，所以访问日志、限速这些全局中间件不会自动变成文档里的字段。契约写在 Channel / 事件的 `mount` 上。

`src/ws.ts` 继续只负责创建并导出 `ws`，给 HTTP 入口 `attach`、给路由推送用。Console 若只是落盘文档，不必 import `ws`。若某条指令还要 `ws.room().send`，可以 import，但不要 `attach`。

## 脚本里直接生成

`generateAsyncapi` 接受 Channel 目录（或 `Channel` 实例数组），写在 `channels` 里。`docs.asyncapi` 版本必须你自己写，只能是 `'3.0.0'` 或 `'3.1.0'`，生成器不会猜。规范说明见 [AsyncAPI 3.1](https://www.asyncapi.com/docs/reference/specification/v3.1.0)。

`info.title` / `info.version` 可以不写。空着时会回退到项目根目录 `package.json` 里的 `name` / `version`。对外文档建议仍手写清楚。

新建 `scripts/generate-asyncapi.ts`（目录没有就先建）：

```typescript
// scripts/generate-asyncapi.ts
import { writeFile } from 'node:fs/promises';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

const document = await generateAsyncapi({ // [!code focus:9]
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});

await writeFile('asyncapi.json', JSON.stringify(document, null, 2));
```

在项目根目录执行：

```bash
node --import tsx/esm scripts/generate-asyncapi.ts
```

做成了，根目录会出现 `asyncapi.json`。用编辑器打开，应能看到与 `ping`、`pong` 相关的 channels / operations。若文件里几乎是空骨架，回头检查 Channel 是否 `export const channel = new Channel()`，以及事件是否真的注册上了。`disabled: true` 的事件不会出现。

`channels` 也可以直接传实例数组，适合单测：

```typescript
import { generateAsyncapi } from '@aomex/asyncapi-generator';
import { channel } from '../src/channels/ping.channel';

const document = await generateAsyncapi({
  channels: [channel], // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

不要把 `ws` 或另建的 `WebsocketApp` 传给生成器。类型上没有 `app` 这个参数，传了也编不过。

## 补上 servers 等生成器不管的字段

生成器会写入 `channels`、`operations`、`components`。`servers`、`id`、`defaultContentType`，以及 `info` 里的其它字段，你可以写在 `docs` 里，生成时会保留。若要在生成之后再改整份文档，用 `fix`：

```typescript
await generateAsyncapi({
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
    servers: {
      local: {
        host: 'localhost:3000',
        pathname: '/ws',
        protocol: 'ws',
      },
    },
  },
  fix: (data) => { // [!code focus:9]
    data.servers = {
      production: {
        host: 'api.example.com',
        pathname: '/ws',
        protocol: 'wss',
      },
    };
  },
});
```

本地用 `ws`，上了 HTTPS 之后对外一般是 `wss`。`pathname` 要和 `WebsocketApp` 的 `path` 一致，默认 `/ws`。

`fix` 可以是异步函数。它改的是即将返回（或即将落盘）的那份文档对象。

## 用 Console 落盘，给 CI 用

和 OpenAPI 落盘同一套路：把 `asyncapi()` 挂到 `ConsoleApp` 的 `mount` 上，终端跑一条命令。它会在终端里逐步提示：初始化、查找 Channel 文件、解析、保存、校验。

打开 Console 入口（常见是 `src/cli.ts`），在 `mount` 里加上 `asyncapi(...)`。原来的 `commanders(...)` 保留：

```typescript
// src/cli.ts
import { asyncapi } from '@aomex/asyncapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
  mount: [
    asyncapi({ // [!code focus:9]
      commandName: 'asyncapi',
      channels: './src/channels',
      docs: {
        asyncapi: '3.1.0',
        info: { title: 'Realtime', version: '1.0.0' },
      },
      saveToFile: 'asyncapi.json',
    }),
    commanders('./src/commanders'),
  ],
});

const code = await app.run();
await app.exit(code);
```

`commandName` 默认就是 `asyncapi`。`saveToFile` 默认 `asyncapi.json`。在项目根目录执行：

```bash
pnpm aomex asyncapi
```

若还没配脚本，等价于：

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs asyncapi
```

做成了，终端会显示保存路径和文件大小，并给出校验结果。根目录出现 `asyncapi.json`。校验若报错或警告，终端会列出路径和原因。先回到 Channel 把 `payload()` / `emit()` 补全，再跑一次。

Console 落盘时不要 import HTTP 入口并 `listen`，也不要 `ws.attach`。生成器只需要 Channel。HTTP 入口一旦被 Console 进程执行，可能会去抢端口。

自己在脚本里调用时，优先用前面的 `generateAsyncapi`：没有逐步动画，更好写断言。Console 指令适合人和 CI 在终端执行。

## 落成 YAML，或改文件权限

契约想交给人眼 diff、或仓库里只存 YAML 时，把 `saveToFile` 写成 `.yaml` / `.yml`，生成器会按扩展名选择格式：

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.yaml', // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

需要指定落盘文件的系统权限时，再传 `fileMode`，含义与 Node 写文件的 `mode` 相同。没有特殊权限要求就不要写。例如只允许属主读写：

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.json',
  fileMode: 0o644, // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

改完后仍执行 `pnpm aomex asyncapi`。权限写错时，文件可能别人也能改，或 CI 账号写不进去。

## 多套 Channel 各出一份文档

公开通道和管理通道要分成两份文档时，挂多次 `asyncapi()`，并改掉 `commandName` 和 `saveToFile`，避免互相覆盖：

```typescript
mount: [
  asyncapi({
    commandName: 'asyncapi:public',
    channels: './src/channels/public',
    saveToFile: 'asyncapi-public.json',
    docs: { asyncapi: '3.1.0', info: { title: 'Public WS', version: '1.0.0' } },
  }),
  asyncapi({
    commandName: 'asyncapi:admin',
    channels: './src/channels/admin',
    saveToFile: 'asyncapi-admin.json',
    docs: { asyncapi: '3.1.0', info: { title: 'Admin WS', version: '1.0.0' } },
  }),
  commanders('./src/commanders'),
],
```

```bash
pnpm aomex asyncapi:public
pnpm aomex asyncapi:admin
```

目录要真实存在，并且里面的文件导出了 `Channel`。路径写错时，生成结果会是一份几乎没有事件的文档。

文件有了之后，用 [AsyncAPI UI](/zh/asyncapi/asyncapi-ui) 在浏览器里翻。Channel 事件怎么声明，仍回到 [入站 payload](/zh/websocket/payload) 和 [出站 emit](/zh/websocket/emit)。
