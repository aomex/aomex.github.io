---
outline: deep
---

# Session 策略

**Session**（會話）是瀏覽器登入的常見做法：登入成功後，伺服器發給瀏覽器一枚 Cookie；之後每次請求，瀏覽器自動帶上這枚 Cookie，伺服器據此認出你是誰。Cookie 是什麼、有哪些屬性，見 [MDN Set-Cookie](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Headers/Set-Cookie)。

在 aomex 裡，Cookie **只存一串不透明的 `sessionId`**。真正的使用者資料放在共享的 [`Caching`](/zh-TW/core/cache)（本地 memory，生產 Redis）裡。服務端刪掉快取，這枚會話立刻失效。這和把 JWT 整段塞進 Cookie 不是同一件事。

瀏覽器會自動帶 Cookie，所以跨站頁面也可能借用你的登入態去發寫請求，這叫 CSRF。SPA 若和 API 不同源，還要配 [CORS](/zh-TW/web/middleware/cors) 並允許帶憑證。少一塊，就會出現「登入成功但下一跳 401」，或寫介面被別人的頁面濫用。純手機 App、開放平臺更常見 [Bearer](/zh-TW/web/auth/auth-bearer-strategy) 或 [JWT](/zh-TW/web/auth/auth-jwt-strategy)。怎麼選見 [身份認證](/zh-TW/web/auth/)。

專案要已經能 `pnpm start`。從下面開始裝包、寫登入、掛鑑權，本機就能：用 curl 登入並儲存 Cookie → 再訪問 `/api/me` 看到身份 → 退出後再訪問得到 **401**。然後再按需加上跨域和 CSRF。

## 裝上策略和快取

Session 策略在 `@aomex/auth` 裡；存會話還要快取包。在**專案根目錄**執行：

```bash
pnpm add @aomex/auth @aomex/cache
```

跨域 Cookie 時再裝：

```bash
pnpm add @aomex/cors @aomex/csrf
```

多臺機器共享會話時再裝 Redis 介面卡，見 [快取](/zh-TW/core/cache)：

```bash
pnpm add @aomex/cache-redis-adapter
```

## 準備一份共享快取

若專案裡還沒有 `src/services/cache.service.ts`，新建它。本地用記憶體介面卡即可；程序重啟會話會丟，只適合本機試玩。

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

生產或多例項時，換成掛了 Redis 的同一份 `cache` 再傳給 Session，否則登入打到 A 機、下一跳打到 B 機，會像「剛登入就 401」。組合根只 `new` 一次，各外掛共享，不要每個策略各自建快取。

## 把 Cookie 裡的 sessionId 換成使用者

新建 `src/auth.ts`。`store` 必填，傳入上面那份 `cache`。`cookie.maxAge` 必填，單位是**秒**，同時也是快取裡這份會話的存活時間。下面寫 `7 * 24 * 3600`，就是 7 天。

`onLoaded` 把「你登入時存進去的資料」收成業務身份。請在形參上標註儲存型別。使用者已登出時返回 `false`，結果是 **401**。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthSessionStrategy } from '@aomex/auth/session';
import { cache } from '@/services/cache.service';

type Stored = { userId: number };
type Loaded = { userId: number; email: string; role: number };

const demoUsers = new Map<number, Loaded>([
  [1, { userId: 1, email: 'ada@example.com', role: 1 }],
]);

