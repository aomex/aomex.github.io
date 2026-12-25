---
outline: deep
---

# 生成OpenAPI

[OpenAPI](https://spec.openapis.org/oas/latest.html) 是一份描述 HTTP 接口的 JSON（或 YAML）契约：有哪些路径、要传什么参数、成功和失败长什么样。前端、测试、SDK、文档站都读这份文件。aomex 不会让你手写整份规范——你在路由上声明 `query` / `body` / `params` / `response` / `docs`，再用 `@aomex/openapi-generator` 扫成 OpenAPI。

生成结果可以留在内存里，交给脚本或文档 UI；也可以经 Console 的 `openapi()` **落盘**成 `openapi.json`，给 CI、SDK 用。文档 UI 只是读这份契约。怎么选、怎么挂，见 [怎么选文档 UI](/zh/openapi/choose-ui)。

先给路由补上契约，再导出与线上同一份 `app`，生成 `openapi.json`。打开这份文件，里面应能看到你刚声明的路径。没挂 `query` / `body` / `response` 的路由，文档里对应段也会空——运行时照样能跑，只是契约不完整。`send` / `throw` 的类型收窄见 [约束响应](/zh/web/response)。

还没有能启动的 Web 项目时，先走 [快速安装](/zh/starting/installation)。至少要有一条路由，写法见 [接口路由](/zh/web/router)。项目里要有 `src/web.ts`（或你自己的 Web 入口），并且后面会 `export` 出 `WebApp` 实例。Console 落盘还需要 [Console 应用入口](/zh/console/)。`package.json` 里通常已有 `"aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"`。

## 装上生成器

在**项目根目录**执行：

```bash
pnpm add @aomex/openapi-generator
```

Console 落盘需要项目里已有 `@aomex/console`。只在脚本里调 `generateOpenapi` 时，可以暂时不跑 CLI。

## 先在路由上把契约写全

契约来自路由上的声明，不是生成器猜出来的：

- `query` / `body` / `params`：入参
- `response()`：各个状态码出口
- `docs`：`summary`、`tags`、长说明

分组怎么打，见 [Tags 分组](/zh/openapi/tags)。`info.description` 和路由长说明里的 Markdown，见 [Markdown 文案](/zh/openapi/markdown)。

打开或新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, query, response, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: '用户列表' },
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({
      statusCode: 200,
      content: rule.array(rule.object({ id: rule.int(), name: rule.string() })),
    }),
  ],
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', { // [!code focus:15]
  docs: { summary: '用户详情' },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: '找到用户',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: '不存在' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

