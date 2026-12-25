---
outline: deep
---

# Choose a docs UI

After the OpenAPI contract is generated, you still need a page for people to read. aomex ships three docs-page plugins; they read the **same** contract (on-disk `openapi.json` / YAML, or runtime `generateOpenapi`). They differ in reading experience, and whether you can try calls on the page.

The three are:

- [Swagger UI](https://swagger.io/tools/swagger-ui/): a long-standing console with Try it out. Setup: [Swagger UI](/en/openapi/swagger-ui).
- [Redoc](https://redocly.com/docs/redoc): a long-form reference; **cannot** try calls on the page. Setup: [Redoc UI](/en/openapi/redoc-ui).
- [Scalar](https://github.com/scalar/scalar): reading and trying calls on the same page. Setup: [Scalar UI](/en/openapi/scalar-ui).

How to generate the contract: [Generate OpenAPI](/en/openapi/). This page helps you pick one (or several at once). Install, change the prefix, and turn docs off in production on each UI page, step by step. If you have not generated a contract yet, do [Generate OpenAPI](/en/openapi/) first, or the docs page has nothing to read.

## How the three differ

| | [Swagger UI](/en/openapi/swagger-ui) | [Redoc UI](/en/openapi/redoc-ui) | [Scalar UI](/en/openapi/scalar-ui) |
| --- | --- | --- | --- |
| Default prefix | `/swagger` | `/redoc` | `/scalar` |
| Try calls on the page | yes (Try it out) | no | yes |
| Reading experience | console-like, dense fields | left nav, long-form friendly | modern layout, read and try both |
| Typical reader | developers, QA | product, integrators, handover docs | people who read and then hit an endpoint |
| Package | `@aomex/swagger-ui` | `@aomex/redoc-ui` | `@aomex/scalar-ui` |
| Official entry | [Swagger UI](https://swagger.io/tools/swagger-ui/) | [Redoc](https://redocly.com/docs/redoc) | [Scalar](https://github.com/scalar/scalar) |

All three are ordinary Web middleware: hang them and the page appears; they do not change `ctx` types on business routes. If the site has [response envelope](/en/web/envelope) on, docs pages skip the envelope.

## Pick by what you are doing now

| What you are doing now | Prefer | Why |
| --- | --- | --- |
| Open localhost / intranet and try APIs | Swagger or Scalar | the page can send real requests. If the team knows Try it out, Swagger; if you want a newer UI, Scalar |
| Give integrators a handbook URL | Redoc | long-form, collapsible fields. They cannot try calls on the page |
| External print or scroll-to-read API notes | Redoc | better reading experience |
| New people read first, then try | Scalar, or Redoc + Swagger together | read then try on one page; or split “read” and “try” into two links |
| Old project, colleagues only know Swagger | keep Swagger | no need to rebuild just to change skins |
| Product reads, engineers try | both, prefixes split | one contract feeds several UIs |

If you are unsure: hang **Scalar** or **Swagger** in development and you can work; add **Redoc** for external notes. You do not have to pick only one—there is only one contract. The scaffold mounts Scalar by default.

## Hang one and see it

After you pick, follow that page from install to opening the browser. Here Scalar is the shortest path, to confirm “hang it and it opens”.

From the project root:

```bash
pnpm add @aomex/scalar-ui
```

Confirm `openapi.json` is at the project root (if not, run `pnpm aomex openapi` first). Open `src/web.ts`:

```typescript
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

```bash
pnpm start
```

Open [http://localhost:3000/scalar](http://localhost:3000/scalar). If you see the API list, the UI has read the contract. Then go to [Scalar UI](/en/openapi/scalar-ui), change the prefix to a random string, and add `enable` for the environment.

For Swagger or Redoc, swap the package to `@aomex/swagger-ui` / `@aomex/redoc-ui` and open `/swagger` or `/redoc`. Full steps still live on those pages.

## Trying calls and reading are different jobs

**Try calls on the page** means: fill parameters in the browser, attach auth, and hit the real (or gateway) service. Swagger and Scalar have this; Redoc **does not**.

```typescript
mount: [
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718',
  }),
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  routers('./src/routers'),
],
```

::: warning
Do not let QA or integrators treat Redoc as a Swagger they can Try it out. If you send the wrong link, they can only read, not try, and may think the API is broken.
:::

A few other easy-to-misconfigure points:

- A docs UI is **not** an auth scheme. Exposing it on the public internet hands out the API map; a UI that can try calls also hands out a try-it entry.
- Default `/swagger`, `/redoc`, `/scalar` are easy to guess. Prefer a random string in `uriPrefix`, together with `enable`, intranet, or a gateway. Details are on each UI page.
- Dynamic `openapi: () => { return generateOpenapi(...) }` must pass the same `app` as production, or auth and envelope will be two different setups from the live app.

## Several on the same site

The three (or any two) can hang on the same `WebApp`. **Prefixes must differ**; they can share one contract file.

Install the packages you need, then change `src/web.ts` `mount`:

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { redocUI } from '@aomex/redoc-ui';
import { scalarUI } from '@aomex/scalar-ui';

mount: [ // [!code focus:13]
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718',
  }),
  scalarUI({
    openapi: './openapi.json',
    uriPrefix: '/scalar-9f8e7d6c5b4a3210',
  }),
  routers('./src/routers'),
],
```

After `pnpm start`, open each of the three prefixes. All three pages should list the same APIs. If two plugins share one `uriPrefix`, the later one steals the route.

If production is intranet-only, or gated by IP / token, the three `enable` checks can share the same predicate (copy or extract a function), so you do not forget to close one of them.

## Where the contract comes from

| Where the contract comes from | How the UI should read it |
| --- | --- |
| CI runs `pnpm aomex openapi` and writes a file | all three set `openapi: './openapi.json'` (or yaml). After route changes, write the file again |
| runtime `generateOpenapi` | `openapi: () => { return generateOpenapi({ routers, app, docs }); }`. No file, but must pass the same `app` |
| a static site for integrators only | often Redoc + the written file; keep try-it entries on the intranet |

Scanning every route each time a docs page opens costs CPU. External production pages usually use **write file + UI reads the file**; dynamic generate in development is more convenient. Full write-to-disk flow: [Generate OpenAPI](/en/openapi/).

## After you pick

| Question | Answer |
| --- | --- |
| one UI, must try calls | Scalar or Swagger |
| one UI, a readable handbook only | Redoc |
| product reads, engineers try | Redoc + (Swagger or Scalar) |
| team already has Swagger bookmarks or recordings | do not switch yet; add Redoc / Scalar |
| worried about public scans | random `uriPrefix` + `enable`, same for all three |

Config after install, production `enable`, and random-prefix examples:

- [Swagger UI](/en/openapi/swagger-ui)
- [Redoc UI](/en/openapi/redoc-ui)
- [Scalar UI](/en/openapi/scalar-ui)

Grouping and long copy: [Tags](/en/openapi/tags) · [Markdown copy](/en/openapi/markdown).
