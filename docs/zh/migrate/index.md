---
outline: deep
---

# 迁移指南总览

项目如果是用 Express、Koa、NestJS、Fastify、Hono 或 Egg 写的，这一页帮你迁到 aomex。查库、算价、调第三方这类纯业务多数可以原样搬过来。要换的是：应用怎么启动、路由怎么登记、输入怎么先检查、响应怎么写出去。

不必停机把整仓重写一遍。常见做法是脚手架拉新项目，先迁一条只读接口，再迁登录和写接口，最后切流量。旧服务可以暂时并存。每个源框架的逐行对照在下面的子篇里。还没有 aomex 项目时，先按 [快速安装](/zh/starting/installation) 建好，并确认浏览器能打开 `Hello World`。本机需要 Node.js `>=26.13.0`，Docker 也要在运行。

## 先把旧词对上新词

迁的时候不要按旧习惯去找 Module、`app.use(express.json())` 这类入口。先看这张表：

| 你习惯的东西 | 在 aomex 里 | 深入阅读 |
| --- | --- | --- |
| `app.listen` / `NestFactory` / 约定式启动 | `new WebApp({ logger, language, proxyIP, mount })` 再 `listen` | [Web 应用入口](/zh/web/) |
| `app.get` / `@Controller` / `router.get` | `new Router()`，再用 `routers('./src/routers')` 挂上 | [接口路由](/zh/web/router) |
| DTO、手写 parse、Zod、JSON Schema | `src/schemas/*.schema.ts`，再挂 `query()` / `body()` / `params()` | [schema](/zh/validators/schema) · [验证器](/zh/validators/) |
| 全局 `app.use`、Guard、插件 | `WebApp` 的 `mount`、`Router({ mount })`、单条路由的 `mount` | [中间件](/zh/core/middleware) |
| 注入 Service / `ctx.service` | `combineServices` 登记后，业务里 `import { services }` | [服务层](/zh/core/service) |
| `res.json` / `ctx.body =` / `c.json` | 成功用 `ctx.send`；业务拒绝用 `ctx.throw` | [约束响应](/zh/web/response) |
| 统一错误 JSON | `formatError` 挂在 routers 外侧 | [错误格式](/zh/web/errors) |
| 响应套一层 `{ code, data }` | 应用级 `envelope` | [响应体套壳](/zh/web/envelope) |

第一次看到的词：

- **mount**：把中间件或路由挂到应用上。数组里越靠前，越先碰到请求。
- **Router**：一组 HTTP 路径的登记处。每个领域通常一个 `*.router.ts` 文件。
- **action**：真正处理这一条请求的函数。
- **ctx**：这一次请求的上下文。读参数、写响应都通过它。

同一套中间件也能挂到 [Console](/zh/console/)。HTTP 迁完后，把「刷缓存、导数据」写成指令，往往比再开一个独立脚本清楚。路由上挂了校验之后，业务代码里的字段类型会收窄；漏挂就不会有可信的 `ctx.query`。同一套校验规则既挡脏数据，也参与 [生成 OpenAPI](/zh/openapi/)。

## 目录怎么摆

脚手架生成后，和迁移相关的目录大致是：

```text
src/
  web.ts                 # WebApp 入口（listen）
  cli.ts                 # Console 入口（指令 / Cron）
  ws.ts                  # WebSocket 入口（选了 websocket 时）
  routers/               # *.router.ts，每个文件一个 Router
  channels/              # *.channel.ts（有 websocket 时）
  commanders/            # *.cmd.ts
  schemas/               # 可复用的 query/body 字段表
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts，再挂进 mount
  configs/               # 环境配置
  models/                # *.model.ts（Drizzle / Mongoose）
  generated/             # Prisma 生成物
```

| 旧项目常见位置 | 建议落到 |
| --- | --- |
| `routes/`、`controllers/` | `src/routers/*.router.ts` |
| DTO、Zod schema、校验类 | `src/schemas/*.schema.ts`，再挂 `query` / `body` |
| `services/`、`providers/` | `src/services/*.service.ts` |
| 全局 middleware 文件 | `src/middleware/`，再挂进 `WebApp` 的 `mount` |
| 配置文件里的中间件名单 | `src/web.ts` 里 `mount` 数组的顺序 |

Prisma / Drizzle / Mongoose 可以继续用现有表结构，接入方式见 [Prisma](/zh/orm/prisma) · [Drizzle](/zh/orm/drizzle) · [Mongoose](/zh/orm/mongoose)。不必为了换框架重写库表。

## 按这个顺序迁

每一步都有能亲眼看到的检查点。跳步时，常见卡点是类型里没有、运行时却有，或者脏数据已经进了 action。

### 1. 拉空项目，先起服

```bash
pnpm create aomex
cd <project>
pnpm start
```

浏览器打开 `http://localhost:3000` 能看到 `Hello World`。参数说明见 [快速安装](/zh/starting/installation)。

### 2. 迁一条最简单的只读接口

打开你原来那个框架对应的子篇，把一条 GET、不用登录、没有复杂请求体的接口写成 `src/routers/xxx.router.ts`。先写死返回值也可以，不必马上接数据库。

确认 `src/web.ts` 的 `mount` 里已有：

```typescript
mount: [routers('./src/routers')],
```

路径、状态码、JSON 应和旧接口一致。

### 3. 把校验挪进 mount

给这条路由挂上 `query()` / `params()`（有 POST 再挂 `body()`），删掉 action 里的 `Number(...)`、`parseInt`、手写 if。

