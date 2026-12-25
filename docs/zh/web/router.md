---
outline: deep
---

# 接口路由

某个 URL、某种 HTTP 方法进来时，执行哪一段业务，由路由决定。你在 `src/routers` 里按领域拆文件，文件名用 `*.router.ts`，每个文件导出一个 `Router`，再用 `get` / `post` 登记接口。最后在 [Web 应用入口](/zh/web/) 的 `mount` 里写 `routers('./src/routers')`，框架会扫这个目录，把导出的 Router 挂上。

服务还没起来时，先按 [Web 应用入口](/zh/web/) 把 `src/web.ts` 跑通。入口的 `mount` 里要有 `routers('./src/routers')`，否则新建的路由文件不会被加载。`@aomex/web` 已包含 `Router` 和 `routers`，不必另装包。本页 demo 用内存数组，查库请放到 [服务层](/zh/core/service)。

## 写出 /users 并访问

打开 `src/web.ts`，确认 `mount` 里有这一行（没有就补上）：

```typescript
mount: [routers('./src/routers')],
```

新建 `src/routers/user.router.ts`。必须 `export const router`，扫目录时才会认出这是一份路由。

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

router.get('/users', { // [!code focus:5]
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

`action` 就是「这条接口做什么」。`ctx.send` 把 JSON 写回客户端，默认 HTTP **200**。

脚手架用 `pnpm start`；从零搭的项目可用 `node --import tsx/esm --watch src/web.ts`。然后：

```bash
curl http://localhost:3000/users
curl http://localhost:3000/users/count
```

应分别看到用户数组，以及 `{ "count": 2 }`。若是 404，先核对：文件名是否 `*.router.ts`、是否导出 `router`、入口是否 `routers('./src/routers')`、进程是否已重启。

测试或特性开关时，也可以不扫目录，直接把 Router 实例交给 `routers`：

```typescript
import { router as userRouter } from '@/routers/user.router.js';
import { router as postRouter } from '@/routers/post.router.js';

mount: [routers([userRouter, postRouter])],
```

目录里若有不想加载的文件，可以写成带 `ignore` 的对象：

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    ignore: ['**/*.test.ts'],
  }),
],
```

默认不会扫以 `.` 开头的文件。需要把这类文件也挂上时，把 `dot` 设为 `true`：

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    dot: true,
  }),
],
```

文件放在 `src/routers` 外面、或导出名字不是 `router` 实例，扫目录时会被跳过，访问就是 404。

## 只给这一条接口挂校验

**mount** 就是「进入 action 之前要先跑的中间件」。单条路由上的 mount 只影响这一条接口。例如先把路径里的 id 收成数字，再查用户。query / body / params / response 都挂在这里。挂上之后，action 里的 ctx 会多出对应字段。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/users/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

访问 `/users/1` 时，`ctx.params.id` 已经是 number。访问 `/users/ab` 会在校验阶段得到 **422**，不会进入 action。路径参数细节见 [路径参数](/zh/web/params)。

同一文件里另一条没挂这段 mount 的路由，看不到这次挂上的字段。

## 给整组路径加 prefix

`Router({ prefix })` 给本文件里**所有**路径加一段固定前缀，避免每条 `router.get` 都手写 `/users`。以后从 `/v1` 换成 `/v2`，只改构造参数这一处。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' }); // [!code highlight]

