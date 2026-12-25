---
outline: deep
---

# Tags

OpenAPI uses **tags** to group APIs into sidebar groups on the docs page. The “User” and “Order” you see on the left of Swagger / Redoc / Scalar are tags. When aomex scans routes, it attaches tags to each API. If you omit them, the default is **the part of the route filename before the first dot**. `user.router.ts` becomes `user`; the sidebar is readable, but if that does not match the business name, still write tags explicitly.

After you write `tags: ['User']` on a group of user APIs and regenerate the contract, the docs UI shows this group on the left. Group copy, and hiding an internal route, are also on this page.

How to write routes: [Routes](/en/web/router). Generate steps: [Generate OpenAPI](/en/openapi/); which page to pick: [Choose a docs UI](/en/openapi/choose-ui). Generation must pass the same `app` as production (a `WebApp` instance); do not hand-write a second `mount`.

## Tag once on the Router

For APIs in the same file and the same business domain, write tags once on `new Router`. This `docs` is merged into every route in the file.

Open `src/routers/user.router.ts` (create it if missing):

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ // [!code focus:4]
  prefix: '/users',
  docs: { tags: ['User'] },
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
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

Confirm `src/web.ts` already `export const app`, and `mount` has `routers('./src/routers')`. Generate as in [Generate OpenAPI](/en/openapi/), or refresh after hanging a docs UI.

Both routes should land under the **User** group in the docs. If you omit tags and the filename is `user.router.ts`, the default tag is `user` (the generator drops from the first `.` onward). For a business-domain file, write the name you want on the sidebar.

After `pnpm start`, the APIs themselves do not depend on tags: opening [http://localhost:3000/users](http://localhost:3000/users) still returns `[]`. Tags only affect docs grouping.

## Override or append on one route

Method-level `docs` is a shallow merge with Router-level: later fields overwrite earlier ones. If you only change `summary`, Router `tags` stay. If the method also writes `tags`, that **replaces** the Router tags entirely; the two arrays are not concatenated.

A cross-domain API (both order and export) puts several names in one array:

```typescript
// src/routers/order.router.ts
import { Router } from '@aomex/web';

export const router = new Router({
  prefix: '/orders',
  docs: { tags: ['Order'] },
});

router.get('/export', {
  docs: { // [!code focus:4]
    tags: ['Order', 'Export'],
    summary: 'Export orders',
  },
  action: async (ctx) => {
    ctx.send('ok');
  },
});
```

After regenerate, `GET /orders/export` appears under both **Order** and **Export**. If the method writes `tags: ['Export']` and forgets `'Order'`, this API disappears from the Order group.

## Write copy on the tag itself

`tags: ['User']` on a route only contributes the **name**. To add an intro under the group on the docs page (Markdown is supported), declare a same-named item in `generateOpenapi` `docs.tags`. Console write-to-disk `openapi({ docs })` uses the same fields.

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: {
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
    tags: [ // [!code highlight]
      {
        name: 'User',
        description:
          'Users and profiles.\n\n- List pagination starts at **1**\n- Detail 404 means missing',
      },
      { name: 'Order', description: 'Place and fulfill orders' },
    ],
  },
});
```

After generate, names used on routes but not yet declared in `docs.tags` are filled into the document (`name` only, no description). To control group copy or order, list the common groups in `docs.tags` first. `name` must match the route string exactly; different casing becomes two groups.

Longer Markdown: [Markdown copy](/en/openapi/markdown).

How to confirm it worked: open the docs UI, click **User** on the left; the intro you wrote should appear under the title. If the intro is missing, first check that `name` matches the route tags, then confirm the docs UI is reading the newly generated contract.

## Routes that stay out of the docs

When a route should not enter the contract, set `docs: { showInOpenapi: false }`. For example the route that serves `/openapi.json` itself. Its tags do not appear in the used-tag list, so this route does not create an empty extra group.

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { // [!code focus:5]
    showInOpenapi: false,
    summary: 'OpenAPI spec (internal only)',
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

Even with `tags: ['Meta']`, this route does not appear in the contract, and it does not create a **Meta** group. After `pnpm start` you can still open [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json) and get JSON; it is just missing from the docs UI sidebar.

How to write long copy: [Markdown copy](/en/openapi/markdown). To see grouping in the browser, open [Swagger UI](/en/openapi/swagger-ui) · [Redoc UI](/en/openapi/redoc-ui) · [Scalar UI](/en/openapi/scalar-ui).
