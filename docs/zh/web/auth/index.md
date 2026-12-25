---
outline: deep
---

# 身份认证

先分清两件事：**这个人是谁**（认证），以及**能不能干这件事**（授权）。`@aomex/auth` 把多套策略收进同一个 Auth 实例：验不过身份一般是 **401**，身份有了但权限不够是 **403**。前端和监控都能据此判断「去登录」还是「换账号 / 升权限」。

给一组业务接口加上「必须先登录」，其中少数接口还要更高角色；登录接口本身不挂鉴权，登进去之后能在 ctx.auth 里读到身份。

## 安装

按实际策略装包；还没做登录可以先把这篇当路线图。

```bash
pnpm add @aomex/auth
# JWT 另装：pnpm add @aomex/auth-jwt-strategy
# Session 另需：pnpm add @aomex/cache（跨域再加 @aomex/cors @aomex/csrf）
```

| 策略包 | 典型场景 |
| --- | --- |
| [`@aomex/auth/bearer`](/zh/web/auth/auth-bearer-strategy) | 不透明 token，服务端存会话 |
| [`@aomex/auth/session`](/zh/web/auth/auth-session-strategy) | 浏览器 Cookie 登录态；配合 CORS + CSRF |
| [`@aomex/auth/api-key`](/zh/web/auth/auth-api-key-strategy) | 机器对机器、开放平台 |
| [`@aomex/auth-jwt-strategy`](/zh/web/auth/auth-jwt-strategy) | 自包含 JWT，少查库 |
| [`@aomex/oauth2-client`](/zh/web/auth/oauth2-client) | 第三方授权码登录；常见厂商用 [aomex-contrib](https://github.com/aomex/aomex-contrib) 预设（非 Auth 策略；回调后再签发上面几套） |

## 一组私有 API：Router 挂 authenticate

`Auth` 实例里注册各策略（Bearer / Session / API Key / JWT）；`authenticate(name)` 返回「先验身份」的中间件。一整组接口都要先登录时，挂到 `Router.mount`；验过以后 `ctx.auth[name]` 可读身份。

```typescript
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';
import { Router } from '@aomex/web';

const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false; // false → 401
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});

export const router = new Router({ // [!code focus:10]
  prefix: '/api',
  mount: [auth.authenticate('bearer')], // [!code highlight]
});

router.get('/profile', {
  action: async (ctx) => {
    ctx.send(ctx.auth.bearer.data);
  },
});

router.delete('/posts/:id', {
  mount: [auth.authorize('bearer', 10)],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

- `ctx.auth.bearer` 在挂上 `authenticate('bearer')` 且通过后才有意义；类型里会带上策略名对应的字段。
- `authorize('bearer', 10)` 里第二个参数的类型，来自你在策略里写的 `onAuthorize` 签名（数字、权限码等）。失败一般是 **403**——假定**已经**走过对应策略的认证；只挂 authorize、忘了先 authenticate，运行时不会像类型那样帮你兜底。

同一条路由要「先登录再卡权限」时，可以链式写：

```typescript
router.post('/admin/reboot', {
  mount: [auth.authenticate('bearer').authorize(99)], // [!code highlight]
  action: async (ctx) => {
    // …
  },
});
```

## 登录怎么签发

登录、刷新令牌时在业务代码里用 `auth.strategy(name)` 签发凭证（Bearer 随机串、JWT payload 等）。**登录路由不要挂 authenticate**，否则没 token 永远进不来。

```typescript
// 登录成功后签发（示例）
const token = auth.strategy('bearer').signature('sha256', user.id);
```

## 公开接口别硬挤进已鉴权 Router

| 位置 | 适合 |
| --- | --- |
| `Router.mount` | 整组私有 API |
| 单路由 `mount` | 个别公开 / 更严授权；和公开接口混在同一文件时 |
| `WebApp.mount` | 几乎整站私有；健康检查等要另开 Router |

公开接口别硬挤进已鉴权 Router：单独一个不带 authenticate 的 Router，比到处 skip 好维护。重复多的 `authorize(...)` 可抽成常量。

未登录 / token 无效用 **401**；已登录但角色不够再用 **403**，别混在同一语义里。生成 OpenAPI 时，给 `generateOpenapi` 传入与线上同一份 `app`，文档里的 security 才会对得上真实鉴权。多策略时 `authenticate('jwt')` 等名字要与 strategies 键名对齐。

挂了 `authenticate` 的路由，文档会自动声明 **401**（再挂 `authorize` 时补 **403**）：若外层已有 [formatError](/zh/web/errors)，错误形状跟全局信封对齐；没有则用标准状态文案。路由上若已手写同状态的 `response()`，不会被覆盖。

## 相关

- [Bearer 策略](/zh/web/auth/auth-bearer-strategy)
- [Session 策略](/zh/web/auth/auth-session-strategy)
- [API Key 策略](/zh/web/auth/auth-api-key-strategy)
- [JWT 策略](/zh/web/auth/auth-jwt-strategy)
- 第三方授权码登录：[OAuth2 客户端](/zh/web/auth/oauth2-client)
- 注册 / 找回密码等短信邮箱码：[一次性验证码挑战](/zh/web/security/otp-challenge)
- 协议很特殊时：[高级：自定义鉴权策略](/zh/advanced/auth-strategy)