export const auth = new Auth({
  strategies: {
    session: new AuthSessionStrategy({ // [!code focus:13]
      store: cache,
      cookie: {
        maxAge: 7 * 24 * 3600,
      },
      onLoaded: async (data: Stored) => {
        const user = demoUsers.get(data.userId);
        return user ?? false;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

Cookie 預設名是 **`sessionId`**。`setCookie` 預設帶 `httpOnly: true`（前端 JS 讀不到，降低 XSS 偷會話的風險）、`sameSite` 為 Strict。只要求登入、不卡角色時，可以不寫 `onAuthorize`。

## 登入、看自己、退出

新建 `src/routers/account.router.ts`。登入、退出都不要掛 `authenticate`：登入時還沒有會話；退出時即使會話已經壞了，也應該能把 Cookie 清掉。

登入成功後呼叫 `auth.strategy('session').login(ctx, stored)`：它會寫入快取並 `Set-Cookie`。你存進去的形狀必須和 `onLoaded` 的形參一致，這裡是 `{ userId }`。

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth } from '@/auth';

const demoUser = {
  id: 1,
  email: 'ada@example.com',
  password: 'secret',
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:30]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, '郵箱或密碼不對');
    }

    await auth.strategy('session').login(ctx, { userId: demoUser.id });
    ctx.send({ ok: true });
  },
});

publicRouter.post('/logout', {
  action: async (ctx) => {
    await auth.strategy('session').logout(ctx);
    ctx.send(204, null);
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('session')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.session.data);
  },
});
```

認證成功後，`ctx.auth.session` 是 `{ sessionId, data }`。`data` 是 `onLoaded` 的返回值，所以上面 `/me` 會把郵箱和角色一併送出。不要把 `sessionId` 返回給前端當令牌用。

若請求在登入時已經帶著舊 Cookie，新會話寫成功後會刪掉舊會話，避免舊 id 繼續可用。

## 用 curl 儲存 Cookie 再訪問

先確認應用**還沒有**全域性掛 `csrf()`。若腳手架已經掛了，POST 登入會 403，先看下一節「瀏覽器跨域」把 CSRF 頭帶上，或暫時從 `src/web.ts` 的 mount 裡拿掉 csrf 再試 curl。

```bash
pnpm start
```

用 Cookie 罐登入（`-c` 把伺服器發的 Cookie 存進檔案）：

```bash
curl -s -c /tmp/aomex-session.txt -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

成功時正文是 `{ "ok": true }`。開啟 `/tmp/aomex-session.txt`，應能看到名為 `sessionId` 的 Cookie。再用 `-b` 帶上它訪問：

```bash
curl -s -b /tmp/aomex-session.txt http://localhost:3000/api/me
```

成功時類似：

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

不帶 Cookie 訪問 `/me` 會 **401**：

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me
```

退出後再訪問，也應是 401：

```bash
curl -s -b /tmp/aomex-session.txt -c /tmp/aomex-session.txt \
  -X POST http://localhost:3000/api/logout
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/aomex-session.txt \
  http://localhost:3000/api/me
```

沒掛 [錯誤格式](/zh-TW/web/errors) 時，401 正文常常是 `Unauthorized`。郵箱或密碼錯時，登入介面也是 401，正文類似 `郵箱或密碼不對`。

## 瀏覽器跨域時掛上 CORS 和 CSRF

前端頁面和 API 不在同一個 origin（例如頁面 `http://localhost:5173`，API `http://localhost:3000`）時，要同時滿足：

1. 前端請求寫 `credentials: 'include'`（或 XHR 的 `withCredentials`）
2. 服務端 CORS 開啟 `credentials: true`，並且 `origin` 寫成**具體前端地址**，不能是 `*`
3. 寫操作帶上 CSRF 頭，否則別人的網站也能借用你的 Cookie 發 POST

`credentials: true` 時必須顯式配 `origin`（本機也可 `allowLocalhost: true`），不能再靠無參 `cors()` 的預設反射，否則啟動或請求階段會拋錯。CSRF 用雙提交：瀏覽器能讀的 Cookie `csrfToken` 必須和請求頭 `x-csrf-token` 一致。細則見 [CSRF](/zh-TW/web/security/csrf)。

