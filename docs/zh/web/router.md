---
outline: deep
---

# 接口路由

在 `src/routers` 里按领域拆文件，文件名用 `*.router.ts`（目录扫描只认这个后缀），每个文件导出一个 Router，用 get / post 注册 action；在 WebApp 的 mount 里用 `routers('./src/routers')` 一次性挂上。

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

router.get('/users', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/count', {
  action: async (ctx) => {
    ctx.send({ count: users.length });
  },
});
```

挂到应用：

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger、language、proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

测试或特性开关时，可传具体实例，不必扫目录：

```typescript
import { router as userRouter } from '@/routers/user.router.js';
import { router as postRouter } from '@/routers/post.router.js';

mount: [routers([userRouter, postRouter])],
```

单条路由的 mount 里挂了 query() / body() / params() / response() 后，action 里的 ctx 会合并对应字段类型。**方法级** mount 只影响当前接口；**路由级** `Router({ mount: [...] })` 对该文件内所有方法生效。

```typescript
router.get('/users', {
  // [!code focus:11]
  mount: [
    middleware.web<{ tenant: string }>(async (ctx, next) => {
      // [!code highlight]
      ctx.tenant = ctx.request.headers['x-tenant'] as string;
      await next();
    }),
  ],
  action: (ctx) => {
    ctx.tenant;
  },
});

router.get('/users/:id', {
  action: (ctx) => {
    ctx.tenant; // 类型上不存在
  },
});
```

## prefix

`Router({ prefix })` 给本文件里**所有**注册路径加一段固定前缀，避免每条 `router.get` 都手写 `/users`。版本切换（`/v1` → `/v2`）或按域拆 URL 时只改构造参数一处即可。

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' }); // [!code highlight]

router.get('/', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

最终路径 = prefix + 注册时的 uri（多余斜杠会归一）。联调 404 时别只看 `router.get('/:id')`，要先拼上 prefix 全路径。

OpenAPI 按域分组、标废弃接口时，分别在 **Router 构造** 和 **单条路由** 上写 `docs`（路由级 tags / deprecated 会合并进每条 operation）：

```typescript
export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/legacy-list', {
  docs: { deprecated: true, summary: '请改用 /users' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

单路由的 `docs.summary` 会覆盖同组默认标题；详见 [Tags 分组](/zh/openapi/tags)。

## 路由级 mount

路由级 `Router({ mount: [...] })` 把中间件挂在整个文件的所有方法上：整组都要登录、记审计、或统一挂 query 默认值时用这个入口，比在每个 `router.get` 里重复 mount 省事。

整文件都要登录、审计，或统一挂上分页默认值时，在 `Router({ mount })` 里写一次即可：

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [
    // [!code focus:4]
    auth.authenticate('bearer'),
    query({
      page: rule.int().min(1).default(1),
      pageSize: rule.int().min(1).max(100).default(20),
    }),
  ],
});

router.get('/users', {
  action: async (ctx) => {
    const { page, pageSize } = ctx.query;
    ctx.send(await listUsers(page, pageSize));
  },
});
```

本文件里每条路由的 action 都会带上 `ctx.query.page` / `ctx.query.pageSize`（已是 number）；单条路由若要另一套分页，再在方法级 mount 里覆盖或叠挂。

路由级 mount 对该文件内**所有**方法生效；公开接口和要登录的接口别挤在同一 Router 里——公开页拆文件，或改方法级 mount / skip。

## 单条路由 mount、docs、disabled

**方法级 mount** 只作用于这一条路由：入参校验（query / body / params / response）、单接口鉴权等。和路由级 mount 叠在一起时，先走路由级，再进方法级。

**disabled** 让某条路由在运行时**不注册**（匹配不到、不会进 action）。常用环境变量或特性开关关掉半成品接口，比在生产里留 501 更安全。

**docs** 写这条路由在 OpenAPI 里的说明（如 `summary`）。`Router({ docs: { tags } })` 负责分组；单路由 docs 可覆盖标题和描述，生成文档时和 [response()](/zh/web/response) 一起被扫进契约。

```typescript
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

