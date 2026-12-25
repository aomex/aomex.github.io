---
outline: deep
---

# 快速安装

aomex 用来写 Node.js 服务：一边给浏览器或 App 提供 HTTP 接口，一边提供终端指令和定时任务。这一页用官方脚手架从零建一个项目。脚手架会把日志、语言、关停这些必填项先配好。启动后，浏览器打开首页能看到 `Hello World`。

## 前提

本机需要 [Node.js](https://nodejs.org/) `>=26.13.0`。打开终端执行 `node -v`，应看到 `v26.13.0` 或更高。版本更低时，先到官网装当前要求的版本。

包管理器用 `pnpm`、`yarn` 或 `npm` 都可以。下面示例默认 `pnpm`。还没装 pnpm 时，可以先用 Node 自带的 npm：

```bash
npm install -g pnpm
```

脚手架生成的项目会用 Docker 拉起本地 Redis；选了数据库时还会拉起对应数据库。请先打开 [Docker](https://docs.docker.com/)（或 [OrbStack](https://orbstack.dev/)），确认它正在运行。没开 Docker 时，后面的 `pnpm start` 会卡在拉容器这一步。[pnpm](https://pnpm.io/) 用来装依赖、跑脚本。

## 创建项目

在你想放项目的目录打开终端，执行下面任意一条。用哪条启动，脚手架就会选用对应的包管理器，也可以稍后用 `--pm` 覆盖。

```bash
pnpm create aomex
yarn create aomex
npm create aomex
```

终端会一项项问你。第一次可以按提示选；不确定时先用默认值，项目建好后再改。

| 提示大概在问什么 | 你可以怎么选 |
| --- | --- |
| 项目目录名 | 用小写字母、数字、连字符或下划线，例如 `my-api`。不要用空格 |
| 启用哪些平台 | 默认勾选 Web（HTTP）和 Console（指令 / Cron）。需要长连接推送时再勾 Websocket |
| 用哪种 ORM | ORM 就是帮你读写数据库的库。还没定库可以选「无」 |
| 数据库 | 选了 Prisma 或 Drizzle 才会问。Drizzle 目前支持 MySQL / PostgreSQL / SQLite |
| 身份认证 | 登录、令牌相关。还没做登录可以选「无」 |
| 时区 | 进程用的时区，例如 `Asia/Shanghai` |

有几项交互时不会问，直接用默认值：文档 UI 默认 Scalar、日志默认打到终端和文件、Web 中间件默认带访问日志和链路追踪、集群默认单进程。需要改时，用后面的命令行参数。

创建过程中脚手架会自动安装依赖。终端最后出现「项目创建成功」，并提示类似：

```bash
cd my-api && pnpm start
```

项目名如果写成了 `HelloAomex`，目录会被收成小写连字符形式（例如 `hello-aomex`）。后面请按终端实际打印的目录名进入。当前目录里已经有同名且非空的文件夹时，脚手架会停下来，让你换一个项目名。Node 版本不够时，命令会直接失败。

## 启动并打开首页

进入项目目录（把 `my-api` 换成你的实际目录名）：

```bash
cd my-api
pnpm start
```

创建时选的是 yarn 或 npm 的话，把命令换成 `yarn start` 或 `npm start`。

`pnpm start` 会复制 `.env`（如果还没有）、用 Docker 拉起本地依赖、启动 HTTP 服务；选了 Console 时还会启动定时任务进程。成功时终端里会出现类似：

```text
HTTP server is listening, visit http://localhost:3000
```

用浏览器打开 [http://localhost:3000](http://localhost:3000)。脚手架自带的首页路由会返回：

```text
Hello World
```

端口默认是 `3000`。若你在 `.env` 里写了 `PORT=3001`，地址改成对应端口。Docker 没开时，启动脚本会在拉容器时失败，HTTP 起不来。端口被占用时，换一个 `PORT`，或关掉占用 3000 的程序后再启动。浏览器打不开时，先看终端有没有 `listening` 那一行。停掉服务：在跑 `pnpm start` 的那个终端按 `Ctrl+C`。

## 确认终端指令也能跑

HTTP 起来之后，另开一个终端，进入同一个项目目录，执行：

```bash
pnpm aomex -h
```

你应该看到可用指令列表。脚手架自带一条 `hello`：

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

终端会打出类似 `Hello World` / `Hello Ada` 的日志。`package.json` 里的 `aomex` 脚本指向 `@aomex/console/bin`，说明见 [Console 应用入口](/zh/console/)。当前目录不是项目根目录时，会找不到 `package.json` 或 `node.config.json`，先 `cd` 进项目再执行。

## 用参数跳过询问

写脚本或 CI 时，可以用参数跳过询问。没传的项：会询问的仍会问；本来就不询问的仍用默认值。参数必须全部传齐，才会完全不再提问。

| 参数 | 干什么 | 什么时候用 / 默认 | 示例 |
| --- | --- | --- | --- |
| `--project` | 项目目录名 | 不传则询问。只能小写字母、数字、`-`、`_` | `--project=my-api` |
| `--node` | 写入项目的 Node 版本 | 不传则用当前最新 LTS，且不低于 `26.13.0`。不会再弹出选择 | `--node=26.13.0` |
| `--pm` | 包管理器 | 不传则跟你执行的 create 命令走 | `--pm=pnpm` |
| `--platforms` | 启用哪些平台 | 不传则询问。默认 Web + Console。勾选 `websocket` 会自动带上 `web` | `--platforms=web,console,websocket` |
| `--orm` | 用哪种 ORM | 不传则询问。可选 `prisma` / `drizzle` / `mongoose` / `none` | `--orm=prisma` |
| `--db` | 数据库 | 选了 Prisma 或 Drizzle 时才需要。Drizzle 仅 `mysql` / `postgresql` / `sqlite` | `--db=mysql` |
| `--auth` | 认证，逗号多选 | 不传则询问。`none` 表示不启用。还可写 `oauth2-client`、`wechat` 等入口 | `--auth=bearer,jwt` |
| `--oauth2-presets` | OAuth2 厂商 | 和 `oauth2-client` 一起用，只生成你点名的厂商 | `--oauth2-presets=github,google` |
| `--web-plugins` | 额外 Web 中间件 | 不询问。默认 `access-log,async-trace`。`cors` / `etag` / `helmet` / `response-time` 始终安装 | `--web-plugins=access-log,async-trace` |
| `--docs` | 接口文档页面 | 不询问。默认 `scalar`。可选 `swagger` / `redoc` / `none` | `--docs=scalar` |
| `--logger` | 日志出口，逗号多选 | 不询问。默认 `console,file` | `--logger=console,file` |
| `--console-middlewares` | Console 侧插件 | 不询问。`cron` 始终安装，可再追加如 `openapi` | `--console-middlewares=openapi` |
| `--lang` | 框架提示文案的默认语言 | 不询问。默认本机语言，匹配不到则 `en-US` | `--lang=zh-CN` |
| `--tz` / `--timezone` | 进程时区 | 不传则询问 | `--tz=Asia/Shanghai` |
| `--cluster` | 多进程方案 | 不询问。默认 `none`。三种方案不要叠用 | `--cluster=none` |

一键生成示例（在项目外的目录执行）：

```bash
pnpm create aomex -- \
  --project=hello-aomex \
  --node=26.13.0 \
  --pm=pnpm \
  --platforms=web,console \
  --orm=prisma \
  --db=mysql \
  --auth=bearer \
  --web-plugins=access-log,async-trace \
  --docs=scalar \
  --logger=console,file \
  --console-middlewares=openapi \
  --lang=zh-CN \
  --tz=Asia/Shanghai \
  --cluster=none
```

`--orm=drizzle --db=sqlserver` 这种组合不受支持，需要改成 Drizzle 支持的库，或改用 Prisma。`--platforms=websocket` 时仍会带上 Web，因为 WebSocket 挂在 HTTP 服务上。

## 生成出来的文件，平时改哪里

版本不同，文件可能略有增减。先记住这几条：

- `src/web.ts`：启动 HTTP
- `src/cli.ts`：启动终端指令、Cron、把 OpenAPI 落到磁盘
- `src/routers/`：写接口
- `src/commanders/`：写终端指令
- `src/services/`：查库、缓存、调第三方
- `src/middleware/`：鉴权、错误格式、访问日志等，写好后再挂到 `web.ts` 或某条路由上

| 文件 / 目录 | 你改它做什么 |
| --- | --- |
| `src/web.ts` | 起 HTTP。必填的 logger、language、proxyIP 脚手架已经写好，先不要删 |
| `src/cli.ts` | 起终端指令 / Cron / 落盘 OpenAPI |
| `src/ws.ts` | 起 WebSocket（创建时勾了 websocket 才有） |
| `src/routers/` | 写接口。文件名必须是 `xxx.router.ts`，并导出 Router |
| `src/channels/` | 写 WebSocket 事件，文件名 `xxx.channel.ts`（有 ws 时） |
| `src/commanders/` | 写 CLI 指令，文件名 `xxx.cmd.ts` |
| `src/middleware/` | 可复用中间件，文件名 `xxx.md.ts` |
| `src/services/` | 业务逻辑。查库不要堆进路由的 action |
| `src/schemas/` | 多条接口共用的校验字段，文件名 `xxx.schema.ts` |
| `src/configs/` | 读环境变量、按环境切换配置 |
| `src/models/` | Drizzle / Mongoose 模型（选了对应 ORM 时） |
| `src/generated/` | Prisma 生成物（选了 Prisma 时），不要手改 |
| `prisma/schema.prisma` | Prisma 的模型和关系（选了 Prisma 时） |
| `drizzle.config.ts` | Drizzle 迁移配置（选了 Drizzle 时） |
| `.env` | 本地密钥和端口。不要提交到 git |
| `aomex.md` | 给 AI 看的项目约定；根目录 `AGENTS.md` 会指向它 |

用不到的目录可以以后再删。跨域、鉴权、接口文档这些能力在独立的 `@aomex/*` 包里，用到再装。

## 加一条 `/hello` 接口

目标是新增 `GET /hello`，浏览器访问后看到 JSON。`routers('./src/routers')` 会读取 `src/routers/` 目录，把里面导出的 Router 挂到应用上，所以新建路由文件即可，一般不用改 `src/web.ts`。

在项目里新建 `src/routers/hello.router.ts`，贴进下面整段。`query()` 用来声明网址 `?` 后面的参数；`rule.string().default('world')` 表示没传 `name` 时当作 `world`，传了就必须是字符串。

```typescript
// src/routers/hello.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', { // [!code focus:8]
  mount: [
    query({ name: rule.string().default('world') }),
  ],
  action: async (ctx) => {
    ctx.send({ message: `hello, ${ctx.query.name}` });
  },
});
```

如果 `pnpm start` 还在跑，保存文件后多半会自动重载。没有重载就先 `Ctrl+C`，再执行一次 `pnpm start`。

浏览器打开：

- [http://localhost:3000/hello](http://localhost:3000/hello) → 应看到 `{"message":"hello, world"}`
- [http://localhost:3000/hello?name=ada](http://localhost:3000/hello?name=ada) → 应看到 `{"message":"hello, ada"}`

文件名不是 `*.router.ts`，或没有 `export const router = new Router()` 时，这条路由不会被挂上，访问 `/hello` 会 404。漏写 `ctx.send` 的话，浏览器可能一直等到超时。`name` 传成无法通过校验的值时，请求不会进入 action，而是返回校验失败（常见是 422）。

## 自己加一条指令

Console 和 Web 共用 `src/services/` 和 `src/schemas/`。指令文件放在 `src/commanders/`。脚手架已经带了 `hello`，你可以直接跑：

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

想自己加指令时，按 `xxx.cmd.ts` 新建文件，写法见 [Console 应用入口](/zh/console/)。定时任务见 [Cron](/zh/console/cron)，把接口说明落到文件见 [生成OpenAPI](/zh/openapi/)。

接口怎么登记、字段怎么验，接着看 [Web 应用入口](/zh/web/) 和 [接口路由](/zh/web/router)。从 Express、Koa、NestJS、Fastify、Hono、Egg 迁过来时，对照写法见 [迁移指南](/zh/migrate/)。
