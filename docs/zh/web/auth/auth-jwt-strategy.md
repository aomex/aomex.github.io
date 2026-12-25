---
outline: deep
---

# JWT 策略

**JWT**（JSON Web Token）是一串用点号分成三段的文本。中间那段是声明（payload），例如用户 id、角色；最后一段是签名。服务端用密钥验签后，就能相信这些声明没有被改过。规范见 [RFC 7519](https://datatracker.ietf.org/doc/html/rfc7519)；入门说明可以看 [jwt.io Introduction](https://jwt.io/introduction)。请求仍常放在 `Authorization: Bearer <token>` 里，头格式见 [MDN Authorization](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Headers/Authorization)。

和 [Bearer 策略](/zh/web/auth/auth-bearer-strategy) 不同：JWT **自包含**，服务端验签通过后不必每次都去 Redis 查会话。代价是：已经发出去的票，在过期前默认仍然有效。要立刻作废某张票，需要短过期时间、刷新令牌，或自己维护黑名单。payload 可以被任何人解开阅读，不要把密码写进去。若你更希望服务端随时删掉任意会话，用 Bearer + 存会话通常更省事。选型对照见 [身份认证](/zh/web/auth/)。

项目要已经能 `pnpm start`。从下面开始装包、写登录、挂鉴权，本机就能：登录拿到 JWT → 带上头访问 `/api/me` 看到身份 JSON → 没带头、签名不对或已过期时看到 **401**。

## 装上 JWT 包，并写好密钥

JWT 策略在独立包里，主包 `@aomex/auth` 也要有。在**项目根目录**执行：

```bash
pnpm add @aomex/auth @aomex/auth-jwt-strategy
```

对称密钥（同一串 `secret` 既签发又验签）适合单体服务。在项目根目录的 `.env` 里写一行足够长的随机串，例如：

```bash
JWT_SECRET=请换成至少32位的随机字符串
```

脚手架启动脚本会读 `.env`。不要把生产密钥提交进仓库。

## 验签之后，身份放进 ctx.auth.jwt

新建 `src/auth.ts`。`onVerified` 在验签成功之后调用：你可以在这里查库，确认用户还在、没被封禁；不通过就返回 `false`（**401**）。返回的对象会原样放进 `ctx.auth.jwt`——JWT **没有** `{ token, data }` 这一层，和 Bearer 不一样。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

export const auth = new Auth({
  strategies: {
    jwt: new AuthJwtStrategy({
      secret: process.env.JWT_SECRET ?? 'dev-only-change-me',
      onVerified: (payload: { sub: string; roles?: string[] }) => { // [!code focus:6]
        return {
          userId: String(payload.sub),
          roles: payload.roles ?? [],
        };
      },
      onAuthorize(level: number) {
        const identity = this.getIdentity();
        return identity.roles.includes('admin') || level <= 1;
      },
    }),
  },
});
```

`process.env.JWT_SECRET ?? 'dev-only-change-me'` 只方便你本地先跑通。上线必须换成真正的环境变量，否则任何人都能伪造令牌。

`onAuthorize` 的写法和 Bearer 相同：实例方法里用 `this.getIdentity()`，或写成「先收参数、再返回判断函数」。这里的约定是：`authorize('jwt', 1)` 表示普通登录用户即可；要管理员时传更大的 `level`，并且身份里要有 `admin` 角色。只做「验过 JWT 就放行」时，可以不写 `onAuthorize`。

请在 `onVerified` 的形参上写明 payload 类型（上面的 `{ sub: string; roles?: string[] }`）。这样签发和读取时，TypeScript 能对上。

## 登录签发，私有接口验票

新建 `src/routers/account.router.ts`。登录路由不要挂 `authenticate`。签发用 `auth.strategy('jwt').signature(payload, { expiresIn: '7d' })`：第二个参数是 jsonwebtoken 的签发选项，`expiresIn` 可以是秒数或 `'7d'`、`'2h'` 这种字符串。不写过期时间的票会一直有效，生产不要这么做。

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth } from '@/auth';

const demoUser = {
  id: '1',
  email: 'ada@example.com',
  password: 'secret',
  roles: ['user'],
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:27]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, '邮箱或密码不对');
    }

    const token = auth.strategy('jwt').signature(
      { sub: demoUser.id, roles: demoUser.roles },
      { expiresIn: '7d' },
    );
    ctx.send({ token });
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('jwt')],
});

privateRouter.get('/me', {
  mount: [auth.authorize('jwt', 1)],
  action: async (ctx) => {
    ctx.send({ userId: ctx.auth.jwt.userId, roles: ctx.auth.jwt.roles });
  },
});
```

确认 `src/web.ts` 已经 `routers('./src/routers')`。

成功后读身份用 `ctx.auth.jwt.userId`，不要写成 `ctx.auth.jwt.data.userId`。从 Bearer 迁过来时，最容易在这里取错路径。

| 策略 | `ctx.auth[名字]` 是什么 |
| --- | --- |
| Bearer | `{ token, data }`，用户在 `data` 里 |
| JWT | `onVerified` 的返回值本身 |

JWT 的 payload 只是 Base64，不是加密。浏览器或日志里都能解开。只放标识和角色，不要放密码、身份证号。

## 用 curl 看成功和 401

```bash
pnpm start
```

登录：

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

成功时返回 `{ "token": "三段式的 JWT" }`。把中间那段复制到 [jwt.io](https://jwt.io) 可以看见 `sub`、`roles`、`exp`，也能直观看到 payload 并没有加密。

带票访问：

```bash
curl -s http://localhost:3000/api/me \
  -H 'Authorization: Bearer <token>'
```

成功时类似 `{ "userId": "1", "roles": ["user"] }`。

再试失败情况：

```bash
# 没带头 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# 随便改 token 最后一个字符 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H 'Authorization: Bearer <token>x'
```

没挂 [错误格式](/zh/web/errors) 时，401 正文常常是 `Unauthorized`。若你在 `onVerified` 里返回了 `false`（例如用户已注销），同样是 401。登录接口邮箱或密码错时也是 401，正文类似 `邮箱或密码不对`。

## 把算法和 audience 写死

生产建议把算法写死，并按需要核对 `audience` / `issuer`，避免接受意外算法或发给别人的票。`verifyOptions` 必须和签发时一致：你在 `signature` 里写了 `audience: 'api'`，这里也要写同样的值，否则一律 401。

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' }, // [!code highlight]
  onVerified: (payload: { sub: string; jti?: string; roles?: string[] }) => {
    if (payload.jti && isRevoked(payload.jti)) {
      return false;
    }
    return {
      userId: String(payload.sub),
      roles: payload.roles ?? [],
    };
  },
});
```

对应的签发也要带上同样的 `audience`，需要黑名单时再给每张票一个 `jwtid`：

```typescript
auth.strategy('jwt').signature(
  { sub: demoUser.id, roles: demoUser.roles },
  { expiresIn: '7d', audience: 'api', jwtid: crypto.randomUUID() },
);
```

`isRevoked` 要你自己实现（内存 Set 或 Redis）。黑名单的键建议用 `jti`，退出或改密时把该 id 记下来，并设过期时间，免得集合无限涨。

验签突然全部 401 时，先看服务器时间是否严重漂移：过期判断依赖本机时钟。

## 从 Cookie 或 query 取票

默认仍从 `Authorization` Bearer 取。SPA 把 JWT 放进 Cookie、或调试时放 query，加上 `tokenLoaders`（从左到右尝试，命中即用）。规则与 Bearer 相同：header 必须是两段式；query 容易进日志。

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' },
  tokenLoaders: [ // [!code focus:4]
    { type: 'header', key: 'authorization' },
    { type: 'cookie', key: 'access_token' },
  ],
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

Cookie 方案的写操作仍要考虑 [CSRF](/zh/web/security/csrf)。浏览器登录态如果希望 Cookie 里只放不透明会话 id，用 [Session 策略](/zh/web/auth/auth-session-strategy)。

## 非对称密钥，以及轮换旧密钥

多服务验票、签发方单独保管私钥时，改用 `publicKey` + `privateKey`，不要再写 `secret`。签发和验签都要指定同一算法，例如 `RS256`。

```typescript
import { readFileSync } from 'node:fs';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

const jwt = new AuthJwtStrategy({ // [!code focus:8]
  publicKey: readFileSync('public.pem'),
  privateKey: readFileSync('private.pem'),
  verifyOptions: { algorithms: ['RS256'] },
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});

const token = jwt.signature(
  { sub: '1' },
  { expiresIn: '7d', algorithm: 'RS256' },
);
```

更换 `secret` 或公钥后，旧票默认全部 401。若要给尚未过期的旧票一段过渡期，把旧密钥放进 `legacySecretOrPublicKey`（数组，按顺序尝试）：

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  legacySecretOrPublicKey: [process.env.JWT_SECRET_OLD!], // [!code highlight]
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

过渡期结束后删掉旧密钥配置，旧票就会失效。算法和轮换优先在本页配完。取证方式很特殊、现成 JWT 策略套不上时，才去看 [自定义鉴权策略](/zh/advanced/auth-strategy)。

生成 OpenAPI 时传入同一份 `WebApp`，文档里会出现 JWT Bearer 方案。见 [生成OpenAPI](/zh/openapi/)。
