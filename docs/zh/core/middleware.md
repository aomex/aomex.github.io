# 中间件

一次 HTTP 请求进来之后，往往不是立刻进你的业务函数。你可能想先记下 requestId、做跨域、打访问日志，等业务跑完再写耗时。这类「请求进来时做事、后面的逻辑跑完还能收尾」的一层函数，叫**中间件**。

在 aomex 里，中间件就是一个函数，参数是当前请求的 `ctx` 和 `next`。`next` 表示「交给后面的中间件和路由」。你必须调用它，请求才会继续往下走；调用前后都可以写自己的逻辑。后面的业务还能读到你挂在 `ctx` 上的字段，例如 `ctx.requestId`。

已经有能跑的 [Web 应用](/zh/web/)，入口在 `src/web.ts`，并且至少有一条路由，例如 [接口路由](/zh/web/router) 里的 `/users`。脚手架项目已经依赖 `@aomex/common`。若是空手搭的，在项目根目录执行：

```bash
pnpm add @aomex/common
```

Console 指令上的中间件写法相同，只是舞台换成 [Console 应用](/zh/console/)。本页用 Web 把步骤走通。

## 先写一个带 requestId 的中间件

在项目里新建 `src/middleware/request-id.md.ts`（脚手架把中间件放在 `src/middleware/`，文件名以 `.md.ts` 结尾）。`middleware.mixin` 表示「不绑死某一种应用」，Web 和 Console 都能挂。泛型里声明你要往 `ctx` 上加的字段：

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{ // [!code focus:6]
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

`crypto.randomUUID()` 是 Node 自带的，不用另装包。每次请求会得到一串新的 id。

后面的中间件和业务都靠 `await next()` 才会执行。鉴权失败、你想截断时可以不调用 `next`，但不要无意漏掉。一定要 **`await next()`**：不写 `await` 时，后面的异步错误容易变成没人接住的 Promise，请求表现会变得很难查。

只在运行时给 `ctx` 赋值、却不写 `middleware.mixin<{ ... }>` 的泛型时，程序可能仍能跑，但 TypeScript 会认为 `ctx.requestId` 不存在，编辑器也不补全。改字段名时更容易漏改。

## 挂到整个应用上

打开 `src/web.ts`。`mount` 就是按数组顺序挂中间件和路由。数组越靠前，越先接到请求；它在 `await next()` 前后都能包住后面的全部路由。CORS、全站 requestId、访问日志这类「每条请求都要」的事，放在 `WebApp` 的 `mount` 里。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

全局 `mount` 里用中间件往 `ctx` 挂了字段之后，按 [应用入口](/zh/web/) 的做法做一次类型推断，业务里才能稳定补全：

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

然后在路由 action 里读这个字段。打开你的 `src/routers` 里任意一条 GET，例如：

```typescript
// src/routers/user.router.ts（节选）
import { logger } from '@/services/logger.service';

router.get('/users', { // [!code focus:6]
  action: async (ctx) => {
    logger.info(`请求 ${ctx.requestId}`);
    ctx.send({ ok: true });
  },
});
```

启动应用，请求 `/users`。跑 `src/web.ts` 的终端里，应出现带一串 UUID 的日志。再请求一次，UUID 应换成新的。若 `ctx.requestId` 报类型错误，回头检查：中间件有没有挂进 `mount`、有没有写上面的 `declare module`。

多个中间件各自声明的字段，会合并到同一条 `ctx` 上。顺序仍然重要：后面的中间件才能读到前面挂上的字段。把 `withRequestId` 写在 `routers` **后面**时，路由执行时还没有这个字段。

`WebApp.mount` 里还可以挂现成能力，例如 [CORS](/zh/web/middleware/cors)、[访问日志](/zh/web/middleware/access-log)。它们也是中间件，只是不用你自己写函数。

## 一组 URL 共用：`Router.mount`

`/admin` 下面的接口都要先登录时，不必在每一条路由上重复挂鉴权，也不必让整个网站的公开接口都走登录。给这个 `Router` 设 `prefix` 和 `mount`，只影响**本文件**注册的路径。

下面假定你已经按 [身份认证](/zh/web/auth/) 建好了 `auth` 实例，并从 `@/middleware/auth.md` 导出（路径以你的项目为准）：

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({ // [!code focus:4]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ users: 0 });
  },
});
```

不带 token 请求 `GET /admin/stats`，应得到 401。带上合法 token 后应进入 action。同一项目里的公开接口放到**另一个**没有鉴权 `mount` 的 Router，不要在同一个 Router 里给鉴权链挂一排跳过。

`prefix` 会加在本文件每条路径前面，所以上面这条的完整路径是 `/admin/stats`。

## 只作用于一条路由

单条路由的 `mount` 只在这一条 action 之前执行。适合：只有这一条要校验 body / query、只有这一条要更严的权限、或和公开接口写在同一个 Router 里的例外。

日常校验优先用现成的 `query()` / `body()`，不必每处都手写中间件。`body()` 的完整说明见 [请求实体](/zh/web/body)。

```typescript
// src/routers/auth.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/login', { // [!code focus:11]
  mount: [
    body({
      email: rule.email(),
      password: rule.string(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ token: 'demo-token', email: ctx.body.email });
  },
});
```

用错误的 JSON 提交时，应得到 422，进不了 action。字段合法时，action 里的 `ctx.body.email` 已是字符串。漏写路由 `mount`、只在 action 里读 `ctx.body` 时，类型和运行时都对不上。

三层可以同时存在：先跑 `WebApp.mount`，再跑这个 Router 的 `mount`，再跑这一条路由的 `mount`，最后才是 `action`。任何一层忘了 `await next()`，后面的层都不会执行。

## 用 skip 绕过某类请求

健康检查不想走鉴权、测试环境想关掉访问日志时，不必复制一整份 `mount`。在**已经创建好的中间件**上链式调用 `.skip(...)`：条件为真时，这个中间件自己的逻辑不跑，请求直接交给后面。

可以传函数（每个请求现算），也可以直接传 `true` / `false`（启动时就能定死）。

```typescript
// src/web.ts（节选）
import { httpAccessLog } from '@aomex/access-log';
import { auth } from '@/middleware/auth.md';

