---
outline: deep
---

# 自定义鉴权策略

[Bearer](/zh/web/auth/auth-bearer-strategy)、[API Key](/zh/web/auth/auth-api-key-strategy)、[JWT](/zh/web/auth/auth-jwt-strategy)、[Session](/zh/web/auth/auth-session-strategy) 已经覆盖常见取证方式：从 `Authorization` 头、Cookie、`x-api-key` 里拿出凭证。本页是给**第一次自己写策略**的人：网关已经帮你验过身份、只往请求里塞了一个自定义头；或设备证书、自研签名等，现成策略读不到。

你仍然希望走同一套约定：

- 路由上挂 `auth.authenticate` / `authorize`
- 没认出身份时 **401**，认出了但权限不够时 **403**
- 业务里用 `ctx.auth.策略名` 读身份
- 生成 OpenAPI 时能带上 security 和 401

Cookie 会话请直接用 [Session 策略](/zh/web/auth/auth-session-strategy)，不要在本页重写。若只是往 `ctx` 上挂一个 `user`、也不在乎 401 / OpenAPI，普通 [中间件](/zh/core/middleware) 也能跑，但未登录分支和文档要你自己写全。`authenticate` / `authorize` 的挂法见 [身份认证](/zh/web/auth/)。JWT 只是换了非对称密钥或要轮换旧密钥时，继续用 JWT 策略即可，不必自定义，见文末。

项目要已经能 `pnpm start`。从下面开始写策略、挂路由，本机就能：不带 `x-user-id` 访问得到 **401**；带上头但角色不够得到 **403**；头和角色都对时，`/admin/dashboard` 返回 JSON。

## 装上主包

自定义策略用的是主包里的 `Strategy` 和 `AuthError`，不用另装 JWT 包。在**项目根目录**执行：

```bash
pnpm add @aomex/auth
```

## 先定认出来之后的身份形状

先定成功取证后要塞进 `ctx.auth` 的数据。本页例子是网关把头 `x-user-id` 设成数字，你希望业务读到 `{ userId: number }`。

自定义策略里，`authenticate` **返回什么，`ctx.auth.策略名` 就是什么**。返回 `{ userId: 1 }` 时，业务写 `ctx.auth.gateway.userId`。这和 Bearer 的 `{ token, data }`、Session 的 `{ sessionId, data }` 不一样——那两套是现成策略自己包好的形状，你不用再包一层 `data`。

第二个类型参数是 `authorize` 会收到的额外参数列表。例如角色名写成 `[string]`，之后就可以 `.authorize('admin')`。

## 新建策略文件

新建 `src/auth/gateway.strategy.ts`。你要继承 `Strategy`，并实现两个方法：

- `authenticate(ctx)`：从当前请求取出凭证，换成身份。没有或无效时返回 `false`，或返回 / 抛出 `AuthError`。
- `authorize(identity, ...参数)`：第一个参数就是刚才 `authenticate` 成功时返回的那个身份，后面才是路由上 `authorize('admin')` 传入的值。

不要在这里抛普通 `Error` 来表示「没登录」：那会变成 **500**，客户端以为服务挂了。未登录用 `false` 或 `AuthError`。

```typescript
// src/auth/gateway.strategy.ts
import { Strategy, AuthError } from '@aomex/auth';
import type { WebContext } from '@aomex/web';

async function userHasRole(userId: number, role: string) {
  // 演示：用户 1 是 admin，其它人不是。生产请查库。
  return userId === 1 && role === 'admin';
}

export class GatewayStrategy extends Strategy<{ userId: number }, [string]> { // [!code focus:18]
  protected async authenticate(ctx: WebContext) {
    const header = ctx.request.headers['x-user-id'];
    const raw = Array.isArray(header) ? header[0] : header;
    if (!raw) {
      return false;
    }
    const userId = Number(raw);
    if (!Number.isFinite(userId) || userId <= 0) {
      return new AuthError('网关用户无效');
    }
    return { userId };
  }

  protected async authorize(identity: { userId: number }, role: string) {
    return userHasRole(identity.userId, role);
  }
}
```

返回值怎么对应到 HTTP：

| `authenticate` 返回 | 结果 |
| --- | --- |
| 身份对象 | 写入 `ctx.auth`，继续往后走 |
| `false` | 未登录 → **401** |
| `AuthError`（返回或抛出） | 带文案的认证失败 → **401** |

| `authorize` 返回 | 结果 |
| --- | --- |
| `true` | 放行 |
| `false` 或 `AuthError` | **403** |

现成策略的 `onAuthorize` 里可以用 `this.getIdentity()`。自定义策略请直接用 `authorize` 的第一个参数，不要假设基类上有 `getIdentity`。

`ctx.request.headers['x-user-id']` 用来读请求头。没有这个头时按未登录处理。本页假定前面的网关已经保证这个头不能被外网伪造；若 API 直接暴露在公网，任何人都能自己加这个头，不能当登录用。

## 交给 Auth，键名就是策略名