新建或改路由文件，例如：

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:10]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
  },
});
```

访问 `/users` 时 JSON 里 `page` 是数字 `1`；访问 `/users?page=abc` 应得到 **422**，并且不会进入 action。

### 4. 接服务层与写接口

把查库从 action 挪到 Service，用 `combineServices` 登记；再迁 POST / PATCH 和登录。一条 HTTP 接口和一条 Console 指令应能调到同一个 `services.xxx` 方法。

### 5. 中间件、鉴权、文档、关停

全站跨域、访问日志放进 `WebApp` 的 `mount`。一组需要登录的接口用 [`@aomex/auth`](/zh/web/auth/) 的 `auth.authenticate(...)`，不要手写读 token 的中间件。需要对外文档时再接 OpenAPI。上生产前核对 `proxyIP`、关停和多进程，见 [多进程与扩容](/zh/advanced/cluster)。

## 中间件挂在哪一层

迁中间件时最容易把健康检查也挡在登录后面。记住三层：

```typescript
// src/web.ts（只演示 mount 顺序；logger / language / proxyIP 脚手架已写好）
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:4]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

| 层级 | 干什么 | 例子 |
| --- | --- | --- |
| `WebApp` 的 `mount` | 每条 HTTP 都要经过 | CORS、访问日志、formatError、requestId |
| `Router({ mount })` | 这一组 URL 都要经过 | `/admin` 挂 `auth.authenticate('bearer')` |
| 单条路由的 `mount` | 只有这一条 | 本条独有的 `body()`，或 `auth.authorize(...)` |

`routers(...)` 放在依赖「已经进入路由」的逻辑之后。`formatError` 要挂在 routers 外侧，才能接到各路由里的 `ctx.throw`。细则见 [中间件](/zh/core/middleware) · [错误格式](/zh/web/errors)。把登录挂在全站 `mount` 最前面时，`/` 和健康检查也会变成 401。

## 输入先验再进业务

不论你从哪个框架来，迁完后都尽量：在 mount 里声明 `query` / `body` / `params`（上传用 `attach`）；action 里只读 `ctx.query` / `ctx.body` / `ctx.params`，不要把未校验的 `ctx.request.query` 当业务输入；多条接口共用的字段抽到 `src/schemas/*.schema.ts`。

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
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

启动后自测：

```bash
curl 'http://localhost:3000/users?page=2'
curl -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

字段校验失败是 **422**；JSON 包过大可能是 **413**（在 `WebApp` 里调 `body.payload.maxSize`）。见 [查询字符串](/zh/web/query) · [请求实体](/zh/web/body)。

## 响应要显式写出

aomex 不会把 action 的 `return` 自动当成响应体。成功用 `ctx.send`，业务拒绝用 `ctx.throw`。

先在同一文件里放一个可粘贴的查找函数，方便你本地验证（接上数据库后再换成真正的查询）：

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

const findUser = async (id: number) => {
  if (id === 1) {
    return { id: 1, name: 'Ada' };
  }
  return null;
};

router.get('/:id', { // [!code focus:10]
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

自测：

```bash
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
```

你应分别看到 200 + JSON、404、422。

| 场景 | 写法 |
| --- | --- |
| 200 JSON | `ctx.send(data)` |
| 201 创建 | `ctx.send(201, data)` |
| 204 无正文 | `ctx.send(204)` |
| 4xx / 5xx 给客户端 | `ctx.throw(status, message)` |
| 跳转 | `ctx.redirect(url)`，省略状态码时默认 302 |

公开的 4xx 用 `ctx.throw`。`if (!user)` 之后还要用 `user` 时，写成 `return ctx.throw(...)`，类型才能收窄。统一错误信封用 [formatError](/zh/web/errors)。只 `return` 数据、不调用 `ctx.send` 时，客户端拿不到你以为已经返回的 JSON。

## 哪些不用重写、哪些必须改

数据库模型和迁移脚本可以留下，换接入与生成流程即可。与框架无关的纯函数、领域计算、调用第三方 SDK 的薄封装也可以留下。前端和移动端只有 base URL 或错误码约定变了再改。

必须改的是：所有 HTTP 入口和路由注册方式；依赖旧框架 `req` / `res` / Context 的中间件；散落在处理函数里的输入解析；把「返回值即响应」改成 `ctx.send`；Nest 的 Module、Egg 的约定加载，改为显式文件和 `mount` 顺序。

## 按现在用的框架选篇

| 你现在用 | 子篇 | 会特别展开的差异 |
| --- | --- | --- |
| Express | [从 Express 迁移](/zh/migrate/from-express) | `req` / `res` / `next(err)`、无内置校验、第三方中间件怎么改 |
| Koa | [从 Koa 迁移](/zh/migrate/from-koa) | `ctx.body` 改成 `ctx.send`、与 `@koa/router` 对照 |
| NestJS | [从 NestJS 迁移](/zh/migrate/from-nestjs) | Module / 依赖注入、DTO 改成 `*.schema.ts`、Guard |
| Fastify | [从 Fastify 迁移](/zh/migrate/from-fastify) | JSON Schema、`preHandler`、插件 |
| Hono | [从 Hono 迁移](/zh/migrate/from-hono) | 链式 API、`c.json`、只能跑在 Node 上 |
| Egg | [从 Egg 迁移](/zh/migrate/from-egg) | 约定目录、`router.js` + Controller、`ctx.service` |

选好子篇后，鉴权、envelope、集群这些专有概念跟文内链接进现有专页。