const authMaybe = auth.authenticate('bearer').skip((ctx) => { // [!code focus:6]
  return ctx.request.pathname === '/health';
});

const accessLogMaybe = httpAccessLog().skip(process.env['NODE_ENV'] === 'test');

mount: [
  accessLogMaybe,
  authMaybe,
  routers('./src/routers'),
],
```

请求 `/health` 时，上面的 `authMaybe` 会跳过鉴权。`NODE_ENV` 为 `test` 时，访问日志整层不打。临时禁用某一层也可以写 `.skip(true)`，效果接近从 `mount` 里拿掉，但代码还留着，方便改回来。

`.skip()` **不会**改类型。跳过鉴权之后，`ctx.auth` 在类型上仍像「已经登录」；action 里要自己处理没登录的分支。公开接口很多时，拆一个不挂鉴权的 Router，比给鉴权链挂一排 `skip` 更不容易漏。

`skip` 的函数若忘了 `return`，条件永远是空，中间件会照常执行，健康检查仍可能 401。

## 假定上游已经挂过：`dependsOn`

有的中间件自己不负责登录，但函数里要读 `ctx.userId`，而 `userId` 是**另一个**中间件挂上的。你希望编辑器能补全这些字段，又不想在这个中间件里把上游再执行一遍。这时用 `middleware.dependsOn(上游)`。

`dependsOn` **只影响类型**。运行时**不会**调用你传进去的中间件。真正执行上游，仍然靠 `mount` 数组里把它排在前面。

先准备会写入 `userId` 的上游（示例用请求头模拟，真实项目请换成鉴权结果）：

```typescript
// src/middleware/with-user.md.ts
import { middleware } from '@aomex/common';

export const withUser = middleware.mixin<{ userId: number }>(async (ctx, next) => {
  ctx.userId = Number(ctx.request.headers['x-user-id']);
  await next();
});
```

再写依赖它的中间件：

```typescript
// src/middleware/load-profile.md.ts
import { middleware } from '@aomex/common';
import { withUser } from '@/middleware/with-user.md';

export const loadProfile = middleware // [!code focus:7]
  .dependsOn(withUser)
  .mixin(async (ctx, next) => {
    const userId = ctx.userId;
    ctx.send({ userId, name: 'Ada' });
    await next();
  });
```

在 `loadProfile` 的函数里，补全应能看到 `ctx.userId`。挂载时仍要把上游放在前面，否则运行时 `ctx.userId` 是空的，类型却以为有：

```typescript
router.get('/me', {
  mount: [withUser, loadProfile], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

请求时带上 `x-user-id: 1`。若 `loadProfile` 已经 `ctx.send`，后面的 action 可能不会按你想的再送一次；这个 demo 只为说明类型和顺序。实际业务里，中间件负责准备数据，action 负责最终响应，更清晰。

`dependsOn` 也可以传工厂函数，或返回 Promise 的工厂。工厂同样**不会**在运行时被调用来挂上游，只用来告诉 TypeScript「上游长什么样」。可以链式写多次，字段会叠在一起：

```typescript
middleware
  .dependsOn(() => {
    return withUser;
  })
  .dependsOn(async () => {
    return withRequestId;
  })
  .mixin(async (ctx, next) => {
    await next();
  });
```

`Middleware.Infer<typeof loadProfile>` **不会**带上 `dependsOn` 借来的字段。对外看，这个中间件仍像「自己没往 `ctx` 上加字段」。借来的类型只影响你写这个中间件的函数，以及紧跟着的那一次 `.skip((ctx) => { ... })` 里看到的 `ctx`。再链一次 `skip`，就不再带这些借来的字段。

漏挂上游、只写了 `dependsOn` 时，编译能过，运行时读字段却是 `undefined`。先核对 `mount` 顺序，再查类型。

日常优先用现成的 query、body、cors、各类 auth。运行时要做事、生成 OpenAPI 或 CLI 帮助时还要改契约，见 [自定义中间件](/zh/advanced/middleware)。校验失败时的 422 文案见 [请求实体](/zh/web/body)、[查询字符串](/zh/web/query)。
