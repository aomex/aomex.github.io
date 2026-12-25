---
outline: deep
---

# API Key 策略

**API Key** 是发给脚本、合作方或内部服务的一把「钥匙」：请求里带上这串密钥，服务端认出「这是哪个应用」，而不是「这是哪个终端用户」。它不是给浏览器里的人点登录用的。终端用户登录请用 [Bearer](/zh/web/auth/auth-bearer-strategy)、[JWT](/zh/web/auth/auth-jwt-strategy) 或 [Session](/zh/web/auth/auth-session-strategy)。选型对照见 [身份认证](/zh/web/auth/)。

和 Bearer 不同：默认从请求头 `x-api-key` 读取**裸密钥**，不要写成 `Authorization: Bearer <key>`。密钥泄露就等于这个应用的权限泄露，库存应存哈希，并支持轮换。自定义头的一般说明见 [MDN HTTP 头](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Headers)。

项目要已经能 `pnpm start`。从下面开始装包、写开放平台路由、挂鉴权，本机就能：给演示应用发一把 key → 带头访问 `/open/usage` 看到应用身份 → 不带头或 key 无效时看到 **401**。

## 装上主包

API Key 随 `@aomex/auth` 提供。在**项目根目录**执行：

```bash
pnpm add @aomex/auth
```

```typescript
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
```

## 把裸密钥换成应用身份

新建 `src/auth.ts`。`onLoaded` 必填：拿到裸 key 之后，由你查库（演示里用 Map）换成应用身份。找不到就返回 `false`，结果是 **401**。需要自定义 401 文案时，返回或抛出 `AuthError`。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';

type AppIdentity = { appId: number; name: string; scopes: string[] };

/** 演示用：原始 key → 应用。生产请存哈希再比对，不要明文长期躺在库里 */
export const apiKeys = new Map<string, AppIdentity>();

export const auth = new Auth({
  strategies: {
    apiKey: new AuthApiKeyStrategy({
      onLoaded: async (key) => { // [!code focus:6]
        const app = apiKeys.get(key);
        if (!app) {
          return false;
        }
        return app;
      },
    }),
  },
});
```

默认只认 `x-api-key`。头名大小写不敏感。若客户端误写成 `Authorization: Bearer ...`，这里读不到，会 401。

只做「有没有合法 key」时，不必写 `onAuthorize`。若还要按权限范围（scope）再卡一层，在策略上补 `onAuthorize`，写法与 Bearer 相同，见后文。

## 开放平台路由挂上认证

新建 `src/routers/open.router.ts`。把开放平台接口放在单独前缀 `/open` 下，并挂 `authenticate('apiKey')`。用户登录接口继续走另一套策略和另一个 Router，不要混在同一组里。

签发新客户端时，用策略上的 `signature('sha256', app.id)` 生成不透明 key，把原文只在创建时返回一次，同时写入你的存储。演示里先预置一把 key，方便你第一次 curl；真实后台应在「创建应用」接口里签发。

```typescript
// src/routers/open.router.ts
import { Router } from '@aomex/web';
import { apiKeys, auth } from '@/auth';

apiKeys.set('demo-open-key', {
  appId: 1,
  name: 'demo',
  scopes: ['read'],
});

export const router = new Router({ // [!code focus:13]
  prefix: '/open',
  mount: [auth.authenticate('apiKey')],
});

router.get('/usage', {
  action: async (ctx) => {
    ctx.send({
      appId: ctx.auth.apiKey.data.appId,
      name: ctx.auth.apiKey.data.name,
    });
  },
});
```

认证成功后，`ctx.auth.apiKey` 是 `{ key, data }`：`key` 是请求里的原文，`data` 是 `onLoaded` 的返回值。业务读应用信息用 `ctx.auth.apiKey.data`。

确认 `src/web.ts` 已挂 `routers('./src/routers')`。若同一项目还有用户 Bearer，`strategies` 里两个名字并存即可，挂载时各用各的 `authenticate('bearer')` / `authenticate('apiKey')`。

## 用 curl 带头访问

```bash
pnpm start
```

带上演示 key：

```bash
curl -s http://localhost:3000/open/usage \
  -H 'x-api-key: demo-open-key'
```

成功时类似：

```json
{ "appId": 1, "name": "demo" }
```

失败情况：

```bash
# 没带头 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage

