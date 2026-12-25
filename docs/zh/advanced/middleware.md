---
outline: deep
---

# 自定义中间件

[中间件](/zh/core/middleware) 是请求进来时先做事、业务跑完还能收尾的一层函数。日常组合用 `middleware.mixin`、`.skip()`、`dependsOn` 就够。有时运行时要做事，生成 OpenAPI 或 Console 帮助时还要往契约里写一笔。把这两件事写在同一个中间件里，改一处两边一起变。

按本页做完，每条请求会带上 `traceId`，action 里能读到；生成的 Swagger 里能看到响应头 `X-Trace-Id`。先会挂中间件，见 [中间件](/zh/core/middleware)。Web 项目需已有 `src/web.ts`。

## 先分清 mixin、web、console

| 你要的效果                    | 用哪个                                                 |
| ----------------------------- | ------------------------------------------------------ |
| 只改运行时 `ctx`，文档不用管  | `middleware.mixin`（见 [中间件](/zh/core/middleware)） |
| Web：运行时 + 改 OpenAPI      | `middleware.web({ fn, openapi })`                      |
| Console：运行时 + 改 `--help` | `middleware.console({ fn, help })`                     |

`middleware.web` 只能挂到 Web；`middleware.console` 只能挂到 Console。两边都要同一段逻辑时，先抽成普通函数，再各包一层。

`middleware.web` 也可以只传入一个函数，相当于只写了 `fn`、不改文档。

## 先让每条请求带上 traceId

目标：每条请求生成一个 `traceId`，后面的 action 能读到。

`middleware.web<{ readonly traceId: string }>` 里的泛型，是告诉 TypeScript「这个中间件会往 ctx 上挂 `traceId`」。写上之后，更后面的中间件和同一条路由的 action 里才会补全这个字段。只赋值、不写泛型，运行时有值，类型里仍当它不存在。

新建 `src/middleware/trace-id.md.ts`（中间件文件习惯用 `.md.ts` 后缀，和脚手架一致）：

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID(); // [!code highlight]
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
});
```

记得调用 `next()`，请求才会继续往下走。这里用 `return next()`，把后续流程交出去。漏调 `next()`，请求会停在这一层。

挂到应用上。打开 `src/web.ts`，把 `traceId` 放进 `mount`，放在 `routers(...)` 前面：

```typescript
import { routers, WebApp } from '@aomex/web';
import { traceId } from '@/middleware/trace-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    traceId,
    routers('./src/routers'),
  ],
});
```

全局中间件往 ctx 挂了字段时，还要在入口文件里声明，action 才能补全。脚手架项目通常已有类似的 `declare module`。若没有，在 `src/web.ts` 末尾加上（`app` 换成你的实例名）：

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

任意路由的 action 里现在可以读 `ctx.traceId`：

```typescript
action: async (ctx) => {
  ctx.send({ ok: true, traceId: ctx.traceId });
};
```

启动服务后：

```bash
curl -i http://localhost:3000/
```

响应头里应能看到 `X-Trace-Id`。这时 Swagger 里还不会出现这个头的说明：运行时和文档是分开写的。

漏写泛型，action 里 `ctx.traceId` 没有补全。入口漏了 `declare module` 也一样。`middleware.web` 挂到 Console 会类型报错，应改用 `middleware.console`。健康检查仍被鉴权挡住时，用 `.skip()`，见 [中间件 · skip](/zh/core/middleware#用-skip-绕过某类请求)。

## 补上 OpenAPI 钩子

在同一个 `middleware.web` 参数对象里加 `openapi`。生成文档扫路由时，会调用这些钩子，让你改当前 operation 或整份 document。

钩子按扫描顺序选用，不必全写：

| 钩子           | 什么时候用                                    |
| -------------- | --------------------------------------------- |
| `onDocument`   | 扫具体路径前，写入鉴权方案、全局 `components` |
| `onPath`       | 进入某一条 path 时改 path 对象                |
| `onMethod`     | 给当前这条 operation 加参数、响应、security   |
| `postMethod`   | 同一条 operation 上，其它注入写完后再收尾     |
| `postPath`     | 这条 path 收尾                                |
| `postDocument` | 整份文档收尾                                  |

钩子里改错结构，服务启动时不一定报错，要在生成结果里核对。生成步骤见 [生成OpenAPI](/zh/openapi/)。

运行有响应头、Swagger 没有时，多半是写了 `fn` 忘了 `openapi`，或生成时没扫到挂载该中间件的路由。

### onMethod：改当前这条接口

给每条挂了 `traceId` 的接口补一个响应头说明。把 `src/middleware/trace-id.md.ts` 换成：

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID();
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
  openapi: { // [!code ++]
    onMethod(methodItem) { // [!code ++]
      methodItem.responses ||= {}; // [!code ++]
      const ok = methodItem.responses['200']; // [!code ++]
      if (ok && typeof ok === 'object' && 'description' in ok) { // [!code ++]
        ok.headers ||= {}; // [!code ++]
        ok.headers['X-Trace-Id'] = { // [!code ++]
          schema: { type: 'string', format: 'uuid' }, // [!code ++]
          description: '请求追踪 ID', // [!code ++]
        }; // [!code ++]
      } // [!code ++]
    }, // [!code ++]
  }, // [!code ++]
});
```

