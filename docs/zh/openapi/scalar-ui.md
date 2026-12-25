---
outline: deep
---

# Scalar UI

[Scalar](https://github.com/scalar/scalar) 是一份 API 文档页：阅读界面比较新，也可以在页内试调。它读的是 OpenAPI 契约，来源可以是落盘的 `openapi.json` / YAML，或运行时 `generateOpenapi`。

想先看看界面，打开 [官方演示](https://galaxy.scalar.com/)，产品介绍见 [Scalar 文档](https://docs.scalar.com/)。契约从哪来，见 [生成OpenAPI](/zh/openapi/)。可与 [Swagger UI](/zh/openapi/swagger-ui) / [Redoc UI](/zh/openapi/redoc-ui) 同站并存，`uriPrefix` 不要撞车（默认 `/scalar`）。

挂上之后，本机打开 `/scalar`（或你设的前缀）就能看到接口文档，并确认页面能拉到契约。还没有能启动的项目时，先走 [快速安装](/zh/starting/installation)。还没生成过 OpenAPI 的话，先做完 [生成OpenAPI](/zh/openapi/)。动态生成时，Web 入口要 `export` 出 `app`，并用 `import.meta.main` 包住 `app.listen()`。脚手架默认挂的就是 Scalar，路径常带随机串。

## 装上 Scalar

在**项目根目录**执行：

```bash
pnpm add @aomex/scalar-ui
```

动态生成还需要：

```bash
pnpm add @aomex/openapi-generator
```

## 用已经落盘的契约

打开 `src/web.ts`，在 `mount` 里挂上 `scalarUI`：

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

也支持 `.yaml` / `.yml` 路径。

启动：

```bash
pnpm start
```

浏览器打开 [http://localhost:3000/scalar](http://localhost:3000/scalar)。你应看到 Scalar 文档页，并能按页面提示试调。同前缀下的 [http://localhost:3000/scalar/openapi.json](http://localhost:3000/scalar/openapi.json) 是页面拉取的规范。

文件不存在或路径写错时，文档页打不开。只改代码、不重新落盘时，页面仍是旧契约。

## 运行时 generateOpenapi

脚手架更常见的做法是不落盘，直接在 `openapi` 函数里生成。必须传入与线上同一份 `app`：

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code --]
    scalarUI({ // [!code ++]
      uriPrefix: '/api-docs', // [!code ++]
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

`pnpm start` 后打开 [http://localhost:3000/api-docs](http://localhost:3000/api-docs)。`generateOpenapi` 必须传入与线上同一份 `app`，否则页面上的鉴权、套壳会和真环境对不上。

`scalarUI` 是普通 Web 中间件。全站开了 [响应体套壳](/zh/web/envelope) 时，文档页会跳过套壳。

## 改文档地址

默认 `/scalar` 很好猜。建议改成带随机串的路径。随机串不是鉴权。

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
});
```

改完后打开新地址。和 Swagger / Redoc 同时开时，三个前缀都要分开。

## 要不要开放文档页

`enable` 必须是函数，不能写 `enable: false`。返回 `false` 时不渲染文档页。

开发环境才打开：

```typescript
scalarUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.ENABLE_API_DOCS === '1';
  },
});
```

按请求做门槛：

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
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
scalarUI({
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

`selfClosing` 默认 `true`。

::: warning
公网裸奔文档 UI，等于把 API 地图和试调入口一起送人。请同时使用不容易猜到的前缀，以及 `enable` 或网络隔离。
:::

怎么选、三套对照，见 [怎么选文档 UI](/zh/openapi/choose-ui)。