新建 `src/auth/index.ts`（若项目里已有 `src/auth.ts`，把 `gateway` 并进同一个 `strategies` 即可，并改下面路由的 import 路径）：

```typescript
// src/auth/index.ts
import { Auth } from '@aomex/auth';
import { GatewayStrategy } from './gateway.strategy';

export const auth = new Auth({
  strategies: {
    gateway: new GatewayStrategy(), // [!code highlight]
  },
});
```

键名 `gateway` 决定三件事，三处必须写成同一个词：

1. `auth.authenticate('gateway')`
2. `ctx.auth.gateway`
3. OpenAPI 里你稍后要挂上的方案（名字可以另取，但要和取证方式对得上）

## 挂到管理端路由上

新建 `src/routers/admin.router.ts`。`/admin/dashboard` 要求已识别用户且角色为 `admin`。健康检查之类公开接口不要放进这个 Router。

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/auth/index';

export const router = new Router({
  prefix: '/admin',
  mount: [auth.authenticate('gateway')],
});

router.get('/dashboard', { // [!code focus:6]
  mount: [auth.authenticate('gateway').authorize('admin')],
  action: async (ctx) => {
    const userId = ctx.auth.gateway.userId;
    ctx.send({ userId });
  },
});
```

Router 上已经挂了 `authenticate('gateway')`，单条路由再链式写一次是为了同时卡角色。也可以拆成先认证、再 `auth.authorize('gateway', 'admin')`。只挂 `authorize`、不先认证，运行时不会帮你兜底。

`ctx.auth.gateway.userId` 这时已经是 number。角色不够时框架直接 403，action 里不必再判一次 `admin`（更细的业务权限另说）。

确认 `src/web.ts` 已挂 `routers('./src/routers')`。

## 用 curl 看 401、403 和 200

```bash
pnpm start
```

三种结果各打一次：

```bash
# 1. 没有头 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard

# 2. 有头，但用户 2 不是 admin → 403
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 2'

# 3. 用户 1 且是 admin → 200
curl -s http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 1'
```

第 3 步成功时正文是 `{ "userId": 1 }`。把头写成 `abc` 或 `0` 会走 `AuthError`，**401**，正文类似 `网关用户无效`。没挂 [错误格式](/zh/web/errors) 时，普通 401 / 403 的正文常常是 `Unauthorized` / `Forbidden`。

若第 1 步得到的是 404，先检查路由文件是否被扫到、前缀是否写成了 `/admin`。

## 补上 OpenAPI 的 security

自写策略默认只会给挂了认证的操作加上 **401** 响应说明。若不声明 security scheme，Swagger 上的 Authorize 对不上你的自定义头，按 Bearer 生成的客户端会一直 401。

在 `src/auth/gateway.strategy.ts` 的 `GatewayStrategy` 类里覆盖 `openapi()`。先留下基类已经写好的 401 说明，再补 security。`import type { OpenApiInjector }` 加到文件顶部。字段以编辑器类型提示为准：

```typescript
protected override openapi(): OpenApiInjector {
  const base = super.openapi();
  return {
    ...base,
    onDocument(document) {
      document.components ||= {};
      document.components.securitySchemes ||= {};
      document.components.securitySchemes['gatewayUser'] ||= {
        type: 'apiKey',
        in: 'header',
        name: 'x-user-id',
      };
    },
    onMethod(methodItem, opts) {
      base.onMethod?.(methodItem, opts);
      methodItem.security ||= [];
      methodItem.security.push({ gatewayUser: [] });
    },
  };
}
```

按 [生成OpenAPI](/zh/openapi/) 重新生成后，打开该操作：应能看到 `gatewayUser`，以及 401（若路由还挂了 `authorize`，还会有 403）。

文档里写的头名必须和 `authenticate` 里读取的一致。一边读 `x-user-id`、一边在 security 里写成 `Authorization`，联调时会反复 401。

## 什么时候继续用现成策略

| 场景 | 做法 |
| --- | --- |
| 标准 Bearer / JWT / API Key / Session | 用现成策略 |
| 网关头、mTLS 摘下来的身份、自研签名 | 自定义 `Strategy`（本页） |
| 健康检查、静态页 | 另开不鉴权的 Router，或中间件 `.skip`，见 [中间件](/zh/core/middleware) |

## JWT 换密钥时仍用现成策略

自定义策略解决的是「凭证从哪来、长什么样」。JWT 换成 RS256、或更换密钥后仍要认一段旧票，继续配 [JWT 策略](/zh/web/auth/auth-jwt-strategy)，不必重写验签：

```typescript
import { readFileSync } from 'node:fs';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

new AuthJwtStrategy({ // [!code focus:9]
  publicKey: readFileSync('public.pem'),
  privateKey: readFileSync('private.pem'),
  verifyOptions: { algorithms: ['RS256'] },
  legacySecretOrPublicKey: [oldPublicKey],
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

签发时同样带上 `{ algorithm: 'RS256' }`。完整步骤（含 curl）见 JWT 专页。401 / 403 要收成 JSON 时，见 [错误格式](/zh/web/errors)。