router.get('/', {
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

最终路径 = prefix + 登记时写的路径（多余斜杠会收成一段）。上面两条实际是 `/users` 和 `/users/:id`。联调 404 时，不要只看 `router.get('/:id')`，要先把 prefix 拼成完整路径再访问。

## 写给文档看的分组

OpenAPI 按领域分组、或把某条接口标成废弃时，分别在 **Router 构造** 和 **单条路由** 上写 `docs`。Router 上的 `tags` / `deprecated` 会合并进该文件里每条接口。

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

单条路由的 `docs.summary` 会覆盖同组默认标题。若某条接口不想出现在文档里，写 `docs: { showInOpenapi: false }`。分组细节见 [Tags 分组](/zh/openapi/tags)；怎么生成整份文档见 [生成OpenAPI](/zh/openapi/)。

## 整组接口共用登录和分页

`Router({ mount: [...] })` 把中间件挂在**这个文件的所有方法**上。整组都要登录、记审计、或统一挂分页默认值时用这个，不必在每个 `router.get` 里重复写。

请求会先走路由级 mount，再走单条路由上的 mount，最后才进 action。

```typescript
// src/routers/admin.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  prefix: '/admin',
  mount: [ // [!code focus:7]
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
    ctx.send({ page, pageSize, items: [] });
  },
});
```

上面的 `auth` 假定你已经按 [身份认证](/zh/web/auth/) 配好 Bearer。若还没做登录，先去掉 `auth.authenticate('bearer')` 这一行，只保留 `query(...)`，照样能验证分页：打开 `/admin/users?page=2`，响应里 `page` 为 `2`。

本文件里每条路由的 action 都会带上 `ctx.query.page` / `ctx.query.pageSize`（已是 number）。单条路由若要另一套分页，再在方法级 mount 里另挂一份 query。

::: warning
路由级 mount 对该文件内**所有**方法生效。公开接口和必须登录的接口不要挤在同一个 Router 里——公开接口拆到另一个文件，或改到方法级 mount。
:::

## 用环境变量关掉半成品接口

**disabled** 为 `true` 时，这条路由**不会被登记**（匹配不到，也不会进 action）。用环境变量关掉半成品接口，比在生产里留一个半截实现更稳妥。默认是 `false`。

**docs** 写这条路由在 OpenAPI 里的说明，例如 `summary`。

把下面整段贴进 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:11]
  disabled: process.env['FEATURE_USERS'] !== '1',
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({ statusCode: 200, content: rule.array({ id: rule.int() }) }),
  ],
  docs: { summary: '用户列表' },
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

把环境变量 `FEATURE_USERS` 设成 `1` 再启动，`/users` 才存在；不设或设成别的值，访问会 404。`response()` 的写法见 [约束响应](/zh/web/response)。

路径参数可以挂在同一条路由上：

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

不挂 params() 时，路径上的值是字符串，`"1"` 和 `1` 在业务判断里容易混。

## HTTP 方法

每个 `router.<方法>(路径, { ... })` 绑定一种 HTTP 动词。登记顺序不影响匹配；写死的路径（如 `/users/count`）仍然优先于 `/users/:id` 这种带参数的路径。

| 方法 | 说明 |
| --- | --- |
| `get` | `GET`。浏览器或客户端发 **HEAD** 时，走同一条 GET 路由 |
| `query` | HTTP **QUERY**（[RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)）：带请求体的安全、幂等查询。普通读取继续用 `get` |
| `post` / `put` / `patch` / `delete` | 对应 POST / PUT / PATCH / DELETE |
| `all` | 框架支持的全部动词 |
| `customize` | 自己列出要接受的动词 |

复杂筛选、条件放进请求体、又仍要「只读、可重试」时，用 `router.query`。不要把很长的条件硬塞进 GET 的查询字符串，也不要用 POST 冒充查询。这和 URL 上的 [查询字符串](/zh/web/query)（`query()` 中间件）不是一回事。

```typescript
// src/routers/search.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.query('/search', { // [!code focus:12]
  mount: [
    body({
      keyword: rule.string(),
      limit: rule.int().min(1).default(10),
    }),
  ],
  action: async (ctx) => {
    const { keyword, limit } = ctx.body;
    ctx.send({ keyword, limit, items: [] });
  },
});
```

QUERY 请求**必须**带 `Content-Type`，否则直接 **400**。自测：

```bash
curl -X QUERY http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"keyword":"ada"}'

curl -i -X QUERY http://localhost:3000/search \
  -d '{"keyword":"ada"}'
```

第一条应 200，JSON 里 `keyword` 为 `ada`、`limit` 为 `10`。第二条没带 `Content-Type`，应是 **400**。