确认 `src/web.ts` 的 `mount` 里有 `routers('./src/routers')`。`pnpm start` 后访问 [http://localhost:3000/users](http://localhost:3000/users)，你会看到 `[]`。这时运行时已经能用；OpenAPI 还要下一步生成。

路由上挂了 `body` / `query` / `params` 后，`ctx.body`、`ctx.query` 在 action 里已是收窄后的类型，和文档 schema 同源。挂了 `response({ statusCode, content })` 后，`ctx.send` 的正文要对上 `content`。声明了 200 却 `send(201)`，通常会类型报错。

## 导出 WebApp，并用 import.meta.main 包住 listen

`generateOpenapi` 要的是 **`WebApp` 实例**（参数名 `app`）。生成器从这份实例读取全局 `mount` 和 [响应体套壳](/zh/web/envelope)。**不要**再手写一份 `mount` 数组传给生成器——两份配置很容易漂开：文档里显示不用登录，联调却 401。

CLI、测试、脚本会 `import { app }`。把 `app.listen()` 包进 `if (import.meta.main) { … }`：只有直接跑这个文件才起服；被 Console 落盘 import 时不会抢端口。

打开 `src/web.ts`，改成导出 `app`，并包住启动：

```typescript
// src/web.ts
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({ // [!code --]
export const app = new WebApp({ // [!code ++]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});

app.on('exit', (code) => { // [!code --]
  process.exit(code); // [!code --]
}); // [!code --]
app.listen(3000); // [!code --]
if (import.meta.main) { // [!code ++]
  app.on('exit', (code) => { // [!code ++]
    process.exit(code); // [!code ++]
  }); // [!code ++]
  app.listen(3000); // [!code ++]
} // [!code ++]
```

漏写 `export const app` 时，生成脚本 `import { app }` 会失败。漏写 `import.meta.main` 时，你一跑 `pnpm aomex openapi`，HTTP 可能跟着起来，端口被占用。

脚手架项目若用 `src/web.ts` 直接 `listen`，落盘前同样要把 `app` 导出来，并把 listen 限制在「直接运行本文件」时。

## 用 generateOpenapi 在内存里生成

新建一个脚本，例如 `scripts/generate-openapi.ts`（没有 `scripts` 目录就先建）：

```typescript
// scripts/generate-openapi.ts
import { writeFile } from 'node:fs/promises';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '../src/web';

const document = await generateOpenapi({
  routers: './src/routers',
  app, // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: '对外 HTTP API。鉴权与分页约定见各 tag 说明。',
      termsOfService: 'https://example.com/terms',
      contact: { name: 'API 支持', email: 'api@example.com' },
      license: { name: 'MIT', url: 'https://opensource.org/licenses/MIT' },
    },
  },
  fix: (doc) => {
    doc.servers = [{ url: 'https://api.example.com' }];
    return;
  },
});

await writeFile('openapi.json', JSON.stringify(document, null, 2));
```

在项目根目录跑（路径别名 `@/` 需要项目自己的启动方式；脚手架可用现有的 Node 配置）：

```bash
node --import tsx/esm --config-file=node.config.json scripts/generate-openapi.ts
```

若项目没有 `tsx`，先 `pnpm add -D tsx`。成功后根目录出现 `openapi.json`。用编辑器打开，应能看到 `"openapi": "3.2.1"`，以及 `/users`、`/users/{id}`。

`generateOpenapi` **不启动 HTTP**，也不会替路由做校验。它只读你声明过的契约。

### generateOpenapi 的选项

按「先最小能跑，再补常改项」来用：

**`routers`**：必填。和 Web 扫路由用同一个路径，一般是 `'./src/routers'`。写错目录时，生成结果里 `paths` 是空的。

**`app`**：必填。传入与线上同一份 `WebApp` 实例。类型上漏传过不了编译。传了另一套 mount / envelope 时，文档里的鉴权、错误体、套壳会和真环境对不上。

**`docs`**：必填。其中 **`docs.openapi` 必填**，用来选导出版本。推荐 `'3.2.1'`；目标工具不兼容时再选 `'3.2.0'`、`'3.1.2'`、`'3.1.1'`、`'3.1.0'`。省略 `docs.openapi` 过不了类型检查。`docs.info` 可省略，省略时用 `package.json` 的 `name` / `version` 填标题和版本。

**`fix`**：生成末尾再改一整份文档，例如补 `servers`、联系人、厂商扩展。单条接口的响应优先写在路由的 `response()` 上，不要在 `fix` 里逐条手改。

`docs` 里还可以写 `tags`、`servers` 等 OpenAPI 顶层字段。`tags` 的说明见 [Tags 分组](/zh/openapi/tags)。

::: warning
`generateOpenapi` 的 `app` 必须与线上是**同一份配置**（同一实例最省事）。不要为了生成文档再 `new WebApp({ mount: [...] })` 一份精简应用。
:::

## response() 上和文档有关的字段

每个出口挂一次 `response()`。常用字段：

**`statusCode`**：这个出口的状态码，如 200 / 201 / 204 / 404。

```typescript
response({ statusCode: 404, description: '不存在' });
```

**`content`**：JSON 成功体。会收窄 `ctx.send`，并写进 OpenAPI。

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
});
```

**`contentType`**：CSV、HTML、二进制等非默认 JSON。

```typescript
response({
  statusCode: 200,
  contentType: 'text/csv', // [!code highlight]
  content: rule.string(),
  description: '导出 CSV',
});
```

**`headers` / `example`**：只进文档，不影响运行时。要给对接方固定示例、或标出 `X-Request-Id` 时写在同一个 `response()` 里：

```typescript
import { rule } from '@aomex/common';
import { response } from '@aomex/web';

response({
  statusCode: 200,
  description: '创建成功，Location 指向详情',
  content: { id: rule.int(), name: rule.string() },
  headers: { // [!code highlight]
    Location: rule.string(),
    'X-Request-Id': rule.string(),
  },
  example: { id: 42, name: 'Ada' }, // [!code highlight]
});
```

错误状态码要进文档，必须显式 `response({ statusCode: 4xx/5xx })`。只挂全局 [错误格式](/zh/web/errors)、路由上不声明 404，生成结果里不会凭空出现这一条。

## 验证器套不上的响应

二进制流这类响应，可以在该路由挂带 `openapi.onMethod` 的中间件，**只改生成结果**。它一般不会收窄 `ctx.send`，运行时类型要你自己盯。

```typescript
import { middleware } from '@aomex/common';

