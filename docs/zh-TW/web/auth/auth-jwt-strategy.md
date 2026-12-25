---
outline: deep
---

# JWT 策略

**JWT**（JSON Web Token）是一串用點號分成三段的文本。中間那段是宣告（payload），例如使用者 id、角色；最後一段是簽名。服務端用金鑰驗籤後，就能相信這些宣告沒有被改過。規範見 [RFC 7519](https://datatracker.ietf.org/doc/html/rfc7519)；入門說明可以看 [jwt.io Introduction](https://jwt.io/introduction)。請求仍常放在 `Authorization: Bearer <token>` 裡，頭格式見 [MDN Authorization](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Headers/Authorization)。

和 [Bearer 策略](/zh-TW/web/auth/auth-bearer-strategy) 不同：JWT **自包含**，服務端驗籤通過後不必每次都去 Redis 查會話。代價是：已經發出去的票，在過期前預設仍然有效。要立刻作廢某張票，需要短過期時間、重新整理令牌，或自己維護黑名單。payload 可以被任何人解開閱讀，不要把密碼寫進去。若你更希望服務端隨時刪掉任意會話，用 Bearer + 存會話通常更省事。選型對照見 [身份認證](/zh-TW/web/auth/)。

專案要已經能 `pnpm start`。從下面開始裝包、寫登入、掛鑑權，本機就能：登入拿到 JWT → 帶上頭訪問 `/api/me` 看到身份 JSON → 沒帶頭、簽名不對或已過期時看到 **401**。

## 裝上 JWT 包，並寫好金鑰

JWT 策略在獨立包裡，主包 `@aomex/auth` 也要有。在**專案根目錄**執行：

```bash
pnpm add @aomex/auth @aomex/auth-jwt-strategy
```

對稱金鑰（同一串 `secret` 既簽發又驗籤）適合單體服務。在專案根目錄的 `.env` 裡寫一行足夠長的隨機串，例如：

```bash
JWT_SECRET=請換成至少32位的隨機字串
```

腳手架啟動指令碼會讀 `.env`。不要把生產金鑰提交進倉庫。

## 驗籤之後，身份放進 ctx.auth.jwt

新建 `src/auth.ts`。`onVerified` 在驗籤成功之後呼叫：你可以在這裡查庫，確認使用者還在、沒被封禁；不通過就返回 `false`（**401**）。返回的物件會原樣放進 `ctx.auth.jwt`——JWT **沒有** `{ token, data }` 這一層，和 Bearer 不一樣。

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

`process.env.JWT_SECRET ?? 'dev-only-change-me'` 只方便你本地先跑通。上線必須換成真正的環境變數，否則任何人都能偽造令牌。

`onAuthorize` 的寫法和 Bearer 相同：例項方法裡用 `this.getIdentity()`，或寫成「先收引數、再返回判斷函式」。這裡的約定是：`authorize('jwt', 1)` 表示普通登入使用者即可；要管理員時傳更大的 `level`，並且身份裡要有 `admin` 角色。只做「驗過 JWT 就放行」時，可以不寫 `onAuthorize`。

請在 `onVerified` 的形參上寫明 payload 型別（上面的 `{ sub: string; roles?: string[] }`）。這樣簽發和讀取時，TypeScript 能對上。

## 登入簽發，私有介面驗票

新建 `src/routers/account.router.ts`。登入路由不要掛 `authenticate`。簽發用 `auth.strategy('jwt').signature(payload, { expiresIn: '7d' })`：第二個引數是 jsonwebtoken 的簽發選項，`expiresIn` 可以是秒數或 `'7d'`、`'2h'` 這種字串。不寫過期時間的票會一直有效，生產不要這麼做。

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
      return ctx.throw(401, '郵箱或密碼不對');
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

確認 `src/web.ts` 已經 `routers('./src/routers')`。

成功後讀身份用 `ctx.auth.jwt.userId`，不要寫成 `ctx.auth.jwt.data.userId`。從 Bearer 遷過來時，最容易在這裡取錯路徑。

| 策略 | `ctx.auth[名字]` 是什麼 |
| --- | --- |
| Bearer | `{ token, data }`，使用者在 `data` 裡 |
| JWT | `onVerified` 的返回值本身 |

JWT 的 payload 只是 Base64，不是加密。瀏覽器或日誌裡都能解開。只放標識和角色，不要放密碼、身份證號。

## 用 curl 看成功和 401

```bash
pnpm start
```

登入：

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

成功時返回 `{ "token": "三段式的 JWT" }`。把中間那段複製到 [jwt.io](https://jwt.io) 可以看見 `sub`、`roles`、`exp`，也能直觀看到 payload 並沒有加密。

帶票訪問：

```bash
curl -s http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>"
```

成功時類似 `{ "userId": "1", "roles": ["user"] }`。

再試失敗情況：

```bash
# 沒帶頭 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# 隨便改 token 最後一個字元 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H "Authorization: Bearer <token>x"
```

沒掛 [錯誤格式](/zh-TW/web/errors) 時，401 正文常常是 `Unauthorized`。若你在 `onVerified` 裡返回了 `false`（例如使用者已登出），同樣是 401。登入介面郵箱或密碼錯時也是 401，正文類似 `郵箱或密碼不對`。

## 把演算法和 audience 寫死

生產建議把演算法寫死，並按需要核對 `audience` / `issuer`，避免接受意外演算法或發給別人的票。`verifyOptions` 必須和簽發時一致：你在 `signature` 裡寫了 `audience: 'api'`，這裡也要寫同樣的值，否則一律 401。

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

對應的簽發也要帶上同樣的 `audience`，需要黑名單時再給每張票一個 `jwtid`：

```typescript
auth.strategy('jwt').signature(
  { sub: demoUser.id, roles: demoUser.roles },
  { expiresIn: '7d', audience: 'api', jwtid: crypto.randomUUID() },
);
```

`isRevoked` 要你自己實現（記憶體 Set 或 Redis）。黑名單的鍵建議用 `jti`，退出或改密時把該 id 記下來，並設過期時間，免得集合無限漲。

驗籤突然全部 401 時，先看伺服器時間是否嚴重漂移：過期判斷依賴本機時鐘。

## 從 Cookie 或 query 取票

預設仍從 `Authorization` Bearer 取。SPA 把 JWT 放進 Cookie、或除錯時放 query，加上 `tokenLoaders`（從左到右嘗試，命中即用）。規則與 Bearer 相同：header 必須是兩段式；query 容易進日誌。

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

Cookie 方案的寫操作仍要考慮 [CSRF](/zh-TW/web/security/csrf)。瀏覽器登入態如果希望 Cookie 裡只放不透明會話 id，用 [Session 策略](/zh-TW/web/auth/auth-session-strategy)。

## 非對稱金鑰，以及輪換舊金鑰

多服務驗票、簽發方單獨保管私鑰時，改用 `publicKey` + `privateKey`，不要再寫 `secret`。簽發和驗籤都要指定同一演算法，例如 `RS256`。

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

更換 `secret` 或公鑰後，舊票預設全部 401。若要給尚未過期的舊票一段過渡期，把舊金鑰放進 `legacySecretOrPublicKey`（陣列，按順序嘗試）：

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  legacySecretOrPublicKey: [process.env.JWT_SECRET_OLD!], // [!code highlight]
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

過渡期結束後刪掉舊金鑰配置，舊票就會失效。演算法和輪換優先在本頁配完。取證方式很特殊、現成 JWT 策略套不上時，才去看 [自定義鑑權策略](/zh-TW/advanced/auth-strategy)。

生成 OpenAPI 時傳入同一份 `WebApp`，文件裡會出現 JWT Bearer 方案。見 [生成OpenAPI](/zh-TW/openapi/)。
