---
outline: deep
---

# AsyncAPI UI

[AsyncAPI](https://www.asyncapi.com/docs) 契约生成之后，你还需要一页给人看的界面：列出事件、入站载荷、服务端会推出哪些消息。`@aomex/asyncapi-ui` 基于官方 [`@asyncapi/react-component`](https://github.com/asyncapi/asyncapi-react)，把这份契约渲染成浏览器文档页。

想先看看界面长什么样，打开 [官方演示](https://asyncapi.github.io/asyncapi-react/)。契约从哪来，见 [生成 AsyncAPI](/zh/asyncapi/)。HTTP 接口文档怎么选，见 [怎么选文档 UI](/zh/openapi/choose-ui)。

文档页走的是普通 HTTP。中间件挂在 **WebApp** 上，不要挂到 `WebsocketApp`。实时连接仍然由 `src/ws.ts` 导出、HTTP 入口 `attach`。Console 只 import `ws` 推消息，不要 attach。

项目里要已经有能启动的 Web 应用，`src/web.ts` 里有 `new WebApp`。还没有的话，先走 [Web 应用入口](/zh/web/)。手里还要有一份 AsyncAPI：磁盘上的 `asyncapi.json` / YAML，或能在运行时调用 `generateAsyncapi`。还没生成过的话，先做完 [生成 AsyncAPI](/zh/asyncapi/)。

## 安装

在项目根目录执行：

```bash
pnpm add @aomex/asyncapi-ui
```

若打算每次打开页面时现生成契约，还要装生成器：

```bash
pnpm add @aomex/asyncapi-generator
```

## 读已经落盘的文件

这是 CI 先 `pnpm aomex asyncapi`、再让文档页读文件的常见做法。先确认项目根目录已经有 `asyncapi.json`。没有的话，按 [生成 AsyncAPI](/zh/asyncapi/) 跑一遍落盘。

打开 `src/web.ts`，在 `mount` 里挂上 `asyncapiUI`。前缀不要和业务接口撞车。原来的 `routers(...)` 保留：

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

`asyncapi` 也可以指向 `.yaml` / `.yml`。路径是相对**进程工作目录**的，一般就是项目根目录。文件不存在时，打开文档页会失败。

在项目根目录启动：

```bash
node --import tsx/esm --watch src/web.ts
```

脚手架已经配好 `pnpm start` 时，用项目自己的启动命令也可以。

浏览器打开 [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi)，或 [http://localhost:3000/asyncapi/index.html](http://localhost:3000/asyncapi/index.html)。你应看到 AsyncAPI 文档页，标题来自契约里的 `info.title`。同前缀下的 [http://localhost:3000/asyncapi/asyncapi.json](http://localhost:3000/asyncapi/asyncapi.json) 是页面自己拉取的规范。

只改了 Channel、没有重新落盘时，页面仍显示旧契约。第一次打开文档页时，中间件会把契约读进内存。之后再改磁盘上的 `asyncapi.json`，需要**重启 HTTP 进程**，刷新才会看到新内容。

`import.meta.main` 避免别的脚本 import `src/web.ts` 时副作用起服。WebSocket 仍然只在这个 HTTP 入口 `attach` 一次。

## 不想提交契约文件：每次请求现生成

不想把 `asyncapi.json` 提交进仓库时，把 `asyncapi` 写成函数，里面调用 `generateAsyncapi`。生成器要的是 Channel 目录，参数名是 `channels`，和落盘时一样。不要传 `WebsocketApp`。

`uriPrefix` 默认 `/asyncapi`，需要改路径时再写。

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { generateAsyncapi } from '@aomex/asyncapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code --]
    asyncapiUI({ // [!code ++]
      uriPrefix: '/asyncapi', // [!code ++]
      asyncapi: async () => { // [!code ++]
        return generateAsyncapi({ // [!code ++]
          channels: './src/channels', // [!code ++]
          docs: { // [!code ++]
            asyncapi: '3.1.0', // [!code ++]
            info: { title: 'Realtime', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

启动后打开 [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi)。页面应能列出 Channel 上声明过的事件。若几乎是空的，回头检查 Channel 是否 `export const channel`，以及事件上是否挂了 `payload()` / `emit()`。

函数同样只在第一次打开文档页时执行一次。改了 Channel 之后，重启 HTTP 再刷新。`channels` 路径写错时，你会得到一份几乎没有事件的文档，页面也能打开，只是列表是空的。

脚手架会把这段逻辑抽到 `src/middleware/asyncapi.md.ts`，并给路径加上随机串。你可以先按上面整段写在 `src/web.ts` 里跑通，再按项目习惯拆文件。

## 改文档地址：uriPrefix

默认前缀是 `/asyncapi`。这个地址很好猜。脚手架会写成类似 `/asyncapi-7c3e9a1f02b48d6e` 的前缀，外人扫常见路径不容易拿到文档页。随机串不是鉴权，只是抬高被撞到的成本。公网仍要配合下面的 `enable`、内网或网关。

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
});
```

改完后，浏览器要打开新地址，例如 [http://localhost:3000/asyncapi-7c3e9a1f02b48d6e](http://localhost:3000/asyncapi-7c3e9a1f02b48d6e)。仍去访问 `/asyncapi` 会落到别的路由，常见是 404。

和 Swagger / Redoc / Scalar 同时挂时，各套前缀都要分开。

## 要不要开放文档页：enable

`enable` 是一个函数，每次有人 GET 文档页都会问一次。返回 `true` 才渲染页面。返回 `false` 时请求继续往后走，通常变成业务 404。类型上必须是函数，不能写 `enable: false`。

整站关掉：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return false;
  },
});
```

只在非生产环境打开：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return process.env.NODE_ENV !== 'production';
  },
});
```

生产再加本机或请求头门槛：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

`enable` 返回 false 时，浏览器打不开文档页，这是预期。公网裸奔文档页，等于把实时通道的事件地图一起送人。

真实 IP 依赖 Web 应用上的 `proxyIP`。反代后面若全是网关地址，先把 [Web 应用入口](/zh/web/) 里的代理 IP 配好，否则 `enable` 会拦错人。

## 给文档页加图标：headTags

往文档 HTML 的 `<head>` 里插标签，例如站点图标。`selfClosing` 默认 `true`。

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  headTags: [ // [!code highlight]
    {
      tag: 'link',
      props: {
        rel: 'shortcut icon',
        type: 'image/x-icon',
        href: '/favicon.ico',
      },
    },
  ],
});
```

刷新文档页，标签页图标应换成你的 `/favicon.ico`。`href` 写错时，图标裂开，文档本身仍能打开。

## 生产环境怎么挂

默认路径 `/asyncapi` 太好猜。常见做法是加一段随机串，并在公网用 `enable` 做 IP 或登录门槛：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => {
    return ctx?.request.ip === '127.0.0.1';
  },
});
```

脚手架还会在生产环境用 `.skip(...)` 整段跳过文档中间件。只改前缀挡不住专门来扫的人。

契约怎么生成、Console 怎么落盘，仍看 [生成 AsyncAPI](/zh/asyncapi/)。实时通道怎么挂到 HTTP，见 [WebSocket 应用入口](/zh/websocket/)。
