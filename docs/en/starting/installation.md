---
outline: deep
---

# Quick install

Bootstrap a runnable aomex project: HTTP and Console CLI. The scaffold wires logger / language / shutdown and more—faster than empty setup. Requires **Node.js `>=26.13.0`**.

The create command picks your package manager; override with `--pm`.

```bash
pnpm create aomex
yarn create aomex
npm create aomex
```

Choose ORM, auth, middleware, etc.; then:

```bash
cd <project>
pnpm start   # or yarn start / npm start
```

Project root includes `AGENTS.md` → `aomex-skill.md` for AI-assisted conventions.

Hit health or home in the browser (see template `PORT`). Console (`package.json` `aomex` script → `@aomex/console/bin`, [Console entry](/en/console/)):

```bash
pnpm aomex -h
```

## Non-interactive flags

Skip prompts for CI—unset options still prompt.

| Flag | Meaning | Example |
| --- | --- | --- |
| `--project` | Directory name | `--project=my-api` |
| `--node` | Node version (interactive LTS if omitted, ≥26.13.0) | `--node=26.13.0` |
| `--pm` | Package manager (follows create command) | `--pm=pnpm` \| `yarn` \| `npm` |
| `--orm` | ORM | `--orm=prisma` \| `mongoose` \| `none` |
| `--db` | Prisma DB (only `--orm=prisma`) | `--db=mysql` \| `postgresql` \| … |
| `--auth` | Auth strategies, comma-separated; `none` | `--auth=bearer,jwt` \| `--auth=none` |
| `--web-plugins` | Optional Web middleware (`cors` / `etag` / `helmet` / `response-time` always on) | `--web-plugins=access-log,async-trace` |
| `--docs` | Doc UI | `--docs=swagger` \| `redoc` \| `scalar` \| `none` |
| `--logger` | Log sinks, comma-separated | `--logger=console,file` |
| `--console-middlewares` | Console plugins; `cron` always; add e.g. `openapi` | `--console-middlewares=openapi` |
| `--lang` | Default language (BCP 47) | `--lang=en-US` |
| `--docker` | Generate Docker production assets | `--docker=true` \| `false` |
| `--tz` / `--timezone` | Process timezone | `--tz=America/New_York` |
| `--cluster` | Cluster mode (one only) | `--cluster=none` \| `cluster-listen` \| `pm2` |

CI one-shot (all flags → no prompts):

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
  --lang=en-US \
  --docker=true \
  --tz=America/New_York \
  --cluster=none
```

## Layout

Rough scaffold layout (versions vary). Three lines: `src/web.ts` HTTP, `src/cli.ts` Console / Cron / OpenAPI disk, `src/routers/` and `src/commanders/` for routes and commands; shared middleware in `src/middleware/`, data access in `src/services/`.

| Path | Purpose |
| --- | --- |
| `src/web.ts` | HTTP server |
| `src/cli.ts` | Console / Cron / OpenAPI export |
| `src/routers/` | HTTP routes |
| `src/commanders/` | CLI commands |
| `src/middleware/` | Auth, formatError, access log, Swagger—mount from `web.ts` / routes |
| `src/services/` | DB, cache, mail—keep SQL out of route actions |
| `src/schemas/` | Reusable validation `xxx.schema.ts` (OpenAPI + CLI) |

Delete unused pieces (prisma, i18n…). CORS, auth, OpenAPI are separate packages—install when needed.

## Try one route

Scaffold includes `src/routers/`. New files use `*.router.ts` and `export const router = new Router()` so `routers('./src/routers')` picks them up. Validate before action:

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

After `pnpm start`, `/hello?name=ada` → `ctx.query.name` is `string`.

## Try one command

Console shares services / schemas with Web:

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

Cron and OpenAPI export via `src/cli.ts`—[Cron](/en/plugins/cron) · [Generate OpenAPI](/en/openapi/).

## Next steps

1. [Web app entry](/en/web/) — `WebApp` required fields, language, shutdown
2. [Route](/en/web/router) — mount, docs, disabled
3. [Validators](/en/validators/) — fields and narrowing
4. [Service layer](/en/core/service) — where DB/cache live
5. [Console entry](/en/console/) — commands and Cron

Coming from Express, Koa, NestJS, Fastify, Hono, Egg, and similar: [Migration guide](/en/migrate/). Framework version changes: [Releases](/en/starting/releases).