`customize` 让同一路径同时接受多种动词（例如 GET 做校验、POST 收回执）。分别写一遍 `get` 和 `post` 会变成两条路由，不好维护。第三方 webhook、健康检查兼探测时常用它：

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` 接受框架支持的全部动词（`GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE`）。同一路径、同一套 mount / action 时，不必逐个登记：

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## 路径写法（rou3） {#路径写法rou3}

`router.get` / `post` 等的路径，按 **[rou3](https://www.npmjs.com/package/rou3)** 匹配。日常会用这些就够：写死的一段、`:name` 占位、可选的 `?`、吃掉多段的 `+` / `*`、以及某一段上的正则。路径写得不合法时，**登记路由的那一刻**就会报错（信息以 `rou3:` 开头），不会等到第一个请求才发现。

占位符的名字，就是后面 `ctx.request.params` 和 [params()](/zh/web/params) 里的字段名。挂 params() 做类型和范围校验；不挂时这些值都是字符串。

### 写死的路径与命名参数

先写死路径，再在需要取值的那一段加上 `:name`。**写死的一段优先于参数**，所以 `/users/count` 不会被 `/users/:id` 抢走。

```typescript
router.get('/users', {
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

一条路径里可以有多个占位，键名和 `params({ ... })` 对齐。把下面这条追加到路由文件（先补上 `params` 的 import）：

```typescript
router.get('/users/:userId/posts/:postId', {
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

```bash
curl http://localhost:3000/users/1/posts/9
curl -i http://localhost:3000/users/ab/posts/9
```

第一条两个字段都是数字。第二条 **422**。

路径末尾多一个 `/` 一般仍能匹配（`/users/2/posts/5678/` 与不带尾斜杠相同）。参数值会做 URL 解码；解码失败则保留原字符串。写死的那一段按网址里的路径**原样**匹配：把 `admin` 编码成 `/%61dmin` 对不上 `/admin`。

### 可选段 `:name?`

「有 id 查一个、没有就列出全部」时，在参数后加 `?`：

```typescript
router.get('/users/:id?', {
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

把 `listUsers` / `findUser` 换成你自己的查询函数。`/users` 没有 `id`；`/users/42` 有 id；`/users/42/extra` 是 **404**（可选只表示「这一段可以没有」，不会吞掉后面的路径）。schema 里对应字段要 `.optional()`，否则「没带这段」的合法请求会在校验时变成 422。

### 多段通配 `:name+` / `:name*`

要接住「后面一整截路径」（对象存储的 key、嵌套文档路径）时用这些写法，**优先写带名字的形式**，这样才能交给 params()：

| 写法 | 匹配 | 匹配到的参数 |
| --- | --- | --- |
| `/files/:path+` | 至少一段，如 `/files/a/b` | `{ path: 'a/b' }` |
| `/files/:path*` | 零段或多段，如 `/files`、`/files/a/b` | 没有该键，或 `{ path: 'a/b' }` |

```typescript
router.get('/files/:path+', {
  mount: [params({ path: rule.string() })],
  action: async (ctx) => {
    ctx.send({ path: ctx.params.path });
  },
});
```

```bash
curl http://localhost:3000/files/a/b
curl -i http://localhost:3000/files
```

第一条 `path` 为 `a/b`。`/files` 对 `:path+` 是 **404**。若「目录本身也要命中」，改用 `:path*`，并在 schema 里把字段标成 `optional()`。

只写 `*` / `**` 也能匹配多段，但参数名会对不上 `params({ path: ... })`。业务路由请用 `:name+` / `:name*`。更全的语法见 [rou3 文档](https://www.npmjs.com/package/rou3)。

### 给某一段加正则

只想让某一段是数字、或带某种扩展名时，在括号里写约束。JavaScript 字符串里反斜杠要写两遍：

```typescript
router.get('/users/:id(\\d+)', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

```bash
curl http://localhost:3000/users/12
curl -i http://localhost:3000/users/ab
```

`/users/12` 能进这条路由；`/users/ab` 是 **404**（根本匹配不上，谈不上 params 的 422）。正则只决定「能不能匹配这条路由」；`min(1)`、UUID 这类业务范围仍交给 params()。

同一段里还可以拆出多个名字，例如文件名和扩展名。**最后一个参数会吃掉剩下的部分**（包括中间的 `.`）：

```typescript
router.get('/:file.:ext', {
  action: async (ctx) => {
    ctx.send(ctx.request.params);
  },
});
```

访问 `/foo.json.html` 时，你会看到 `{ "file": "foo", "ext": "json.html" }`。`/foo`、`/foo.` 匹配不到。生成 OpenAPI 时，`:id`、`:path+`、`:id(\\d+)` 会收成 `{id}` / `{path}` 这种路径参数，见 [生成OpenAPI](/zh/openapi/)。

### 多条路径共用同一套处理

路径可以写成**字符串数组**：新旧 URL 同时存在、或别名并存时，同一套 mount / action 挂多条路径。

```typescript
router.get(['/users', '/user'], {
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

空数组 `[]` 不会登记任何路由。`disabled: true` 时这一组都不挂。

### 联调时怎么查 404

写成 `/:`、括号没有在同一段里闭合等非法模板，启动加载路由时就会抛错。访问 404 时按这个顺序查：

1. 是否拼上了 `prefix`，得到完整路径。
2. 是否被更具体的写死路径抢走。
3. 通配是否写成了不带名字的 `*`，导致 params() 的键对不上。
4. 文件是否被 `routers('./src/routers')` 扫到。

扫目录时尽量只放 Router 文件，目录里杂文件多了，更难判断「为什么没挂上」。

列表筛选和分页通常走网址 `?` 后面的参数，见 [查询字符串](/zh/web/query)。
