---
outline: deep
---

# 查询字符串

网址 `?` 后面的那一段，例如 `/users?page=1&keyword=ada` 里的 `page` 和 `keyword`，就是查询字符串。列表筛选、分页、排序，通常都放在这里。

在路由的 mount 里挂 `query()`，用 [验证器](/zh/validators/) 写清每个参数的类型和范围。通过之后，业务里直接用 `ctx.query`；不通过则自动返回 **422**，不会进入 action。

本页的 `query()` 是**查询字符串中间件**，不是 HTTP 动词。复杂条件要放进请求体、又要保持只读可重试时，用 [路由上的 `router.query`](/zh/web/router#http-方法)（HTTP QUERY）。服务还没起来时，先看 [Web 应用入口](/zh/web/) 和 [接口路由](/zh/web/router)。`query()` 从 `@aomex/web` 导入，`rule` 从 `@aomex/common` 导入，不必另装包。`min`、`default`、`optional` 的完整说明在 [验证器链式方法](/zh/validators/chain)。

## 给 /users 挂上分页

把下面整段贴进 `src/routers/user.router.ts`。没有这个文件就新建：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(5).max(50).default(10),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, size, keyword } = ctx.query;
    ctx.send({ page, size, keyword, items: [] });
  },
});
```

`page`、`size` 必须是整数；`page` 至少为 1。客户端不传时，分别落到 `1` 和 `10`。`keyword` 可以不传，不传时它是 `undefined`。挂了 query() 之后，action 里用 `ctx.query`，不要再用 `ctx.request.query` 当已经校验过的数据。

启动服务（脚手架用 `pnpm start`），然后：

```bash
curl 'http://localhost:3000/users?page=2&size=20&keyword=ada'
curl 'http://localhost:3000/users'
curl 'http://localhost:3000/users?page=0'
```

第一条应看到 `"page": 2`、`"size": 20`（数字，不是字符串）。第二条不带参数时，`page` 为 `1`、`size` 为 `10`。第三条 `page=0` 不满足 `min(1)`，HTTP 状态是 **422**，不会进入 action。

挂了 query() 后，`ctx.query` 只含你声明过的键。`default()` 之后，缺省参数在类型上是必有的数字或字符串。`optional()` 的字段类型带 `undefined`。没挂 query() 时，只有 `ctx.request.query` 这种较宽的类型，不要直接当可信输入。

::: warning
不要在 action 里手写 `Number(ctx.request.query.page)`。那样既没有 422，类型也不会收窄，OpenAPI 里也看不到这些参数。
:::

查询字符串几乎总是以文本形式进来。`rule.int()` 默认会把 `'2'` 收成数字 `2`。若你给 query 打开了 `strict()`，`'2'` 往往会校验失败。一般**不要**对查询字符串开 strict，见 [通用链式](/zh/validators/chain)。

## 多个列表共用一份分页规则

多个列表接口都要 `page` / `size` / `q` 时，把字段收到 `src/schemas/*.schema.ts`，路由里写 `query(listQuerySchema)`。改分页上限或默认值只动一处，OpenAPI 也会跟同一套描述走。schema 是什么，见 [schema](/zh/validators/schema)。

新建 `src/schemas/list-query.schema.ts`：

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  size: rule.int().max(100).default(20),
  q: rule.string().trim().optional(),
});
```

再在路由里引用：

```typescript
// src/routers/user.router.ts
import { query, Router } from '@aomex/web';
import { listQuerySchema } from '@/schemas/list-query.schema';

export const router = new Router();

router.get('/users', { // [!code focus:7]
  mount: [query(listQuerySchema)],
  action: async (ctx) => {
    const { page, size, q } = ctx.query;
    ctx.send({ page, size, q, items: [] });
  },
});
```

启动后：

```bash
curl 'http://localhost:3000/users?page=3&q=ada'
curl 'http://localhost:3000/users?page=0'
```

第一条应看到 `page` 为 `3`、`q` 为去掉首尾空格后的 `ada`。第二条 `page=0` 不满足 schema 里的 `min(1)`，应是 **422**。

排序字段只允许几个固定值时，用枚举，并给默认值：

```typescript
query({
  sort: rule.enum(['name', 'createdAt'] as const).default('createdAt'),
}),
```

访问 `/users?sort=email` 会 422；不传 `sort` 时，`ctx.query.sort` 是 `'createdAt'`。

若要在 OpenAPI 里给参数加说明，写在 rule 上：

```typescript
query({
  page: rule.int().min(1).default(1).docs({ description: '页码，从 1 起' }),
}),
```

## 和路径参数、请求体怎么分工

三种入参来源不要混用：**query** 做筛选和分页（适合只读的 GET），**params** 标识路径里的那一个资源，**body** 承载创建或更新时提交的内容。放错位置，缓存、日志和 OpenAPI 都会和真实含义对不上。

| 来源 | 典型用途 | 专页 |
| --- | --- | --- |
| query | 过滤、分页、排序 | 本页 |
| params | 路径里的资源 ID，如 `/users/:id` | [路径参数](/zh/web/params) |
| body | POST / PUT / PATCH 提交的 JSON 或表单 | [请求实体](/zh/web/body) |

很长的 JSON 过滤条件若硬塞进 query，网址会非常长，缓存也不好做。这类可以改成 POST + `body()`，但对外就不要再承诺「可以当 GET 缓存」。创建资源却用 query 传一大段 JSON，也不符合常见约定。

列表页的前端常常会多带一些跟踪参数。query 不要无故要求一堆必填项，否则对接方很容易收到 422。`default()` 会让类型上有默认值，但访问日志里的原始网址不一定带 `?page=1`。

校验失败时的提示语言，跟 [WebApp.language](/zh/web/#language) 走。若要把错误收成统一 JSON，见 [错误格式](/zh/web/errors)。路径里的 id 怎么校验，见 [路径参数](/zh/web/params)。
