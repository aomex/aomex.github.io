---
outline: deep
---

# Tags grouping

OpenAPI uses **tags** to group operations in the sidebar (Swagger / Redoc left column). aomex assigns tags while scanning routes; if you omit them, the default is the **router file name** (extension stripped).

## Tag once on the Router

Interfaces in the same file and domain—set `docs` once on `new Router`; values shallow-merge into each route’s `docs`:

```typescript
import { Router } from '@aomex/web';

export const router = new Router({ // [!code focus:4]
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/', {
  docs: { summary: 'User list' },
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  docs: { summary: 'User detail' },
  action: async (ctx) => {
    ctx.send({ id: 1 });
  },
});
```

Both routes appear under **User**. If the file is `user.router.ts` and you skip tags, the default tag is `user.router`—explicit domain tags read better.

## Per-route override or extra domains

Method-level `docs` **shallow-merge** with Router-level (later wins). Changing only `summary` keeps Router `tags`; if the method also sets `tags`, it **replaces** Router tags entirely—no automatic array merge.

```typescript
export const router = new Router({
  prefix: '/orders',
  docs: { tags: ['Order'] },
});

router.get('/export', {
  docs: { // [!code focus:4]
    tags: ['Order', 'Export'], // [!code highlight]
    summary: 'Export orders',
  },
  action: async (ctx) => {
    ctx.send('ok');
  },
});
```

Cross-domain endpoints (order + export) list multiple names in one `tags` array.

## Descriptions for tag names

`tags: ['User']` on routes only contributes the **name**. For intro copy at the top of a group (Markdown supported), declare matching entries in `generateOpenapi` → `docs.tags`:

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: { // [!code focus:12]
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
    tags: [
      {
        name: 'User',
        description: 'Users and profiles.\n\n- List pagination starts at **1**\n- 404 on detail means not found', // [!code highlight]
      },
      { name: 'Order', description: 'Orders and fulfillment' },
    ],
  },
});
```

After generation, names used on routes but missing from `docs.tags` are **auto-appended** to `document.tags` (`name` only, no description). To control copy and order, predeclare common groups in `docs.tags`.

Longer Markdown (headings, lists, links): [Markdown copy](/en/openapi/markdown).

## showInOpenapi

Exclude a route from the contract with `docs: { showInOpenapi: false }` (e.g. your own `/openapi.json`). Its tags are not counted as used, so you will not get an empty group from it alone.

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: {
    showInOpenapi: false,
    summary: 'OpenAPI spec (internal)',
    tags: ['Meta'],
  },
  action: async (ctx) => {
    const document = await generateOpenapi({
      routers: './src/routers',
      app,
      docs: {
        openapi: '3.2.1',
        info: { title: 'My API', version: '1.0.0' },
      },
    });
    ctx.send(document);
  },
});
```

Even with `tags: ['Meta']` on the Router, this route does not appear in the contract and will not create a **Meta** group by itself.

## Next steps

- [Markdown copy](/en/openapi/markdown): long text for `info` / route `description`
- [Generate OpenAPI](/en/openapi/): `generateOpenapi` and `app`
- [Swagger UI](/en/openapi/swagger-ui) · [Redoc UI](/en/openapi/redoc-ui): see grouping in the browser