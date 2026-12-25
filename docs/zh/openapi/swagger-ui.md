---
outline: deep
---

# Swagger UI

[Swagger UI](https://swagger.io/tools/swagger-ui/) 是一份可以在浏览器里打开的 API 文档页。它读的是 OpenAPI 契约：列出接口、参数、响应，并且可以点 **Try it out** 在页内发真实请求。适合本机或内网联调。

想先看看界面长什么样，打开 [官方演示](https://petstore.swagger.io/)。契约从哪来，见 [生成OpenAPI](/zh/openapi/)。长文阅读可以看 [Redoc UI](/zh/openapi/redoc-ui)；另一套可试调的界面见 [Scalar UI](/zh/openapi/scalar-ui)。多套 UI 可以同时挂，路径前缀不要重复。

挂上之后，浏览器打开 `/swagger`（或你改过的前缀）就能看到接口列表，并确认页面拉到了契约。还没有能启动的 aomex Web 项目时，先走 [快速安装](/zh/starting/installation)。还没生成过契约的话，先做完 [生成OpenAPI](/zh/openapi/)：要么磁盘上有 `openapi.json`，要么能在运行时调用 `generateOpenapi`。动态生成时，Web 入口要 `export` 出 `app`，并且用 `import.meta.main` 包住 `app.listen()`，避免别的脚本 import 时副作用起服。

## 装上 Swagger UI

在**项目根目录**执行：

```bash
pnpm add @aomex/swagger-ui
```

动态生成还需要：

```bash
pnpm add @aomex/openapi-generator
```

## 用已经落盘的 openapi.json

这是 CI 先 `pnpm aomex openapi`、再让文档页读文件的常见做法。先确认项目根目录已经有 `openapi.json`。没有的话，按 [生成OpenAPI](/zh/openapi/) 跑一遍落盘。

打开 `src/web.ts`，在 `mount` 里、`routers(...)` 之前或之后挂上 `swaggerUI`。前缀不要和业务接口撞车。

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

启动：

```bash
pnpm start
```

浏览器打开 [http://localhost:3000/swagger](http://localhost:3000/swagger)。你应看到 Swagger UI 页面，标题来自契约里的 `info.title`，下面是接口列表。同前缀下的 [http://localhost:3000/swagger/openapi.json](http://localhost:3000/swagger/openapi.json) 是页面自己拉取的规范。

路径写错、或文件还没生成时，打开文档页会失败。只改了路由、没有重新落盘时，页面仍显示旧契约。

`openapi` 也可以指向 `.yaml` / `.yml`。

## 不落盘：运行时 generateOpenapi

不想维护静态文件时，把 `openapi` 写成函数，里面调用 `generateOpenapi`。必须把**与线上同一份** `app` 传进去，这样鉴权、套壳才和真环境一致。

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code --]
    swaggerUI({ // [!code ++]
      uriPrefix: '/docs', // [!code ++]
      openapi: () => { // [!code ++]
        return generateOpenapi({ // [!code ++]
          routers: './src/routers', // [!code ++]
          app, // [!code ++]
          docs: { // [!code ++]
            openapi: '3.2.1', // [!code ++]
            info: { title: 'My API', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

`pnpm start` 后打开 [http://localhost:3000/docs](http://localhost:3000/docs)。改一条路由的 `summary` 再刷新，页面上的标题应跟着变。忘了传 `app`、或另建了一份精简 `WebApp` 时，页面上可能显示「无需鉴权」，联调却 401。

全站开了 [响应体套壳](/zh/web/envelope) 时，文档页会跳过套壳，不会被包成业务 JSON。

`swaggerUI` 是普通 Web 中间件，不改变业务路由上 `ctx` 的类型。

## 改文档地址

默认前缀是 `/swagger`。这个地址很好猜。脚手架会写成类似 `/swagger-7c3e9a1f02b48d6e` 的前缀，外人扫常见路径不容易拿到文档页。随机串**不是鉴权**，只是抬高被撞到的成本。公网仍要配合下面的 `enable`、内网或网关。

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
});
```

改完后，浏览器要打开新地址，例如 [http://localhost:3000/swagger-7c3e9a1f02b48d6e](http://localhost:3000/swagger-7c3e9a1f02b48d6e)。仍去访问 `/swagger` 会 404 或落到别的路由。

和 Redoc / Scalar 同时开时，三套前缀都要分开。

## 要不要开放文档页

`enable` 是一个函数，每次有人 GET 文档页都会问一次。返回 `true` 才渲染页面；返回 `false` 时请求继续往后走，通常变成业务 404。类型上必须是函数，不能写 `enable: false`。

整站关掉：

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return false;
  },
});
```

只在非生产环境打开：

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

生产再加本机或请求头门槛：

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

`enable` 返回 false 时，浏览器打不开文档页。这是预期行为。公网裸奔 Swagger，等于把 API 地图和 Try it out 一起送人。

## 给文档页加图标

往文档 HTML 的 `<head>` 里插标签，例如站点图标。`selfClosing` 默认 `true`。

```typescript
swaggerUI({
  openapi: './openapi.json',
  headTags: [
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

## 和另外两套 UI 一起用

怎么选、怎么并存，见 [怎么选文档 UI](/zh/openapi/choose-ui)。

::: warning
公网环境请同时使用不容易猜到的 `uriPrefix` 和 `enable`（或网络隔离）。只改前缀挡不住专门来扫的人。
:::
