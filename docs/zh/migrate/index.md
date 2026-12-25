---
outline: deep
---

# 迁移指南总览

从 Express、Koa、NestJS、Fastify、Hono、Egg 等项目迁到 aomex：查库、算价、调第三方这类**纯业务**多数可以原样搬；要换的是**应用怎么启动、路由怎么注册、输入怎么先验、响应怎么写出**。这页先帮你建立全框架共用的心智，再选对应子篇对照敲代码。

::: tip
不必「停机重写整仓」。常见做法是：脚手架拉新项目 → 先迁一条只读接口 → 再迁鉴权与写接口 → 最后切流量。旧服务可暂时并存。
:::

## 迁过去你会得到什么

- **类型跟着 mount 走**：在路由上挂了 `query()` / `body()` / `params()` 之后，action 里的字段类型会收窄；漏挂就没有可信的 `ctx.query`。
- **校验与 OpenAPI 同源**：同一套 `rule` 既挡脏数据，又参与 [生成 OpenAPI](/zh/openapi/)，少维护一份 Swagger 装饰器或手写 JSON Schema。
- **Web 与 Console 同一套服务**：HTTP、指令、Cron 共用 [服务层](/zh/core/service) 与验证器，迁移脚本不必另起一套 DI。

## 先建立这几条心智

把源框架里的概念对到 aomex，避免一上来按旧习惯找「Module」「app.use(express.json())」：

| 你习惯的东西                                        | 在 aomex 里                                                                 | 深入阅读                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `app.listen` / `NestFactory` / 约定式启动           | `new WebApp({ logger, language, proxyIP, mount })`                          | [Web 应用入口](/zh/web/)                                    |
| `app.get` / `@Controller` / `router.get`            | `new Router()` + `routers('./src/routers')`                                 | [接口路由](/zh/web/router)                                  |
| DTO、手写 parse、Zod、class-validator、JSON Schema  | `src/schemas/*.schema.ts` + 路由 mount 的 `query()` / `body()` / `params()` | [schema](/zh/validators/schema) · [验证器](/zh/validators/) |
| 全局 `app.use`、Guard、插件、Egg middleware 列表    | `WebApp.mount` / `Router({ mount })` / 单条路由的 `mount`                   | [中间件](/zh/core/middleware)                               |
| 注入 Service / Provider / `ctx.service`             | `combineServices` 懒加载袋；业务里 `import { services }`                    | [服务层](/zh/core/service)                                  |
| `res.json` / `ctx.body =` / `c.json` / `reply.send` | `ctx.send`；业务拒绝用 `ctx.throw`                                          | [约束响应](/zh/web/response)                                |
| 统一错误 JSON / Exception Filter                    | `formatError` 挂在 routers 外层                                             | [错误格式](/zh/web/errors)                                  |
| 响应套壳 `{ code, data }`                           | 应用级 `envelope`                                                           | [响应体套壳](/zh/web/envelope)                              |

同一套中间件模型还能挂到 [Console](/zh/console/)（指令、Cron、落盘 OpenAPI）。HTTP 只是舞台之一——迁完 Web 后，把「刷缓存、导数据」写成 commander，往往比再开一个 Express 脚本干净。

## 建议目录怎么摆

脚手架生成后，和迁移相关的目录大致是：

```text
src/
  web.ts                 # WebApp 入口（listen）
  cli.ts                 # Console 入口（指令 / Cron）
  ws.ts                  # WebSocket 入口（选了 websocket 时）
  routers/               # *.router.ts，每个文件一个 Router（对 Controller / 路由模块）
  channels/              # *.channel.ts，每个文件一个 Channel（有 websocket 时）
  commanders/            # *.cmd.ts，每个文件一个 Commander
  schemas/               # 可复用的 query/body 字段表，*.schema.ts
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts，再挂进 mount
  configs/               # 环境配置
  models/                # *.model.ts（Drizzle / Mongoose）
  generated/             # Prisma 生成物
```

| 旧项目常见位置                               | 建议落到                                           |
| -------------------------------------------- | -------------------------------------------------- |
| `routes/`、`controllers/`、`*.controller.ts` | `src/routers/*.router.ts`                          |
| DTO / `dto/`、Zod schema、class-validator 类 | `src/schemas/*.schema.ts`（再挂 `query` / `body`） |
| `services/`、`providers/`                    | `src/services/*.service.ts`                        |
| 全局 middleware 文件                         | `src/middleware/`，再挂进 `WebApp.mount`          |
| `config/config.default.js` 里的中间件名单    | `web.ts` 的 `mount` 数组顺序                       |

Prisma / Drizzle / Mongoose 客户端：继续用现有 schema；接入方式见 [Prisma](/zh/orm/prisma) · [Drizzle](/zh/orm/drizzle) · [Mongoose](/zh/orm/mongoose)。不必为了迁框架重写表结构。

## 建议迁移顺序（一步一步）

按这个顺序推进，每一步都有可运行的检查点；跳步容易在「类型没有、运行时却有」或「校验进了 action」上卡住。

### 1. 拉空项目，先起服

```bash
pnpm create aomex
cd <project>
pnpm start
```

脚手架会带上 logger、language、关停等必填项，比空手 `new WebApp` 少漏字段。参数与选项见 [快速安装](/zh/starting/installation)。

检查点：浏览器或 curl 能打到脚手架自带的健康检查 / 示例路由。

### 2. 迁一条最简单的只读接口

打开源框架子篇，把一条 **GET、无鉴权、无复杂 body** 的接口写成 `src/routers/xxx.router.ts`，确认 `mount: [routers('./src/routers')]` 已挂上。

检查点：路径、状态码、JSON 与旧接口一致（可先写死返回值，不接库）。

