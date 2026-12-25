---
outline: deep
---

# Redoc UI

[Redoc](https://redocly.com/docs/redoc) 把 OpenAPI 契约渲染成适合长文阅读的说明页：左侧导航、可折叠的字段说明，看起来像一份接口说明书。它**不能在页内直接试调**。要在浏览器里发请求，请用 [Swagger UI](/zh/openapi/swagger-ui)、[Scalar UI](/zh/openapi/scalar-ui)，或你自己的客户端。

想先看看界面，打开 [官方演示](https://redocly.github.io/redoc/)。契约从哪来，见 [生成OpenAPI](/zh/openapi/)。多套 UI 可以同站并存，路径前缀不要重复。

在 `src/web.ts` 挂上 `redocUI` 后，打开 `/redoc`（或你设的前缀），左侧应能看到按分组排好的接口说明。还没有能启动的项目时，先走 [快速安装](/zh/starting/installation)。还没生成过 OpenAPI 的话，先做完 [生成OpenAPI](/zh/openapi/)。动态生成时，Web 入口要 `export` 出 `app`，并用 `import.meta.main` 包住 `app.listen()`。

## 装上 Redoc

在**项目根目录**执行：

```bash
pnpm add @aomex/redoc-ui
```

动态生成还需要：

```bash
pnpm add @aomex/openapi-generator
```

## 挂上 Redoc，读落盘文件

打开 `src/web.ts`，在 `mount` 里挂上 `redocUI`。`openapi` 可以是 JSON 或 YAML 路径。先确认项目根已经有这份文件。

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code highlight]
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

浏览器打开 [http://localhost:3000/redoc](http://localhost:3000/redoc)。你应看到 Redoc 页面：左侧是接口分组，右侧是说明。页面上**没有** Try it out。同前缀下可以打开 [http://localhost:3000/redoc/openapi.json](http://localhost:3000/redoc/openapi.json) 核对规范。

`openapi.yaml` 路径写错、或构建时没把文件拷进运行目录时，线上会打不开。契约走落盘时，改路由后记得再跑 [生成OpenAPI](/zh/openapi/)。

## 运行时生成契约

不想维护静态文件时，把 `openapi` 写成函数。`generateOpenapi` 必须传入与线上同一份 `app`。

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code --]
    redocUI({ // [!code ++]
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

`pnpm start` 后打开 [http://localhost:3000/redoc](http://localhost:3000/redoc)。忘了传 `app` 时，文档里的鉴权、套壳会和真环境对不上。

`redocUI` 是普通 Web 中间件，不改变业务路由上 `ctx` 的类型。全站开了 [响应体套壳](/zh/web/envelope) 时，文档页会跳过套壳。

## 和 Swagger 分前缀并存

产品看 Redoc、研发用 Swagger 试调时，两套可以挂在同一个应用上，读同一份文件：

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { redocUI } from '@aomex/redoc-ui';

mount: [
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718', // [!code highlight]
  }),
  routers('./src/routers'),
],
```

两个前缀写成一样时，后挂上的那套会抢路由，先挂上的页面打不开或内容错乱。

::: warning
Redoc 不能在页内试调。把 Redoc 链接发给要联调的同事时，对方只能读、不能点着发请求，容易误以为接口坏了。试调请另给 Swagger / Scalar 地址。
:::

## 改文档地址

默认前缀是 `/redoc`。建议改成带随机串的路径，降低被扫到的概率。随机串不是鉴权。

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
});
```

改完后打开新地址。仍访问 `/redoc` 会打不开这份文档。

## 要不要开放文档页

`enable` 是函数，每次 GET 都会问。返回 `false` 时不渲染 Redoc。不能写成 `enable: false`。

生产关掉文档页：

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

按请求做门槛：

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

## 给文档页加图标

```typescript
redocUI({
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

`selfClosing` 默认 `true`。结构和 [Scalar UI](/zh/openapi/scalar-ui) 相同。

怎么选、三套对照，见 [怎么选文档 UI](/zh/openapi/choose-ui)。
