---
outline: deep
---

# Tags 分组

OpenAPI 用 **tag** 把接口分到文档页侧栏的一组一组里。你在 Swagger / Redoc / Scalar 左侧看到的「User」「Order」，就是 tag。aomex 扫路由时会给每条接口挂上 tags。你没写时，默认用**路由文件名里第一个点之前的那段**。`user.router.ts` 会变成 `user`，侧栏能读，但和业务名对不上时仍建议显式写上。

给一组用户接口写上 `tags: ['User']` 之后，重新生成契约，文档 UI 左侧就会出现这个分组。分组说明、以及把某条内部路由藏起来，也在本页。

路由写法见 [接口路由](/zh/web/router)。生成步骤见 [生成OpenAPI](/zh/openapi/)；选哪套页面见 [怎么选文档 UI](/zh/openapi/choose-ui)。生成时要传入与线上同一份 `app`（`WebApp` 实例），不要再手写一份 `mount`。

## 在 Router 上统一打标签

同一文件、同一业务域的接口，在 `new Router` 上写一次即可。这份 `docs` 会合并进该文件里每条路由。

打开 `src/routers/user.router.ts`（没有就新建）：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ // [!code focus:4]
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: '用户列表' },
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  docs: { summary: '用户详情' },
  action: async (ctx) => {
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

确认 `src/web.ts` 已 `export const app`，并且 `mount` 里有 `routers('./src/routers')`。按 [生成OpenAPI](/zh/openapi/) 生成，或挂上文档 UI 后刷新。

两条路由在文档里都应落在 **User** 分组下。若不写 tags，文件名是 `user.router.ts` 时，默认 tag 是 `user`（生成器去掉文件名里第一个 `.` 及之后的部分）。业务域文件建议显式写上你想在侧栏看到的名字。

`pnpm start` 后，接口本身不依赖 tag：打开 [http://localhost:3000/users](http://localhost:3000/users) 仍返回 `[]`。tag 只影响文档分组。

## 单条路由覆盖或追加

方法级 `docs` 与 Router 级是浅合并：后写的字段覆盖先写的。只改 `summary` 时，Router 上的 `tags` 会保留。若方法上也写了 `tags`，则**整份替换** Router 的 tags，不会自动把两个数组拼在一起。

跨域接口（既算订单又算导出）把多个名字写进同一个数组：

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
    summary: '导出订单',
  },
  action: async (ctx) => {
    ctx.send('ok');
  },
});
```

重新生成后，`GET /orders/export` 会同时出现在 **Order** 和 **Export** 下。方法上写了 `tags: ['Export']` 却忘了带上 `'Order'` 时，这条接口会从 Order 分组里消失。

## 给 tag 本身写说明

路由上的 `tags: ['User']` 只贡献**名字**。要在文档顶部给分组加一段介绍（支持 Markdown），在 `generateOpenapi` 的 `docs.tags` 里声明同名项。Console 落盘的 `openapi({ docs })` 用同一套字段。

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
          '用户与资料。\n\n- 列表分页从 **1** 起\n- 详情 404 表示不存在',
      },
      { name: 'Order', description: '下单与履约' },
    ],
  },
});
```

生成结束后，路由里用到、但 `docs.tags` 尚未声明的名字会被补进文档（只有 `name`，没有 description）。想控制分组文案或排序，在 `docs.tags` 里先写全常用分组。`name` 必须和路由上的字符串完全一致，大小写不同会变成两个分组。

更长的 Markdown 写法见 [Markdown 文案](/zh/openapi/markdown)。

怎么确认成功：打开文档 UI，点左侧 **User**，标题下应出现你写的说明。说明没出现时，先核对 `name` 是否和路由 tags 一致，再确认文档 UI 读的是新生成的契约。

## 不进文档的路由

某条路由不进契约时，设 `docs: { showInOpenapi: false }`。例如自己提供 `/openapi.json` 的那条。它的 tags 不会出现在已使用列表里，也就不会因为这条路由多出一个空分组。

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { // [!code focus:5]
    showInOpenapi: false,
    summary: 'OpenAPI 规范（仅供内部）',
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

即便写了 `tags: ['Meta']`，这条路由也不会出现在契约里，更不会单独多出一个 **Meta** 分组。`pnpm start` 后仍可打开 [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json) 拿到 JSON；只是文档 UI 的侧栏里没有它。

长说明怎么写，见 [Markdown 文案](/zh/openapi/markdown)。在浏览器里看分组效果，打开 [Swagger UI](/zh/openapi/swagger-ui) · [Redoc UI](/zh/openapi/redoc-ui) · [Scalar UI](/zh/openapi/scalar-ui)。