重新跑生成，或打开 Swagger。挂了该中间件、并且声明了 200 响应的 operation 上，应能看到 `X-Trace-Id`。若路由没写 `response()`，200 槽可能还不存在，钩子里要先保证结构在。

`onMethod` 的第二个参数里有 `document`、`pathName`、`pathItem`、`methodName`，需要按路径区分时再用。

### onDocument：动整份规范

鉴权方案、全局 `components` 等所有 operation 共用的块，用 `onDocument` 在扫路由前写入：

```typescript
import { middleware } from '@aomex/common';

export const bearerOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    onDocument(document) { // [!code highlight]
      document.components ||= {};
      document.components.securitySchemes = {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      };
    },
  },
});
```

把它挂到 `WebApp.mount`。生成后的文档里应出现 `bearerAuth`。真正校验令牌仍要靠鉴权中间件，见 [身份认证](/zh/web/auth/)。

### onPath：改某一条路径

需要给整条 path（其下所有方法）补说明时用 `onPath`：

```typescript
import { middleware } from '@aomex/common';

export const markAdminPath = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:7]
    onPath(pathItem, opts) {
      if (opts.pathName.startsWith('/admin')) {
        pathItem.summary = '管理端接口';
      }
    },
  },
});
```

### postMethod：等别人写完再改

`postMethod` 在同一条 operation 上、于其它注入（路由上的 `response()`、错误格式等）之后执行，适合统一补字段。例如给还没写 `security` 的接口标上默认方案：

```typescript
import { middleware } from '@aomex/common';

export const defaultBearerSecurity = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postMethod(methodItem) { // [!code highlight]
      if (!methodItem.security) {
        methodItem.security = [{ bearerAuth: [] }];
      }
    },
  },
});
```

挂在全局 `mount` 时，扫到的每条 operation 都会跑一遍。只想作用于部分路由时，改挂到那些路由的 `mount` 上。

### postPath / postDocument

`postPath` 在这条 path 的方法都处理完后调用，签名与 `onPath` 相同。`postDocument` 在整份文档收尾时调用，签名与 `onDocument` 相同。需要「等前面的钩子都写完再统一改」时再用。

```typescript
import { middleware } from '@aomex/common';

export const finishOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postDocument(document) {
      document.info.description = '示例 API';
    },
  },
});
```

中间件若运行时什么都不做、只为改文档，先看能不能写在路由 `docs` 或生成器配置里。空跑一层会让 `mount` 更难读。

## Console：往帮助里写说明

终端指令要往 `--help` 里补一段说明时，用 `middleware.console` 加 `help`。`fn` 仍是运行时逻辑；`help` 在收集帮助树时调用。

帮助钩子：

| 钩子              | 什么时候用                   |
| ----------------- | ---------------------------- |
| `onDocument`      | 整份帮助开始收集时           |
| `onCommandItem`   | 改某一条指令的 summary、参数 |
| `postCommandItem` | 该指令其它注入写完后再改     |
| `postDocument`    | 整份帮助收尾                 |

`onCommandItem` 的 `commandItem` 上可以改这些字段：`showInHelp`、`summary`、`description`、`parameters`。参数项常见字段：`name`、`alias`、`description`、`required`、`deprecated`、`type`（`'array' | 'count' | 'boolean' | 'number' | 'string'`）、`defaultValue`。

新建 `src/middleware/dry-run.md.ts`：

```typescript
// src/middleware/dry-run.md.ts
import { middleware } from '@aomex/common';

export const withDryRunFlag = middleware.console({
  fn: async (_ctx, next) => {
    return next();
  },
  help: { // [!code focus:14]
    onCommandItem(commandItem, opts) {
      if (opts.commandName !== 'migrate') {
        return;
      }
      commandItem.parameters ||= [];
      commandItem.parameters.push({
        name: 'dry-run',
        type: 'boolean',
        description: '只打印将要执行的步骤，不改库',
      });
    },
  },
});
```

把 `withDryRunFlag` 挂到对应指令或 `ConsoleApp` 的 `mount` 上。入口见 [Console 应用入口](/zh/console/)。然后在项目根目录执行：

```bash
pnpm aomex migrate -h
```

帮助里应出现 `dry-run` 说明。运行时是否真的识别这个参数，还要在指令的 options 里声明；帮助钩子只改文档树。`help` 没挂上，或 `commandName` 和真实指令名不一致时，`-h` 里看不到新参数。

`onDocument` 可以改整份帮助对象（键是指令名）。`opts.children` / `opts.collectCommand` 用于继续收集子中间件，按编辑器类型提示调用即可。

## 两边共用同一段逻辑

Web 和 Console 都要生成 `traceId` 时，不要复制两份。抽函数，再包：

```typescript
import { middleware } from '@aomex/common';

const assignTraceId = (ctx: { traceId: string }) => { // [!code focus:3]
  ctx.traceId = crypto.randomUUID();
};

export const webTraceId = middleware.web<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
  openapi: {
    onMethod(methodItem) {
      methodItem.responses ||= {};
    },
  },
});

export const consoleTraceId = middleware.console<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
});
```

上面 `onMethod` 只示意位置，真正补响应头仍按前面的完整写法。顺序、`.skip()`、`dependsOn`、ctx 合并见 [中间件](/zh/core/middleware)。现成插件见 [访问日志](/zh/web/middleware/access-log)、[统一入口 Auth](/zh/web/auth/)。
