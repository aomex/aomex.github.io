---
outline: deep
---

# 身份认证

接口收到请求时，往往要先弄清两件事：**认证**是确认「这个请求是谁发的」，**授权**是确认「这个人能不能做这件事」。没登录或凭证无效时，一般回 **401**（去登录）；人已经认出来了，但角色或权限不够，一般回 **403**（换账号或找管理员）。

`@aomex/auth` 把几种常见取证方式收进同一个 `Auth` 实例。路由上挂 `authenticate`（验身份）和 `authorize`（卡权限），业务里用 `ctx.auth` 读已经认出来的身份。本页帮你按客户端类型选出该用哪一套；选定之后打开对应专页，从安装做到用 curl 或浏览器验通。项目还不能 `pnpm start` 时，先看 [快速安装](/zh/starting/installation)。路由怎么写、怎么挂到应用上，见 [接口路由](/zh/web/router)。

## 按客户端选一套策略

不同客户端「把凭证放在哪」不一样。先对号入座，再打开专页：

| 你的客户端长什么样 | 用哪套 | 凭证通常放哪 | 服务端要多做什么 |
| --- | --- | --- | --- |
| 手机 App、前后端分离 SPA、服务端自己发一串随机 token | [Bearer](/zh/web/auth/auth-bearer-strategy) | 请求头 `Authorization: Bearer <token>` | 服务端存 token → 用户，随时能作废 |
| 浏览器管理台、同站或可信前端，希望 Cookie 自动带上 | [Session](/zh/web/auth/auth-session-strategy) | HttpOnly Cookie 里的 `sessionId` | 用户数据在缓存里，退出就删 |
| 开放平台、合作方脚本、机器调机器 | [API Key](/zh/web/auth/auth-api-key-strategy) | 请求头 `x-api-key`（裸密钥） | 一把钥匙对应一个应用身份 |
| 希望网关或服务自己验签、少查库 | [JWT](/zh/web/auth/auth-jwt-strategy) | 同样常放 `Authorization: Bearer <jwt>` | 令牌自带声明，吊销要另做功课 |
| 用户点「用 Google / GitHub 登录」 | [OAuth2 客户端](/zh/web/auth/oauth2-client) | 跳到对方授权页，回调后再由你签发上面几套之一 | 本包**不是** Auth 策略 |

同一项目可以同时注册多套，例如用户接口走 Bearer、开放平台走 API Key。这时 `Auth` 里的策略名要和 `authenticate('bearer')` 对上，并且拆成不同的 Router 前缀，避免一组接口混用两种凭证。

第三方登录只负责从对方那里认出这个人。回调成功后，你仍然要自己签发 Bearer / JWT，或调用 Session 的 `login`。之后业务接口继续走 `authenticate`。注册、找回密码用的短信或邮箱验证码，不是登录策略本身，见 [一次性验证码挑战](/zh/web/security/otp-challenge)。

## 各策略对应的包

按你选中的策略，在**项目根目录**执行。专页里会再写一遍完整命令。

```bash
pnpm add @aomex/auth
# JWT 另装：
# pnpm add @aomex/auth-jwt-strategy
# Session 还要缓存（跨域 Cookie 再加 CORS / CSRF）：
# pnpm add @aomex/cache
# pnpm add @aomex/cors @aomex/csrf
# 第三方授权码登录：
# pnpm add @aomex/oauth2-client @aomex/cache
```

`@aomex/auth` 已经带上 Bearer、Session、API Key 三套，用子路径导入：`@aomex/auth/bearer`、`@aomex/auth/session`、`@aomex/auth/api-key`。JWT 是单独的包 `@aomex/auth-jwt-strategy`。

## 登记策略，再挂到路由上

`Auth` 是策略登记处：你把各策略放进 `strategies`，键名就是后面要用的名字。`authenticate('bearer')` 返回一个中间件——**mount 就是把中间件或路由挂到应用上**。验过身份后，`ctx.auth.bearer` 里才有数据。

登录接口本身不要挂 `authenticate`：这时用户还没有凭证，挂了会永远 401。登录成功后，在 action 里用 `auth.strategy('名字')` 取出策略实例，再签发 token、或调用 Session 的 `login`。

一整组接口都要先登录时，把 `authenticate` 挂在 Router 上：

```typescript
const router = new Router({
  prefix: '/api',
  mount: [auth.authenticate('bearer')],
});
```

某一条还要更高角色时，再挂 `authorize`。第二个参数的类型，来自你在该策略里写的 `onAuthorize`（数字、权限码都可以）。没写 `onAuthorize` 却挂了 `authorize`，会得到 **403**。

同一条路由要先登录再卡权限时，可以链式写，少挂一次中间件：

```typescript
router.post('/admin/reboot', {
  mount: [auth.authenticate('bearer').authorize(99)], // [!code highlight]
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

只挂 `authorize`、忘了先 `authenticate` 时，运行时不会像类型那样帮你兜底——身份还没写进 `ctx.auth`，权限检查会对不上。优先用上面的链式写法，或先 `authenticate` 再 `authorize`。

上面两段是挂载示意。完整可粘贴的登录、鉴权、curl 验证，在各专页里。

## 公开接口单独放

| 挂在哪 | 适合 |
| --- | --- |
| `Router.mount` | 这一组接口全部要登录 |
| 单条路由的 `mount` | 个别公开或更严的授权；和公开接口写在同一文件时 |
| `WebApp.mount` | 几乎整站都要登录；健康检查要另开不鉴权的 Router |

公开接口不要硬挤进已鉴权的 Router。单独一个不带 `authenticate` 的 Router，比到处 skip 好维护。重复出现的 `authorize(...)` 可以抽成常量。健康检查不想走鉴权时，也可以给中间件挂 `.skip`，见 [中间件](/zh/core/middleware)。

未登录用 **401**，已登录但权限不够用 **403**，不要混成同一种语义。生成 [OpenAPI](/zh/openapi/) 时，把与线上同一份 `WebApp` 传给 `generateOpenapi({ app })`，文档里的 security 才会对得上真实挂载。挂了 `authenticate` 的操作会自动带上 **401**；再挂 `authorize` 时补 **403**。若外层已有 [错误格式](/zh/web/errors)，错误形状跟全局信封对齐；没有则用标准状态文案。路由上若已经手写了同一状态的 `response()`，不会被覆盖。

协议很特殊、现成策略套不上时，再看 [自定义鉴权策略](/zh/advanced/auth-strategy)。Cookie 会话请直接用 Session，不要自己重写一套。