router.get('/users', {
  // [!code focus:11]
  disabled: process.env['FEATURE_USERS'] !== '1', // [!code highlight]
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({ statusCode: 200, content: rule.array({ id: rule.int() }) }),
  ],
  docs: { summary: '用户列表' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

OpenAPI 元数据详见 [生成OpenAPI](/zh/openapi/) · [Tags 分组](/zh/openapi/tags)。

单条路径参数：

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

路径参数不挂 params() 时，`ctx.request.params` 全是字符串，"1" 和 1 在业务里容易混。

## HTTP 方法

每个 `router.<method>(uri, { ... })` 绑定一种 HTTP 动词；登记顺序不影响匹配，静态段和字面量路径仍优先于 `:param`。

| 方法                                | 说明                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `get`                               | `GET`；**HEAD** 与同名 `GET` 共享匹配                                                                                     |
| `query`                             | HTTP **QUERY**（[RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)）：带请求体的安全、幂等查询；普通读继续用 `get` |
| `post` / `put` / `patch` / `delete` | 对应动词                                                                                                                  |
| `all`                               | 上述全部动词                                                                                                              |
| `customize`                         | 自选动词数组                                                                                                              |

复杂筛选、条件进 body 又仍要「只读、可重试」时，用 `router.query`，别硬塞进 GET 的 querystring，也别用 POST 冒充查询：

```typescript
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.query('/search', {
  // [!code focus:14]
  mount: [
    body({
      keyword: rule.string(),
      limit: rule.int().min(1).default(10),
    }),
  ],
  action: async (ctx) => {
    const { keyword, limit } = ctx.body;
    ctx.send({ items: await search(keyword, limit) });
  },
});
```

QUERY 请求**必须**带 `Content-Type`（RFC 要求），否则框架直接 **400**；挂 body() 时按 JSON / 表单正常解析。这和 URL 上的 [查询字符串](/zh/web/query)（`query()` 中间件）不是一回事。

`customize` 在同一路径上同时接受多种动词（GET 校验、POST 回执等），标准 `get` / `post` 各注册一遍会占两条路由、也不好维护。第三方 webhook、健康检查兼探测时常用它：

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` 接受框架支持的**全部**动词（含 `GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE`），同一路径一套 mount / action 时省得逐个注册：

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## 路径写法（rou3）

`router.get` / `post` / … 的 uri 按 **[rou3](https://www.npmjs.com/package/rou3)** 匹配（URLPattern 风格）。日常只要会：**静态段、`:name`、可选 `?`、多段 `+` / `*`、段内正则**。非法模板在**注册时**就抛 `rou3: …`，不会拖到第一个请求才爆。

命名参数的键就是 `ctx.request.params` / `params()` 里的字段名。挂 [params()](/zh/web/params) 做类型与范围校验；不挂时全是字符串。

### 静态段与命名参数

先写死路径，再在需要取值的段上加 `:name`。**字面量段优先于参数**，所以 `/users/count` 不会被 `/users/:id` 吃掉——别指望靠注册顺序救场。

```typescript
router.get('/users', {
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/:id', {
  // [!code focus:7]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

多段占位写在同一条路径里，键名和 `params({ ... })` 对齐：

```typescript
router.get('/users/:userId/posts/:postId', {
  // [!code focus:6]
  mount: [
    params({
      userId: rule.int().min(1),
      postId: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { userId, postId } = ctx.params;
    ctx.send({ userId, postId });
  },
});
```

请求路径末尾多一个 `/` 一般仍能匹配（`/users/2/posts/5678/` 与不带尾斜杠等价）。参数值会做 `decodeURIComponent`；解码失败则保留原串。静态段按 `URL.pathname` **字面**匹配：`/%61dmin` 对不上 `/admin`，`/a%2Fb` 也不会当成 `/a/b`。

### 可选段 `:name?`

资源详情和列表想共用一条 action、或「有 id 查一个、没有列全部」时，在参数后加 `?`：

```typescript
router.get('/users/:id?', {
  // [!code focus:8]
  mount: [params({ id: rule.int().min(1).optional() })],
  action: async (ctx) => {
    if (ctx.params.id == null) {
      ctx.send(await listUsers());
      return;
    }
    ctx.send(await findUser(ctx.params.id));
  },
});
```

`/users` → 没有 `id`；`/users/42` → `id: '42'`（校验后是 number）；`/users/42/extra` → **404**（可选只吃**这一段**，不会吞后面的路径）。

### 多段通配 `:name+` / `:name*`

要吃掉「后面一整截路径」（对象存储 key、嵌套文档路径）时用修饰符，**优先写命名形式**，这样能直接进 `params()`：

| 写法            | 匹配                               | `ctx.request.params`      |
| --------------- | ---------------------------------- | ------------------------- |
| `/files/:path+` | 至少一段：`/files/a/b`             | `{ path: 'a/b' }`         |
| `/files/:path*` | 零段或多段：`/files`、`/files/a/b` | `{}` 或 `{ path: 'a/b' }` |

```typescript
router.get('/files/:path+', {
  // [!code focus:6]
  mount: [params({ path: rule.string() })],
  action: async (ctx) => {
    ctx.send({ path: ctx.params.path });
  },
});
```

`/files` 对 `:path+` 是 **404**；要「目录本身也命中」用 `:path*`，并在 schema 里把字段标成 `optional()`。

匿名 `*` / `**` 也能匹配多段，但参数键是 `"0"` / `"_"`，和 `params({ path: … })` 对不上——业务路由优先 `:name+` / `:name*`。更全的语法见 [rou3 文档](https://www.npmjs.com/package/rou3)。

### 段内正则约束

只想让某一段满足数字、枚举扩展名等时，在括号里写约束。JavaScript 字符串里反斜杠要**写两遍**：

```typescript
router.get('/users/:id(\\d+)', {
  // [!code focus:5]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

`/users/12` 命中；`/users/ab` → **404**（根本进不了 action，也就谈不上 params 的 400）。正则只负责「能不能匹配路由」；业务范围（`min(1)`、UUID 形态）仍交给 `params()`。

同段里还可以拆多个命名参数，例如文件名与扩展名——**最后一个参数会吃掉剩余部分**（含中间的 `.`）：

```typescript
router.get('/:file.:ext', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send(ctx.request.params);
    // /foo.json.html → { file: 'foo', ext: 'json.html' }
  },
});
```

`/foo`、`/foo.` 匹配不到。OpenAPI 生成时会把 `:id`、`:path+`、`:id(\\d+)` 等归一成 `{id}` / `{path}` 这类 path 参数，详见 [生成 OpenAPI](/zh/openapi/)。

### 多路径共用一套 action

uri 可以是**字符串数组**：别名、新旧 URL 并存时，同一套 mount / action 挂多条路径。

```typescript
router.get(['/users', '/user'], {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

空数组 `[]` 不会注册任何路由；`disabled: true` 时整组都不挂。

### 注册期校验与排查

写成 `/:`、括号不在同一段闭合等非法模板，构造路由时就会抛错（信息以 `rou3:` 开头）。联调 404 时先拼上 `prefix` 看全路径，再确认是不是被更具体的静态段抢走、或通配写成了匿名 `*` 导致 `params()` 键对不上。

glob 扫目录时尽量只放 Router 导出，杂文件多了难排查「为什么没注册上」。

## 下一步

- [Web 应用入口](/zh/web/)：WebApp 与全站 mount
- [查询字符串](/zh/web/query)：GET 筛选与分页
- [路径参数](/zh/web/params)、[请求实体](/zh/web/body)
