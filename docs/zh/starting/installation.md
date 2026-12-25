---
outline: deep
---

# 快速安装

从零拉起一个能跑的 aomex 项目：HTTP 能访问，终端也能跑指令。脚手架把 logger / language / 关停等必填项带好，比空手搭省事。脚手架要求 **Node.js `>=26.13.0`**。

用哪条命令启动，就会自动选用对应包管理器（也可用 `--pm` 覆盖）。

```bash
pnpm create aomex
yarn create aomex
npm create aomex
```

按提示选择 ORM、认证、中间件等；生成后进入目录启动：

```bash
cd <project>
pnpm start   # 或 yarn start / npm start
```

生成项目根目录含 `AGENTS.md` → `aomex.md`，供 AI 按约定扩展代码。

起来之后浏览器打一下健康检查或首页（端口看模板的 PORT）。终端侧（`package.json` 里 `aomex` 脚本指向 `@aomex/console/bin`，见 [Console 应用入口](/zh/console/)）：

```bash
pnpm aomex -h
```

## 非交互参数

所有可选项都可用 CLI 参数跳过询问（适合脚本 / CI）。未传的项仍会交互询问。

| 参数                    | 说明                                                                     | 示例                                              |
| ----------------------- | ------------------------------------------------------------------------ | ------------------------------------------------- |
| `--project`             | 项目目录名                                                               | `--project=my-api`                                |
| `--node`                | Node 版本（不传则交互选择 LTS，≥26.13.0）                                | `--node=26.13.0`                                  |
| `--pm`                  | 包管理器（默认跟 create 命令走）                                         | `--pm=pnpm` \| `yarn` \| `npm`                    |
| `--orm`                 | ORM                                                                      | `--orm=prisma` \| `drizzle` \| `mongoose` \| `none` |
| `--db`                  | 数据库（`--orm=prisma` 或 `--orm=drizzle`；Drizzle 仅 mysql / postgresql / sqlite） | `--db=mysql` \| `postgresql` \| …                 |
| `--auth`                | 认证策略，逗号多选；`none` 表示无                                        | `--auth=bearer,jwt` \| `--auth=none`              |
| `--web-plugins`         | 可选 Web 中间件（`cors` / `etag` / `helmet` / `response-time` 始终安装） | `--web-plugins=access-log,async-trace`            |
| `--docs`                | 文档 UI                                                                  | `--docs=swagger` \| `redoc` \| `scalar` \| `none` |
| `--logger`              | 日志出口，逗号多选                                                       | `--logger=console,file`                           |
| `--console-middlewares` | Console 插件；`cron` 始终安装，可追加                                    | `--console-middlewares=openapi`                   |
| `--lang`                | 默认语言（BCP 47）                                                       | `--lang=zh-CN`                                    |
| `--docker`              | 是否生成 Docker 生产部署产物                                             | `--docker=true` \| `false`                        |
| `--tz` / `--timezone`   | 进程时区                                                                 | `--tz=Asia/Shanghai`                              |
| `--cluster`             | 集群方案（勿叠用）                                                       | `--cluster=none` \| `cluster-listen` \| `pm2`     |

CI 或非交互一键生成示例（参数传全则不再提问）：

```bash
pnpm create aomex -- \
  --project=HelloAomex \
  --node=26.13.0 \
  --pm=pnpm \
  --orm=prisma \
  --db=mysql \
  --auth=bearer \
  --web-plugins=access-log,async-trace \
  --docs=swagger \
  --logger=console,file \
  --console-middlewares=openapi \
  --lang=zh-CN \
  --docker=true \
  --tz=Asia/Shanghai \
  --cluster=none
```

## 目录结构

脚手架大概长这样（版本不同会微调）。先抓住三条线：`src/web.ts` 起 HTTP，`src/cli.ts` 起终端 / Cron / OpenAPI 落盘，`src/routers/` 与 `src/commanders/` 各写接口与指令；鉴权、错误格式、访问日志等可复用中间件放 `src/middleware/`，查库、缓存放进 `src/services/`，**两边共用**。选了 WebSocket 时还会有 `src/ws.ts` 和 `src/channels/`。

| 文件 / 目录       | 你改它做什么                                                                      |
| ----------------- | --------------------------------------------------------------------------------- |
| `src/web.ts`      | 起 HTTP                                                                           |
| `src/cli.ts`      | 起终端指令 / Cron / 落盘 OpenAPI                                                  |
| `src/ws.ts`       | 起 WebSocket（选了 websocket 模板时才有）                                         |
| `src/routers/`    | 写接口，文件名 `xxx.router.ts`                                                    |
| `src/channels/`   | 写 WebSocket 事件，文件名 `xxx.channel.ts`（有 ws 时）                            |
| `src/commanders/` | 写 CLI 指令，文件名 `xxx.cmd.ts`                                                  |
| `src/middleware/` | 鉴权、formatError、访问日志、Swagger 等可复用中间件，文件名 `xxx.md.ts`，再挂到 `web.ts` / 路由 mount |
| `src/services/`   | 查库、缓存、发邮件——业务 SQL 别塞进路由 `action`；缓存是 `cache.service.ts`       |
| `src/schemas/`    | 可复用校验，文件名 `xxx.schema.ts`（OpenAPI 与 CLI 共用同一份）                   |
| `src/configs/`    | 读环境变量、按环境切换配置                                                        |
| `src/models/`     | Drizzle / Mongoose 模型，文件名 `xxx.model.ts`（选了对应 ORM 时）                 |
| `src/generated/`  | Prisma 生成物（选了 Prisma 时），业务代码不要手改                                 |
| `drizzle.config.ts` | Drizzle 迁移配置（选了 Drizzle 时），表文件扫 `src/models/*.model.ts`            |
| `prisma/schema.prisma` | Prisma 模型与关系（选了 Prisma 时）                                          |
| `aomex.md`        | 给 AI 的项目约定；根目录 `AGENTS.md` 会指向它                                     |

用不到的（prisma、i18n…）删掉即可，不必留着装门面。CORS、鉴权、OpenAPI 等是独立包，用到再装。

## 改一条接口试试

脚手架里已有 `src/routers/`。新文件用 `*.router.ts`，并 `export const router = new Router()`。`routers('./src/routers')` 会读这个目录，把导出的 Router 挂上。先验再进 action：

```typescript
// src/routers/hello.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', {
  mount: [
    query({ name: rule.string().default('world') }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.send({ message: `hello, ${ctx.query.name}` });
  },
});
```

`pnpm start` 后访问 `/hello?name=ada`，这时 `ctx.query.name` 已是 string。

## 跑一条指令试试

Console 与 Web **共用** services / schemas。改 `src/commanders/` 里的指令，或直接跑脚手架自带的：

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

定时任务、OpenAPI 落盘也走 `src/cli.ts`，见 [Cron](/zh/console/cron) · [生成OpenAPI](/zh/openapi/)。

## 下一步

1. [Web 应用入口](/zh/web/) — `WebApp` 必填项、language、关停
2. [接口路由](/zh/web/router) — mount、docs、disabled
3. [验证器](/zh/validators/) — 字段怎么验、类型怎么收窄
4. [服务层](/zh/core/service) — 查库、缓存往哪儿放
5. [Console 应用入口](/zh/console/) — 指令与 Cron

从 Express、Koa、NestJS、Fastify、Hono、Egg 等迁过来时，对照写法见 [迁移指南](/zh/migrate/)。框架版本变更见 [版本发布](/zh/starting/releases)。
