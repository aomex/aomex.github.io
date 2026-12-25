---
outline: deep
---

# Markdown 文案

OpenAPI 里不少 **description** 字段会按 [CommonMark](https://spec.commonmark.org/) 渲染。Swagger UI、Redoc、Scalar 都会解析这些说明。aomex 不另外发明语法：你在字符串里写 Markdown，生成进契约后，由文档页展示。

适合写：接口背景、鉴权说明、分页约定、错误说明。`summary` 仍保持**一行短标题**——侧栏和列表主要看它。

整站说明写在 `docs.info.description`，分组说明写在 `docs.tags[].description`，单条接口写在方法级 `docs.description`。改完后重新生成，打开文档 UI 应能看到标题、列表被渲染出来。生成步骤见 [生成OpenAPI](/zh/openapi/)。生成时传入与线上同一份 `app`，不要再手写 `mount`。分组名字从哪来，见 [Tags 分组](/zh/openapi/tags)。最好已经能打开一套文档 UI，方便看渲染效果，选型见 [怎么选文档 UI](/zh/openapi/choose-ui)。

正文里如果出现 `` `Bearer <token>` `` 这种尖括号，在**文档站自己的 Markdown**里要包进反引号；写进 OpenAPI 的 description 字符串时，按普通文本写即可。

## 在 generateOpenapi 里写整站说明

整站说明放 `docs.info.description`。分组说明放 `docs.tags[].description`，名字要和路由上的 tag 一致。

新建或改你的生成脚本（也可以把同一份 `docs` 传给 Console 的 `openapi()`）：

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
面向内部服务的 HTTP API。

## 鉴权

除标注为公开的接口外，请带 \`Authorization: Bearer <token>\`。

## 约定

| 项 | 说明 |
| --- | --- |
| 分页 | \`page\` 从 **1** 起 |
| 时间 | ISO-8601，UTC |
`,
    },
    tags: [
      {
        name: 'User',
        description:
          '用户域。\n\n详见 [用户模型](https://wiki.example.com/user)。',
      },
    ],
  },
});
```

模板字符串里的换行会进契约。表格、标题、加粗、行内代码在 Redoc 里通常比 Swagger 更易读。链接用普通 Markdown 链接即可。

Console 落盘同样接收 `docs`，字段与这里一致，只是结果写成文件。见 [生成OpenAPI](/zh/openapi/) 的 Console 落盘一节。

生成后打开文档 UI：页面顶部应出现「鉴权」「约定」这些说明。只改了脚本、没有重新生成、文档 UI 又在读旧的 `openapi.json` 时，页面不会变。

## 在路由里写单条接口的长说明

单条接口的长说明写在方法级 `docs.description`。`summary` 给列表用的短句。Router 级可以写 `deprecated` 等，与方法级浅合并。

整个文件准备下线时，在 `new Router` 上标一次，该文件里的接口会在文档 UI 里显示删除线：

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
  docs: { summary: '旧版心跳（请改用 /v2/ping）' },
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

给用户详情写一段说明，并声明成功 / 失败出口：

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
    summary: '用户详情',
    description: `
按主键取用户。

- 存在 → **200** + 用户对象
- 不存在 → **404**（见全局错误格式）

\`\`\`
GET /users/42
\`\`\`
`,
  },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: '找到用户；body 为资料字段',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: '用户不存在' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

重新生成并刷新文档 UI，点开「用户详情」，应看到上面的列表和示例请求。`summary` 里塞换行时，侧栏标题会挤成一团。

## 给参数和响应写短说明

`response({ description })`、以及验证器上的 `.docs({ description })`，同样可以写短 Markdown。参数说明里少用复杂表格，侧栏空间有限。

```typescript
import { query } from '@aomex/web';
import { rule } from '@aomex/common';

query({
  page: rule.int().min(1).default(1).docs({
    description: '页码，从 **1** 起', // [!code highlight]
  }),
});
```

把这段挂到列表路由上，生成后在文档 UI 的参数栏应看到「从 **1** 起」。

## 写在哪里

| 场景 | 写哪里 |
| --- | --- |
| 侧栏标题 | `docs.summary`，不要塞换行 |
| 单条接口的操作说明、示例请求 | 方法级 `docs.description` |
| 全站约定 | `generateOpenapi` / `openapi()` 的 `docs.info.description` |
| 分组导读 | `docs.tags[].description` |
| 代码围栏 | 模板字符串里写 \`\`\`；若和外层 TypeScript 代码块打架，可改用缩进代码块 |

改完文案后，重新 `generateOpenapi` 或 `pnpm aomex openapi`，再刷新文档 UI。静态 `openapi.json` 模式必须重新落盘，页面才会更新。

预览 Markdown 效果时，打开 [Swagger UI](/zh/openapi/swagger-ui) · [Redoc UI](/zh/openapi/redoc-ui) · [Scalar UI](/zh/openapi/scalar-ui)。