開啟 `src/web.ts`，把 CORS、CSRF 掛在 `routers` **之前**：

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors({
      origin: 'http://localhost:5173',
      credentials: true,
      allowHeaders: ['Content-Type', 'x-csrf-token'],
    }),
    csrf(),
    routers('./src/routers'),
  ],
});
```

本地分埠時，把 `origin` 換成你的前端地址。前後端已經同站（同一個 origin）可以不掛 CORS，但 CSRF 仍建議掛著。掛反了（csrf 在 routers 後面）時，錯誤響應可能帶不上剛簽發的 Cookie，前端會一直缺 token。

前端先發一次 GET，讀出 `csrfToken`，再在寫請求裡帶上：

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  return row?.slice('csrfToken='.length);
}

await fetch('http://localhost:3000/api/login', {
  method: 'POST',
  credentials: 'include', // [!code highlight]
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ email: 'ada@example.com', password: 'secret' }),
});
```

GET 等安全方法預設不校驗 CSRF。掛上 `csrf()` 之後，再用 curl 做 POST，也要先 GET 拿到 Cookie，並把同一值放進 `x-csrf-token`，否則會 **403**。

跨域時前端必須 `credentials: 'include'`，否則瀏覽器不會帶上 `sessionId`，看起來像「登入介面 200，緊接著 `/me` 卻 401」。

## Cookie 名、域和 SameSite

跨站前端（頁面和 API 的站點不同）要把 `sameSite` 設為 `'none'`，並且開啟 `secure: true`（只走 HTTPS）。同時把 `name` / `path` / `domain` 和前端能帶上 Cookie 的域對齊。本地 `http://localhost` 不要開 `none` + `secure`，否則瀏覽器可能直接丟掉 Cookie。

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { // [!code focus:8]
    maxAge: 7 * 24 * 3600,
    name: 'sid',
    path: '/',
    domain: '.example.com',
    sameSite: 'none',
    secure: true,
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

改了 Cookie 名之後，OpenAPI 裡的 session 方案也會跟著變。退出時清 Cookie 會帶上你配置的 `path` / `domain`，所以登入和退出要用同一套屬性。

## 滑動續期、快取鍵和輪換 id

使用者一直在操作卻突然掉線時，開啟 **`sliding`**：每次認證成功都會把快取 TTL 和 Cookie 過期時間重新算一遍。預設 `false`，也就是從登入時刻起固定 `maxAge` 秒後失效。

多套業務共用一個 Redis、怕鍵撞車時，用 **`generateCacheKey`** 換字首。不配時預設鍵是 `auth:session:` 加上 `sessionId`。

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { maxAge: 7 * 24 * 3600 },
  sliding: true, // [!code highlight]
  generateCacheKey: (sessionId) => {
    return `shop:session:${sessionId}`;
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

只想續期、不改儲存內容時，對已有會話呼叫 `touch(ctx)`；沒有有效會話時返回 `false`。

登入之後如果許可權變了（例如剛完成二次驗證），應換一個新的 `sessionId`，防止舊 id 被別人繼續用。呼叫 `regenerateSessionId(ctx)`；也可以傳入新的 Stored，在換 id 的同時更新儲存。沒有有效會話時返回 `false`。

```typescript
privateRouter.post('/elevate', {
  action: async (ctx) => {
    const nextId = await auth.strategy('session').regenerateSessionId(ctx); // [!code highlight]
    if (!nextId) {
      return ctx.throw(401);
    }
    ctx.send({ ok: true });
  },
});
```

## Session 和 Bearer / JWT 怎麼分工

|  | Session | Bearer / JWT |
| --- | --- | --- |
| 憑證放哪 | HttpOnly Cookie | 頭，或前端自己存 |
| 跨域 | 要 CORS credentials，寫操作常要 CSRF | 一般只帶 `Authorization` |
| 作廢 | 刪快取即可 | Bearer 刪會話；JWT 靠短過期或黑名單 |
| 典型客戶端 | 瀏覽器管理臺 | App、開放平臺、服務之間 |

同站管理臺優先 Session；開放 API 優先 Bearer 或 JWT。