export const openapiBinaryFile = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:13]
    onMethod(methodItem) {
      methodItem.responses ||= {};
      methodItem.responses['200'] = {
        description: '文件流',
        content: {
          'application/octet-stream': {
            schema: { type: 'string', format: 'binary' },
          },
        },
      };
    },
  },
});
```

能挂 `response()` 的出口，优先用 `response()`，不要事事走这个钩子。

## 运行时动态吐出规范

有的环境希望提供 `GET /openapi.json`。可以在路由里调用同一套 `generateOpenapi`。提供 JSON 的那条路由通常设 `docs.showInOpenapi: false`，避免文档描述自己。

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { showInOpenapi: false },
  action: async (ctx) => {
    const document = await generateOpenapi({ // [!code focus:8]
      routers: './src/routers',
      app,
      docs: {
        openapi: '3.2.1',
        info: { title: 'My API', version: '1.0.0' },
      },
    });
    ctx.send(document);
  },
});
```

`pnpm start` 后打开 [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json)，应看到 JSON。每次请求都会扫路由；访问频繁时加缓存，或改用下面的 Console 落盘 + 静态文件。生产文档站多数用落盘。

## Console 落盘成文件

不想改 HTTP 进程、只要把契约写成文件时，在 `ConsoleApp` 的 `mount` 里挂 `openapi({ routers, app, … })`，再执行 `pnpm aomex openapi`。生成结果和 HTTP 上现生成的是同一份契约，只是改成批处理写盘。CLI 入口见 [Console 应用入口](/zh/console/)。

打开 `src/cli.ts`，在 `mount` 里加上 `openapi(...)`。注意从 Web 入口 `import { app }`，并且 Web 入口已经用 `import.meta.main` 包住了 `listen`。

```typescript
// src/cli.ts
import { openapi } from '@aomex/openapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { app } from '@/web';
import { logger } from '@/services/logger.service';

const cli = new ConsoleApp({
  logger,
  language: 'zh-CN',
  mount: [
    openapi({ // [!code focus:16]
      routers: './src/routers',
      app,
      saveToFile: 'openapi.json',
      docs: {
        openapi: '3.2.1',
        info: {
          title: 'My API',
          version: '1.0.0',
        },
      },
      fix: (doc) => {
        doc.servers = [{ url: 'https://api.example.com' }];
        return;
      },
    }),
    commanders('./src/commanders'),
  ],
});

const code = await cli.run();
await cli.exit(code);
```

在项目根目录：

```bash
pnpm aomex openapi
```

或：

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs openapi
```

成功后，当前工作目录（或你配置的路径）会出现契约文件。终端里会打出生成和校验过程。打开 `openapi.json`，确认有你的路径。

`routers` / `app` / `docs` / `fix` 与 `generateOpenapi` 相同。多出来的选项：

**`saveToFile`**：写到哪个文件。默认 `openapi.json`。路径以 `.yaml` / `.yml` 结尾时存成 YAML。CI 产物目录要对齐，否则流水线找不到文件，下游 SDK 仍用旧契约。

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'artifacts/openapi.json', // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
  },
});
```

**`commandName`**：指令名，默认 `openapi`。和现有指令撞名时再改。

```typescript
openapi({
  commandName: 'docs:openapi', // [!code highlight]
  routers: './src/routers',
  app,
  docs: { openapi: '3.2.1' },
});
```

改完后执行 `pnpm aomex docs:openapi`。

**`fileMode`**：落盘文件的系统权限。一般不用改；部署环境对文件权限有要求时再设。

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'openapi.json',
  fileMode: 0o644, // [!code highlight]
  docs: { openapi: '3.2.1' },
});
```

Console 落盘、脚本生成都会 `import` 你的 Web 模块。用 `import.meta.main` 包住 `app.listen()`，避免 CLI 一跑就起 HTTP。改路由或改 `app` 的 mount / envelope 后，记得再跑 `pnpm aomex openapi`。仓库里的契约文件不会自己更新。

## 生成完之后怎么看

| 你现在要做的事 | 做法 |
| --- | --- |
| CI 每次构建归档契约 | `openapi()` + `pnpm aomex openapi` |
| 改完路由后本地更新文件 | 同上，手动跑一遍 |
| 运行时按请求吐最新 JSON | Web 路由里调 `generateOpenapi({ routers, app, docs })` |
| 开发期点开试调 | 先看 [怎么选文档 UI](/zh/openapi/choose-ui)，再挂 [Swagger](/zh/openapi/swagger-ui) / [Redoc](/zh/openapi/redoc-ui) / [Scalar](/zh/openapi/scalar-ui) |

落盘和运行时动态吐 `/openapi.json` 不是一回事。高频在线扫描费 CPU。

能挂在路由上的 `response()` 尽量用它维护。忘记 `docs.summary` / tags 时生成仍能用，对接方翻文档会比较吃力。

全站开了 [响应体套壳](/zh/web/envelope) 时，把同一份 `app` 传进去，生成结果会带上套壳后的形状；`skipEnvelope` 的状态码按原样保留。

分组和长说明分别见 [Tags 分组](/zh/openapi/tags) · [Markdown 文案](/zh/openapi/markdown)。
