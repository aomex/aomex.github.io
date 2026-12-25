---
outline: deep
---

# Markdown copy

Many **description** fields in OpenAPI render as [CommonMark](https://spec.commonmark.org/). Swagger UI, Redoc, and Scalar all parse these notes. aomex does not invent another syntax: you write Markdown in a string; after generate it goes into the contract, and the docs page shows it.

Good for: API background, auth notes, pagination rules, error notes. Keep `summary` as a **one-line short title**—the sidebar and the list mainly show that.

Site-wide notes go in `docs.info.description`; group notes go in `docs.tags[].description`; a single API goes in method-level `docs.description`. After you change copy, regenerate; opening the docs UI should show headings and lists rendered. Generate steps: [Generate OpenAPI](/en/openapi/). Pass the same `app` as production when generating; do not hand-write `mount`. Where group names come from: [Tags](/en/openapi/tags). It helps to already have a docs UI open so you can see the render; which one to pick: [Choose a docs UI](/en/openapi/choose-ui).

If the body contains angle brackets such as `` `Bearer <token>` ``, wrap them in backticks in **this docs site’s own Markdown**. Inside an OpenAPI description string, write them as ordinary text.

## Write site-wide notes in generateOpenapi

Site-wide notes go in `docs.info.description`. Group notes go in `docs.tags[].description`; names must match the tags on routes.

Create or edit your generate script (you can also pass the same `docs` to Console `openapi()`):

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: {
    openapi: '3.2.1',
    info: { // [!code focus:18]
      title: 'My API',
      version: '1.0.0',
      description: `
HTTP API for internal services.

## Auth

Except for routes marked public, send \`Authorization: Bearer <token>\`.

## Conventions

| Item | Notes |
| --- | --- |
| Pagination | \`page\` starts at **1** |
| Time | ISO-8601, UTC |
`,
    },
    tags: [
      {
        name: 'User',
        description:
          'User domain.\n\nSee [user model](https://wiki.example.com/user).',
      },
    ],
  },
});
```

Newlines in the template string go into the contract. Tables, headings, bold, and inline code are usually easier to read in Redoc than in Swagger. Links are ordinary Markdown links.

Console write-to-disk also accepts `docs`; the fields match here, except the result is written to a file. See the Console write-to-disk section of [Generate OpenAPI](/en/openapi/).

After generate, open the docs UI: the top of the page should show those “Auth” and “Conventions” notes. If you only changed the script, did not regenerate, and the docs UI is still reading the old `openapi.json`, the page will not change.

## Write a long description on one route

The long description of one API goes in method-level `docs.description`. `summary` is the short line for the list. Router-level can set `deprecated` and so on; it shallow-merges with method-level.

When a whole file is going offline, mark it once on `new Router`; APIs in that file show strikethrough in the docs UI:

```typescript
// src/routers/legacy.router.ts
import { Router } from '@aomex/web';

export const router = new Router({
  prefix: '/legacy',
  docs: {
    tags: ['Legacy'],
    deprecated: true, // [!code highlight]
  },
});

router.get('/ping', {
  docs: { summary: 'Legacy heartbeat (use /v2/ping)' },
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

Write a description for user detail, and declare success / failure exits:

```typescript
// src/routers/user.router.ts
import { params, response, Router } from '@aomex/web';
import { rule } from '@aomex/common';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/:id', { // [!code focus:27]
  docs: {
    summary: 'User detail',
    description: `
Fetch a user by primary key.

- Found → **200** + user object
- Missing → **404** (see the global error format)

\`\`\`
GET /users/42
\`\`\`
`,
  },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: 'User found; body is the profile fields',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: 'User not found' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

Regenerate and refresh the docs UI, open “User detail”, and you should see the list and the sample request above. Newlines in `summary` squeeze the sidebar title into a blob.

## Write short notes on parameters and responses

`response({ description })`, and `.docs({ description })` on validators, can also take short Markdown. Avoid complex tables in parameter notes; sidebar space is limited.

```typescript
import { query } from '@aomex/web';
import { rule } from '@aomex/common';

query({
  page: rule.int().min(1).default(1).docs({
    description: 'Page number, starting at **1**', // [!code highlight]
  }),
});
```

Hang this on a list route; after generate, the docs UI parameter column should show “starting at **1**”.

## Where to write what

| Case | Where |
| --- | --- |
| sidebar title | `docs.summary`, no newlines |
| one API’s notes and sample request | method-level `docs.description` |
| site-wide conventions | `docs.info.description` on `generateOpenapi` / `openapi()` |
| group intro | `docs.tags[].description` |
| code fence | write \`\`\` in the template string; if it fights the outer TypeScript fence, use an indented code block |

After you change copy, run `generateOpenapi` or `pnpm aomex openapi` again, then refresh the docs UI. Static `openapi.json` mode must write the file again or the page will not update.

To preview Markdown, open [Swagger UI](/en/openapi/swagger-ui) · [Redoc UI](/en/openapi/redoc-ui) · [Scalar UI](/en/openapi/scalar-ui).
