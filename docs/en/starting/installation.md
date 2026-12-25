---
outline: deep
---

# Quick install

aomex is for Node.js services: HTTP APIs for browsers or apps on one side, and terminal commands plus Cron jobs on the other. This page uses the official scaffold to create a project from scratch. The scaffold fills in required items such as logging, language, and shutdown. After you start the server, opening the home page in a browser shows `Hello World`.

## Prerequisites

You need [Node.js](https://nodejs.org/) `>=26.13.0` on this machine. Open a terminal and run `node -v`. You should see `v26.13.0` or later. If the version is lower, install the version the site currently requires.

`pnpm`, `yarn`, or `npm` all work. The examples below default to `pnpm`. If you do not have pnpm yet, you can install it with the npm that ships with Node:

```bash
npm install -g pnpm
```

The generated project uses Docker to start local Redis; if you pick a database, it also starts that database. Open [Docker](https://docs.docker.com/) (or [OrbStack](https://orbstack.dev/)) first and confirm it is running. If Docker is not running, later `pnpm start` will stall while it tries to pull containers. [pnpm](https://pnpm.io/) installs dependencies and runs scripts.

## Create a project

Open a terminal in the directory where you want the project, and run any of the commands below. The create command you run picks the matching package manager; you can also override later with `--pm`.

```bash
pnpm create aomex
yarn create aomex
npm create aomex
```

The terminal asks questions one by one. The first time, you can follow the prompts; if you are unsure, keep the defaults and change them after the project exists.

| What the prompt is asking | How you can answer |
| --- | --- |
| Project directory name | Use lowercase letters, digits, hyphens, or underscores, for example `my-api`. Do not use spaces |
| Which platforms to enable | Web (HTTP) and Console (commands / Cron) are selected by default. Check Websocket only if you need long-lived push connections |
| Which ORM to use | An ORM is a library that reads and writes the database for you. If you have not chosen a database yet, you can pick “none” |
| Database | Asked only if you picked Prisma or Drizzle. Drizzle currently supports MySQL / PostgreSQL / SQLite |
| Authentication | Login and tokens. If you have not built login yet, you can pick “none” |
| Time zone | The time zone the process uses, for example `Asia/Shanghai` |

A few items are not asked in interactive mode and use defaults: docs UI defaults to Scalar, logs default to the terminal and a file, Web middleware defaults to access log and async trace, and cluster defaults to a single process. Change those later with the command-line flags.

During create, the scaffold installs dependencies for you. At the end the terminal prints a success message and something like:

```bash
cd my-api && pnpm start
```

If you typed the project name as `HelloAomex`, the directory is normalized to lowercase hyphen form (for example `hello-aomex`). Enter the directory name the terminal actually printed. If a non-empty folder with the same name already exists in the current directory, the scaffold stops and asks you to pick another project name. If Node is too old, the command fails immediately.

## Start the app and open the home page

Enter the project directory (replace `my-api` with your actual directory name):

```bash
cd my-api
pnpm start
```

If you created the project with yarn or npm, switch the command to `yarn start` or `npm start`.

`pnpm start` copies `.env` (if it does not exist yet), starts local dependencies with Docker, and starts the HTTP server. If you selected Console, it also starts the Cron process. On success the terminal shows something like:

```text
HTTP server is listening, visit http://localhost:3000
```

Open [http://localhost:3000](http://localhost:3000) in a browser. The home route that ships with the scaffold returns:

```text
Hello World
```

The default port is `3000`. If you set `PORT=3001` in `.env`, use that port in the URL. If Docker is not running, the start script fails while pulling containers, and HTTP does not come up. If the port is taken, pick another `PORT`, or stop the program that is using 3000, then start again. If the browser cannot open the page, first check whether the terminal printed the `listening` line. To stop the server, press `Ctrl+C` in the terminal that is running `pnpm start`.

## Confirm terminal commands run too

After HTTP is up, open another terminal, enter the same project directory, and run:

```bash
pnpm aomex -h
```

You should see the list of available commands. The scaffold includes a `hello` command:

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

The terminal prints logs similar to `Hello World` / `Hello Ada`. The `aomex` script in `package.json` points at `@aomex/console/bin`. See [Console app entry](/en/console/). If the current directory is not the project root, you will not find `package.json` or `node.config.json`. `cd` into the project first.

## Skip prompts with flags

For scripts or CI, you can skip prompts with flags. For items you omit: questions that would have been asked are still asked; items that were never asked still use defaults. You must pass every flag to skip prompting entirely.

| Flag | What it does | When to use / default | Example |
| --- | --- | --- | --- |
| `--project` | Project directory name | Omit to be asked. Only lowercase letters, digits, `-`, `_` | `--project=my-api` |
| `--node` | Node version written into the project | Omit to use the current latest LTS, and not below `26.13.0`. No picker appears | `--node=26.13.0` |
| `--pm` | Package manager | Omit to follow the create command you ran | `--pm=pnpm` |
| `--platforms` | Which platforms to enable | Omit to be asked. Default is Web + Console. Checking `websocket` also includes `web` | `--platforms=web,console,websocket` |
| `--orm` | Which ORM to use | Omit to be asked. Options: `prisma` / `drizzle` / `mongoose` / `none` | `--orm=prisma` |
| `--db` | Database | Needed only if you picked Prisma or Drizzle. Drizzle only accepts `mysql` / `postgresql` / `sqlite` | `--db=mysql` |
| `--auth` | Auth, comma-separated | Omit to be asked. `none` means do not enable. You can also write entry points such as `oauth2-client`, `wechat` | `--auth=bearer,jwt` |
| `--oauth2-presets` | OAuth2 vendors | Use together with `oauth2-client`. Only the vendors you name are generated | `--oauth2-presets=github,google` |
| `--web-plugins` | Extra Web middleware | Not asked. Default `access-log,async-trace`. `cors` / `etag` / `helmet` / `response-time` are always installed | `--web-plugins=access-log,async-trace` |
| `--docs` | API docs page | Not asked. Default `scalar`. Options: `swagger` / `redoc` / `none` | `--docs=scalar` |
| `--logger` | Log destinations, comma-separated | Not asked. Default `console,file` | `--logger=console,file` |
| `--console-middlewares` | Console-side plugins | Not asked. `cron` is always installed; you can append items such as `openapi` | `--console-middlewares=openapi` |
| `--lang` | Default language for framework messages | Not asked. Default is the machine language, or `en-US` if that does not match | `--lang=en-US` |
| `--tz` / `--timezone` | Process time zone | Omit to be asked | `--tz=Asia/Shanghai` |
| `--cluster` | Multi-process setup | Not asked. Default `none`. Do not stack the three setups | `--cluster=none` |

One-shot create (run this outside any project directory):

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
  --lang=en-US \
  --tz=Asia/Shanghai \
  --cluster=none
```

A combination such as `--orm=drizzle --db=sqlserver` is not supported. Switch to a database Drizzle supports, or use Prisma instead. `--platforms=websocket` still includes Web, because WebSocket is attached to the HTTP server.

## Which generated files you usually edit

File names can shift a bit between versions. Remember these first:

- `src/web.ts`: start HTTP
- `src/cli.ts`: start terminal commands, Cron, and write OpenAPI to disk
- `src/routers/`: write APIs
- `src/commanders/`: write terminal commands
- `src/services/`: database, cache, third-party calls
- `src/middleware/`: auth, error format, access log, and so on. Write them, then mount them on `web.ts` or on a route

| File / directory | What you change it for |
| --- | --- |
| `src/web.ts` | Start HTTP. The scaffold already wrote the required logger, language, and proxyIP. Do not delete them yet |
| `src/cli.ts` | Start terminal commands / Cron / write OpenAPI to disk |
| `src/ws.ts` | Start WebSocket (only if you checked websocket at create time) |
| `src/routers/` | Write APIs. The file name must be `xxx.router.ts`, and the file must export a Router |
| `src/channels/` | Write WebSocket events. File name `xxx.channel.ts` (when there is ws) |
| `src/commanders/` | Write CLI commands. File name `xxx.cmd.ts` |
| `src/middleware/` | Reusable middleware. File name `xxx.md.ts` |
| `src/services/` | Business logic. Do not pile database calls into a route action |
| `src/schemas/` | Validation fields shared by several APIs. File name `xxx.schema.ts` |
| `src/configs/` | Read env vars and switch config by environment |
| `src/models/` | Drizzle / Mongoose models (when you picked that ORM) |
| `src/generated/` | Prisma generated output (when you picked Prisma). Do not edit by hand |
| `prisma/schema.prisma` | Prisma models and relations (when you picked Prisma) |
| `drizzle.config.ts` | Drizzle migration config (when you picked Drizzle) |
| `.env` | Local secrets and port. Do not commit to git |
| `aomex.md` | Project conventions for AI. Root `AGENTS.md` points at it |

You can delete unused directories later. CORS, auth, API docs, and similar capabilities live in separate `@aomex/*` packages. Install them when you need them.

## Add a `/hello` API

The goal is to add `GET /hello` so the browser shows JSON. `routers('./src/routers')` reads the `src/routers/` directory and mounts every exported Router, so you usually only add a route file and do not need to change `src/web.ts`.

Create `src/routers/hello.router.ts` in the project and paste the whole block. `query()` declares the parameters after `?` in the URL. `rule.string().default('world')` means: if `name` is missing, treat it as `world`; if it is present, it must be a string.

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

If `pnpm start` is still running, saving the file usually reloads. If it does not reload, press `Ctrl+C`, then run `pnpm start` again.

Open in the browser:

- [http://localhost:3000/hello](http://localhost:3000/hello) → you should see `{"message":"hello, world"}`
- [http://localhost:3000/hello?name=ada](http://localhost:3000/hello?name=ada) → you should see `{"message":"hello, ada"}`

If the file name is not `*.router.ts`, or you did not write `export const router = new Router()`, this route is not mounted and `/hello` returns 404. If you omit `ctx.send`, the browser may wait until it times out. If `name` fails validation, the request never enters the action and returns a validation failure (commonly 422).

## Add a command of your own

Console and Web share `src/services/` and `src/schemas/`. Command files live in `src/commanders/`. The scaffold already includes `hello`, so you can run it directly:

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

To add a command, create a file named `xxx.cmd.ts`. See [Console app entry](/en/console/). Cron jobs: [Cron](/en/console/cron). Writing API descriptions to disk: [Generate OpenAPI](/en/openapi/).

How to register APIs and validate fields: [Web app entry](/en/web/) and [HTTP routes](/en/web/router). Side-by-side migrations from Express, Koa, NestJS, Fastify, Hono, and Egg: [Migration guide](/en/migrate/).