### 3. 把校验挪进 mount

给这条路由挂上 `query()` / `params()`（有 POST 再挂 `body()`），删掉 action 里的 `Number(req.query.page)`、`parseInt`、手写 if。

检查点：缺参或类型错会 **422** 且不进 action；合法请求里 `ctx.query.page` 已是 number。

### 4. 接服务层与写接口

把查库从 action 挪到 `Service`，用 `combineServices` 注册；再迁 POST/PATCH 与鉴权。

检查点：HTTP 与一条 Console 指令能调到同一个 `services.xxx` 方法。

### 5. 中间件、鉴权、文档、关停

全站 CORS / 访问日志放 `WebApp.mount`；一组私有 API 用 [`@aomex/auth`](/zh/web/auth/) 的 `auth.authenticate(...)`（不要手写读 token 的中间件）；需要对外文档时接 OpenAPI。生产再核对 `proxyIP`、`shutdown`、集群——见 [多进程与扩容](/zh/advanced/cluster)。

## 三类挂载，别挂错层

迁中间件时最容易「整站鉴权把健康检查也挡了」。记住三层：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(), // 全站
    withRequestId, // 全站
    routers('./src/routers'), // 路由入口，一般靠后
  ],
});
```

| 层级                | 干什么          | 例子                                                       |
| ------------------- | --------------- | ---------------------------------------------------------- |
| `WebApp.mount`      | 每条 HTTP 都要  | CORS、访问日志、formatError、requestId                     |
| `Router({ mount })` | 这一组 URL 都要 | `/admin` 挂 `auth.authenticate('bearer')`（`@aomex/auth`） |
| 单条路由的 `mount`  | 只有这一条      | 本条独有的 `body()`，或 `auth.authorize(...)`              |

`routers(...)` 要放在依赖「已进路由」的逻辑之后；`formatError` 要包在 routers **外面**才能接到各路由的 `ctx.throw`。细则见 [中间件](/zh/core/middleware) · [错误格式](/zh/web/errors)。

## 输入：先验再进业务

不论你从哪个框架来，迁完后都尽量遵守：

1. 在 mount 声明 `query` / `body` / `params`（或 `attach` 上传）。
2. action 里只读 `ctx.query` / `ctx.body` / `ctx.params`，不要再读未校验的 `ctx.request.query` 当业务输入。
3. 多条接口共用的字段抽到 `src/schemas/*.schema.ts`。

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:10]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { username: ctx.body.username });
  },
});
```

配错时：字段校验失败是 **422**；JSON 包过大可能是 **413**（应用级 `body.payload.maxSize`）。见 [查询字符串](/zh/web/query) · [请求实体](/zh/web/body)。

## 响应与错误：显式写出

aomex 不会把 action 的 `return` 自动当成响应体（这一点和 Nest / Fastify / Hono 的部分写法不同）。成功用 `ctx.send`，业务拒绝用 `ctx.throw`：

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router();

router.get('/users/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

| 场景               | 写法                         |
| ------------------ | ---------------------------- |
| 200 JSON           | `ctx.send(data)`             |
| 201 创建           | `ctx.send(201, data)`        |
| 204 无体           | `ctx.send(204)`              |
| 4xx / 5xx 给客户端 | `ctx.throw(status, message)` |
| 跳转               | `ctx.redirect(url)`          |

公开的 4xx 用 `ctx.throw`，避免 `throw new Error` 被当成未处理 5xx 刷脏日志。分支里写完 throw 后若还有 `ctx.send(user)` 这类后续逻辑，用 `return ctx.throw(...)`，类型才能把 `user` 收窄成存在；只 `ctx.throw` 不 `return` 时，后面往往仍被当成可能为空。统一错误信封用 [formatError](/zh/web/errors)。

## 什么通常不用重写

- Prisma / Drizzle / Mongoose 模型与迁移脚本（换接入与生成流程即可）
- 与框架无关的纯函数、领域计算、调用第三方 SDK 的薄封装
- 前端与移动端客户端（只改 base URL / 错误码约定时再动）

## 什么必须改

- 所有 HTTP 入口与路由注册方式
- 依赖 `req`/`res`/`@Req()`/`c.set` 的中间件签名
- 散落在 handler 里的输入 parse
- 把「返回值即响应」改成 `ctx.send`
- Nest 的 Module 图、Egg 的约定加载——改为显式文件与 `mount` 顺序

## 按框架选篇

| 你现在用 | 子篇                                        | 会特别展开的差异                                                   |
| -------- | ------------------------------------------- | ------------------------------------------------------------------ |
| Express  | [从 Express 迁移](/zh/migrate/from-express) | `req`/`res`/`next(err)`、无内置校验、第三方中间件怎么包            |
| Koa      | [从 Koa 迁移](/zh/migrate/from-koa)         | `ctx.body` → `ctx.send`、Props 泛型、与 `@koa/router` 对照         |
| NestJS   | [从 NestJS 迁移](/zh/migrate/from-nestjs)   | Module/DI、DTO→`*.schema.ts`、Guard/Interceptor、Swagger           |
| Fastify  | [从 Fastify 迁移](/zh/migrate/from-fastify) | JSON Schema、`preHandler`、插件封装                                |
| Hono     | [从 Hono 迁移](/zh/migrate/from-hono)       | 链式 API、`c.json`、边缘运行时与 Node 的界限                       |
| Egg      | [从 Egg 迁移](/zh/migrate/from-egg)         | 约定目录、`router.js`+Controller、`ctx.service`、config 中间件名单 |

选好子篇后，鉴权策略、envelope、集群、自定义验证器等专有概念跟文内链接进现有专页；专栏负责「旧写法怎么对上」，不把专页整本再抄一遍。
