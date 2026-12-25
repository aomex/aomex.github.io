---
outline: deep
---

# Bearer 策略

**Bearer** 是一种常见的 HTTP 取证方式：客户端在请求头里写 `Authorization: Bearer <token>`，服务端拿出后面那串 token，再换成「这是哪个用户」。规范见 [RFC 6750](https://datatracker.ietf.org/doc/html/rfc6750)；请求头本身的说明见 [MDN Authorization](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Headers/Authorization)。

在 aomex 里，这串 token 是**不透明**的：它自己不携带用户资料，服务端必须拿它去缓存或数据库里查。查不到、没带头、格式不对，都算未登录，回 **401**。若你希望令牌自带声明、服务端少查库，看 [JWT 策略](/zh/web/auth/auth-jwt-strategy)；但 JWT 要随时作废某一张票，通常还要短过期时间或黑名单。怎么在几套策略里选型，见 [身份认证](/zh/web/auth/)。

项目要已经能 `pnpm start`。路由怎么写，见 [接口路由](/zh/web/router)。从下面开始装包、写登录、挂鉴权，本机就能：登录拿到 token → 带上头访问 `/api/me` 看到自己的身份 JSON → 不带头或 token 无效时看到 **401**。

## 装上主包

Bearer 随 `@aomex/auth` 提供。在**项目根目录**执行：

```bash
pnpm add @aomex/auth
```

导入时用子路径：

```typescript
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';
```

## 把 token 换成用户

新建 `src/auth.ts`。这里用内存 `Map` 模拟「token → 用户」，方便你本机立刻跑通。进程一重启 Map 就空了，上线请换成 Redis 或数据库，见 [缓存](/zh/core/cache)。

`onLoaded` 是必填回调：策略从请求里取出 token 之后，由你把它换成业务身份。找不到用户时返回 `false`，框架会回 **401**。想给客户端一句明确原因时，可以返回或抛出 `AuthError`（同样是 401，但带上你的文案）。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

type SessionUser = { userId: number; email: string; role: number };

/** 演示用：token → 用户。生产请换成 Redis / 数据库 */
export const sessions = new Map<string, SessionUser>();

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => { // [!code focus:7]
        const user = sessions.get(token);
        if (!user) {
          return false;
        }
        return user;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

`onAuthorize` 用来卡角色。这里约定：数字越大权限越高，`authorize('bearer', 10)` 表示至少要 10。只要求「登录了就能进」、不卡角色时，整段 `onAuthorize` 可以不写。写成实例方法时，用 `this.getIdentity()` 取出 `onLoaded` 返回的那个对象。

也可以写成「先收权限参数、再返回一个判断函数」——两种只选一种，类型会跟着你的写法走：

```typescript
onAuthorize: (minRole: number) => {
  return (identity) => {
    return identity.role >= minRole;
  };
},
```

默认只从 `Authorization` 头读取，并且必须是 `Bearer` 加空格再加 token 两段。少写了 `Bearer`、或中间多了空格，都会 401。

## 登录发出 token，私有接口再验

新建 `src/routers/account.router.ts`。登录路由不要挂 `authenticate`，否则还没 token 的人永远进不来。

`signature('sha256', user.id)` 生成一串随机 token。第二个参数可以放用户 id，用来做域隔离；它不是 JWT。签发之后必须把 token 存进你的 `sessions`（或 Redis），否则下一次 `onLoaded` 会查不到。

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth, sessions } from '@/auth';

/** 演示账号。生产请查库并校验密码哈希，不要把明文密码写进代码 */
const demoUser = {
  id: 1,
  email: 'ada@example.com',
  password: 'secret',
  role: 1,
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:35]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, '邮箱或密码不对');
    }

    const token = auth.strategy('bearer').signature('sha256', demoUser.id);
    sessions.set(token, {
      userId: demoUser.id,
      email: demoUser.email,
      role: demoUser.role,
    });
    ctx.send({ token });
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('bearer')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.bearer.data);
  },
});

