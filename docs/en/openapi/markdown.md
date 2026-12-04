---
outline: deep
---

# Markdown copy

Many OpenAPI **description** fields render as **CommonMark** (Swagger UI / Redoc parse them). aomex does not invent syntax—you write Markdown in strings; the doc site renders after generation.

Use for: API background, auth notes, pagination rules, error code tables. Keep `summary` as a **one-line title**—sidebars and lists lean on it.

## In generateOpenapi

Site-wide copy in `docs.info.description`; group intros in `docs.tags[].description` (names must match route tags, see [Tags grouping](/en/openapi/tags)).

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: { // [!code focus:18]
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: `
HTTP API for internal services.

## Auth

Unless marked public, send \`Authorization: Bearer <token>\`.

## Conventions

| Item | Notes |
| --- | --- |
| Pagination | \`page\` starts at **1** |
| Time | ISO-8601, UTC |
`, // [!code highlight]
    },
    tags: [
      {
        name: 'User',
        description: 'User domain.\n\nSee [User model](https://wiki.example.com/user).',
      },
    ],
  },
});
```

Newlines in template strings land in the Document; tables, headings, bold, inline code often read better in Redoc than Swagger. Normal Markdown links work.

::: tip
Console disk export (`openapi()` / `pnpm aomex openapi`) accepts the same `docs` fields; output is a file instead of memory.
:::

## On routes

Long per-operation text in method-level `docs.description`; `summary` is the short list line. Router-level may set `deprecated`, etc.—shallow merge with method level. To deprecate a whole file, set once on `new Router` so all operations show strikethrough in UI:

```typescript
export const router = new Router({
  prefix: '/legacy',
  docs: {
    tags: ['Legacy'],
    deprecated: true,
  },
});

router.get('/ping', {
  docs: { summary: 'Legacy heartbeat (use /v2/ping)' },
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

```typescript
import { response, Router } from '@aomex/web';
import { rule } from '@aomex/common';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/:id', { // [!code focus:22]
  docs: {
    summary: 'User detail',
    description: `
Fetch user by primary key.

- Found → **200** + user object
- Not found → **404** (see global error format)

\`\`\`
GET /users/42
\`\`\`
`, // [!code highlight]
  },
  mount: [
    response({
      statusCode: 200,
      description: 'User found; body is profile fields',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: 'User not found' }),
  ],
  action: async (ctx) => {
    // …
  },
});
```

`response({ description })` and `rule.*.docs({ description })` may use short Markdown—avoid heavy tables in parameter sidebars.

```typescript
query({
  page: rule.int().min(1).default(1).docs({
    description: 'Page number, starts at **1**', // [!code highlight]
  }),
}),
```

## While writing

| Scenario | Suggestion |
| --- | --- |
| Sidebar title | `summary`, no newlines |
| Operation notes / sample request | `docs.description` |
| Site-wide rules | `generateOpenapi` → `docs.info.description` |
| Group intro | `docs.tags[].description` |
| Code fences | Use \`\`\` inside template strings; avoid fighting outer TS fences—indented blocks work |

After copy changes, rerun `generateOpenapi` or refresh dynamic Swagger / Redoc. Static `openapi.json` mode also needs [Generate OpenAPI](/en/openapi/).

## Next steps

- [Tags grouping](/en/openapi/tags): where names come from and overrides
- [Generate OpenAPI](/en/openapi/): scan routes and pass `app`
- [Swagger UI](/en/openapi/swagger-ui) · [Redoc UI](/en/openapi/redoc-ui): preview Markdown