# 错 key → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'x-api-key: wrong'

# 误用 Bearer 写法 → 401（API Key 策略不解析 Bearer）
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'Authorization: Bearer demo-open-key'
```

没挂 [错误格式](/zh/web/errors) 时，401 正文常常是 `Unauthorized`。若得到 404，先检查路由文件是否被扫到、前缀是否写成了 `/open`。

## 创建应用时签发一把新 key

管理端接口（它自己要用管理员登录态保护，这里只演示签发）：

```typescript
router.post('/open/clients', {
  action: async (ctx) => {
    const appId = 2;
    const rawKey = auth.strategy('apiKey').signature('sha256', appId); // [!code highlight]
    apiKeys.set(rawKey, { appId, name: 'partner', scopes: ['read'] });
    ctx.send({ appId, apiKey: rawKey });
  },
});
```

把返回的 `apiKey` 立刻交给合作方。之后列表接口不要再把原文读出来。生产存储请保存哈希，`onLoaded` 里对传入的 key 做同样哈希再查。

上面这条 POST 若直接贴进已鉴权的 `/open` Router，调用方也要带合法 `x-api-key`。真正给管理员用时，应另开 Router，挂用户侧的 `authenticate`。

## 从 query 或 Cookie 取 Key

默认只认头。旧客户端只能把 key 放在 URL 或 Cookie 时，再写 `keyLoaders`，从左到右尝试。支持 `header` / `query` / `cookie`。**不能从 body 读 Key**，避免密钥落进请求体日志。query 容易进访问日志和 Referer，生产能免则免。

```typescript
new AuthApiKeyStrategy({
  keyLoaders: [ // [!code focus:4]
    { type: 'header', key: 'x-api-key' },
    { type: 'query', key: 'api_key' },
  ],
  onLoaded: async (key) => {
    const app = apiKeys.get(key);
    return app ?? false;
  },
});
```

改完后可以用下面这条验证 query（仅调试）：

```bash
curl -s 'http://localhost:3000/open/usage?api_key=demo-open-key'
```

生成 OpenAPI 时，`in` / `name` 一般取自**第一个** `keyLoader`。所以生产请把 header 放在数组第一项。

## 按 scope 再卡一层

演示应用只有 `read`。给删除接口要求 `write` 时，把 `onAuthorize` 补进 `src/auth.ts` 里已有的 `apiKey` 策略（不要另起一个 `Auth`），并在路由上 `authorize`：

```typescript
new AuthApiKeyStrategy({
  onLoaded: async (key) => {
    const app = apiKeys.get(key);
    return app ?? false;
  },
  onAuthorize(requiredScope: string) { // [!code highlight]
    const identity = this.getIdentity();
    return identity.scopes.includes(requiredScope);
  },
});
```

```typescript
router.delete('/resources/:id', {
  mount: [auth.authenticate('apiKey').authorize('write')], // [!code highlight]
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

`demo-open-key` 没有 `write`，这条会 **403**。没写 `onAuthorize` 却挂了 `authorize`，也会 403。

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE \
  http://localhost:3000/open/resources/1 \
  -H 'x-api-key: demo-open-key'
```

## 按 Key 限流

全站按 IP 限流生产优先放在 Nginx。若要按「哪一把 API Key」分桶，用 [@aomex/rate-limit](/zh/web/security/rate-limit)，并且保证限流发生在认证**之后**，这样 `ctx.auth.apiKey` 才有值。也可以不依赖 `ctx.auth`，直接读头。

先安装：

```bash
pnpm add @aomex/rate-limit @aomex/cache
```

准备与其它插件共享的 `cache` 后，把限流挂在认证后面：

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { Router } from '@aomex/web';
import { cache } from '@/services/cache.service';
import { auth } from '@/auth';

export const router = new Router({
  prefix: '/open',
  mount: [ // [!code focus:10]
    auth.authenticate('apiKey'),
    rateLimit({
      store: cache,
      limit: 60,
      window: 60_000,
      id: (ctx) => {
        return ctx.auth.apiKey.key;
      },
    }),
  ],
});
```

超限会 **429**。`window` 是毫秒或 `'1 minute'` 这类时长。

密钥泄露即权限泄露：库存哈希、支持轮换，创建时只展示一次原文。API Key 不能替代 C 端用户登录。