privateRouter.delete('/posts/:id', {
  mount: [auth.authorize('bearer', 10)],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

确认 `src/web.ts` 里已经用 `routers('./src/routers')` 挂上了路由目录。脚手架会自动扫 `*.router.ts`，两个 Router 都会生效。

认证通过后，`ctx.auth.bearer` 的形状是 `{ token, data }`：`token` 是请求里那串原文，`data` 是 `onLoaded` 返回的对象。业务里读用户资料用 `ctx.auth.bearer.data`，不要把 `ctx.auth.bearer` 整段当成用户。

`/posts/:id` 要求 `role >= 10`。演示账号 `role` 是 1，所以这条会 **403**——这是故意的，用来让你看见「已登录但权限不够」。

`/posts/:id` 上单独挂了 `authorize`。它依赖前面 Router 已经跑过 `authenticate('bearer')`。只挂 `authorize`、不先认证，运行时不会帮你兜底。

## 用 curl 走通登录和失败

项目根目录启动：

```bash
pnpm start
```

终端里应能看到服务在听 `3000` 端口（若你改过 `PORT`，把下面的地址一起改掉）。

先登录，把返回的 token 记下来：

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

成功时你会看到类似：

```json
{ "token": "一长串十六进制字符" }
```

邮箱或密码错时是 **401**，正文类似 `邮箱或密码不对`。没挂 [错误格式](/zh/web/errors) 时，正文是纯文本；挂了则会变成你配置的 JSON。

再带上 token 访问自己的资料（把 `<token>` 换成上一步的值）：

```bash
curl -s http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>"
```

成功时类似：

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

下面几种失败请各试一次，方便以后对症：

```bash
# 没带头 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# 只写了 token、没写 Bearer → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H "Authorization: <token>"

# 已登录但 role 不够 → 403
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE http://localhost:3000/api/posts/1 \
  -H "Authorization: Bearer <token>"
```

没挂 `formatError` 时，401 的正文常常是 `Unauthorized`，403 常常是 `Forbidden`。若第 1 步得到 404，先检查路由文件是否被扫到、前缀是否写成了 `/api`。

## token 也可以从 query 或 Cookie 来

默认只认 `Authorization: Bearer <token>`，这是生产首选。嵌入页、文件下载、SSE 有时没法自定义这个头，再按数组顺序追加 query / cookie / body。策略会从左到右试，命中一个就停。

query 和 body 容易进访问日志、Referer 或代理记录，能免则免。cookie 方案要自己设 HttpOnly / Secure，并且写操作仍要考虑 [CSRF](/zh/web/security/csrf)。

在 `src/auth.ts` 里给策略加上 `tokenLoaders`：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [ // [!code focus:4]
    { type: 'header', key: 'authorization' },
    { type: 'query', key: 'access_token' },
  ],
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

无法带 `Authorization`、但浏览器能写 Cookie 时：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'cookie', key: 'access_token' }], // [!code highlight]
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

少数老客户端会把 token 放在 JSON 正文的某个字段里。应用默认会解析 JSON，所以 `type: 'body'` 能读到；字段名要和 `key` 一致：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'body', key: 'access_token' }],
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

`type: 'header'` 只认 `Bearer <token>` 两段式，不要把裸 token 配进 `authorization`。裸密钥请用 [API Key 策略](/zh/web/auth/auth-api-key-strategy)。

## 退出时删掉这张票

Bearer 的作废就是「服务端再也查不到这张 token」。演示里可以加一条退出路由：从 `ctx.auth.bearer.token` 取出当前 token，再从 Map（或 Redis）里删掉。之后同一张 token 再访问 `/me` 会 401。

```typescript
privateRouter.post('/logout', {
  action: async (ctx) => {
    sessions.delete(ctx.auth.bearer.token); // [!code highlight]
    ctx.send(204, null);
  },
});
```

`onLoaded` 返回 `false` 表示未登录。不要用普通业务异常代替，否则容易变成 500，客户端以为服务挂了。自包含 JWT 请走 [JWT 策略](/zh/web/auth/auth-jwt-strategy)，不要把 JWT 字符串当成不透明 Bearer 去 `Map` 里查。

生成 OpenAPI 时，把挂了 `auth.authenticate('bearer')` 的同一份 `WebApp` 传给 `generateOpenapi({ app })`，文档里才会出现 Bearer 安全方案。见 [生成OpenAPI](/zh/openapi/)。

浏览器管理台更常把会话放进 HttpOnly Cookie，见 [Session 策略](/zh/web/auth/auth-session-strategy)。
