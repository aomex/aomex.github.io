---
outline: deep
---

# Bearer 策略

**Bearer** 是一種常見的 HTTP 取證方式：客戶端在請求頭裡寫 `Authorization: Bearer <token>`，服務端拿出後面那串 token，再換成「這是哪個使用者」。規範見 [RFC 6750](https://datatracker.ietf.org/doc/html/rfc6750)；請求頭本身的說明見 [MDN Authorization](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Headers/Authorization)。

在 aomex 裡，這串 token 是**不透明**的：它自己不攜帶使用者資料，服務端必須拿它去快取或資料庫裡查。查不到、沒帶頭、格式不對，都算未登入，回 **401**。若你希望令牌自帶宣告、服務端少查庫，看 [JWT 策略](/zh-TW/web/auth/auth-jwt-strategy)；但 JWT 要隨時作廢某一張票，通常還要短過期時間或黑名單。怎麼在幾套策略裡選型，見 [身份認證](/zh-TW/web/auth/)。

專案要已經能 `pnpm start`。路由怎麼寫，見 [介面路由](/zh-TW/web/router)。從下面開始裝包、寫登入、掛鑑權，本機就能：登入拿到 token → 帶上頭訪問 `/api/me` 看到自己的身份 JSON → 不帶頭或 token 無效時看到 **401**。

## 裝上主包

Bearer 隨 `@aomex/auth` 提供。在**專案根目錄**執行：

```bash
pnpm add @aomex/auth
```

匯入時用子路徑：

```typescript
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';
```

## 把 token 換成使用者

新建 `src/auth.ts`。這裡用記憶體 `Map` 模擬「token → 使用者」，方便你本機立刻跑通。程序一重啟 Map 就空了，上線請換成 Redis 或資料庫，見 [快取](/zh-TW/core/cache)。

`onLoaded` 是必填回撥：策略從請求裡取出 token 之後，由你把它換成業務身份。找不到使用者時返回 `false`，框架會回 **401**。想給客戶端一句明確原因時，可以返回或丟擲 `AuthError`（同樣是 401，但帶上你的文案）。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

type SessionUser = { userId: number; email: string; role: number };

/** 演示用：token → 使用者。生產請換成 Redis / 資料庫 */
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

`onAuthorize` 用來卡角色。這裡約定：數字越大許可權越高，`authorize('bearer', 10)` 表示至少要 10。只要求「登入了就能進」、不卡角色時，整段 `onAuthorize` 可以不寫。寫成例項方法時，用 `this.getIdentity()` 取出 `onLoaded` 返回的那個物件。

也可以寫成「先收許可權引數、再返回一個判斷函式」——兩種只選一種，型別會跟著你的寫法走：

```typescript
onAuthorize: (minRole: number) => {
  return (identity) => {
    return identity.role >= minRole;
  };
},
```

預設只從 `Authorization` 頭讀取，並且必須是 `Bearer` 加空格再加 token 兩段。少寫了 `Bearer`、或中間多了空格，都會 401。

## 登入發出 token，私有介面再驗

新建 `src/routers/account.router.ts`。登入路由不要掛 `authenticate`，否則還沒 token 的人永遠進不來。

`signature('sha256', user.id)` 生成一串隨機 token。第二個引數可以放使用者 id，用來做域隔離；它不是 JWT。簽發之後必須把 token 存進你的 `sessions`（或 Redis），否則下一次 `onLoaded` 會查不到。

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth, sessions } from '@/auth';

/** 演示賬號。生產請查庫並校驗密碼雜湊，不要把明文密碼寫進程式碼 */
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
      return ctx.throw(401, '郵箱或密碼不對');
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

確認 `src/web.ts` 裡已經用 `routers('./src/routers')` 掛上了路由目錄。腳手架會自動掃 `*.router.ts`，兩個 Router 都會生效。

認證通過後，`ctx.auth.bearer` 的形狀是 `{ token, data }`：`token` 是請求裡那串原文，`data` 是 `onLoaded` 返回的物件。業務裡讀使用者資料用 `ctx.auth.bearer.data`，不要把 `ctx.auth.bearer` 整段當成使用者。

`/posts/:id` 要求 `role >= 10`。演示賬號 `role` 是 1，所以這條會 **403**——這是故意的，用來讓你看見「已登入但許可權不夠」。

`/posts/:id` 上單獨掛了 `authorize`。它依賴前面 Router 已經跑過 `authenticate('bearer')`。只掛 `authorize`、不先認證，執行時不會幫你兜底。

## 用 curl 走通登入和失敗

專案根目錄啟動：

```bash
pnpm start
```

終端裡應能看到服務在聽 `3000` 埠（若你改過 `PORT`，把下面的地址一起改掉）。

先登入，把返回的 token 記下來：

```bash
curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

成功時你會看到類似：

```json
{ "token": "一長串十六進位制字元" }
```

郵箱或密碼錯時是 **401**，正文類似 `郵箱或密碼不對`。沒掛 [錯誤格式](/zh-TW/web/errors) 時，正文是純文本；掛了則會變成你配置的 JSON。

再帶上 token 訪問自己的資料（把 `<token>` 換成上一步的值）：

```bash
curl -s http://localhost:3000/api/me \
  -H 'Authorization: Bearer <token>'
```

成功時類似：

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

下面幾種失敗請各試一次，方便以後對症：

```bash
# 沒帶頭 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me

# 只寫了 token、沒寫 Bearer → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me \
  -H 'Authorization: <token>'

# 已登入但 role 不夠 → 403
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE http://localhost:3000/api/posts/1 \
  -H 'Authorization: Bearer <token>'
```

沒掛 `formatError` 時，401 的正文常常是 `Unauthorized`，403 常常是 `Forbidden`。若第 1 步得到 404，先檢查路由檔案是否被掃到、字首是否寫成了 `/api`。

## token 也可以從 query 或 Cookie 來

預設只認 `Authorization: Bearer <token>`，這是生產首選。嵌入頁、檔案下載、SSE 有時沒法自定義這個頭，再按陣列順序追加 query / cookie / body。策略會從左到右試，命中一個就停。

query 和 body 容易進訪問日誌、Referer 或代理記錄，能免則免。cookie 方案要自己設 HttpOnly / Secure，並且寫操作仍要考慮 [CSRF](/zh-TW/web/security/csrf)。

在 `src/auth.ts` 裡給策略加上 `tokenLoaders`：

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

無法帶 `Authorization`、但瀏覽器能寫 Cookie 時：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'cookie', key: 'access_token' }], // [!code highlight]
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

少數老客戶端會把 token 放在 JSON 正文的某個欄位裡。應用預設會解析 JSON，所以 `type: 'body'` 能讀到；欄位名要和 `key` 一致：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'body', key: 'access_token' }],
  onLoaded: async (token) => {
    const user = sessions.get(token);
    return user ?? false;
  },
});
```

`type: 'header'` 只認 `Bearer <token>` 兩段式，不要把裸 token 配進 `authorization`。裸金鑰請用 [API Key 策略](/zh-TW/web/auth/auth-api-key-strategy)。

## 退出時刪掉這張票

Bearer 的作廢就是「服務端再也查不到這張 token」。演示裡可以加一條退出路由：從 `ctx.auth.bearer.token` 取出當前 token，再從 Map（或 Redis）裡刪掉。之後同一張 token 再訪問 `/me` 會 401。

```typescript
privateRouter.post('/logout', {
  action: async (ctx) => {
    sessions.delete(ctx.auth.bearer.token); // [!code highlight]
    ctx.send(204, null);
  },
});
```

`onLoaded` 返回 `false` 表示未登入。不要用普通業務異常代替，否則容易變成 500，客戶端以為服務掛了。自包含 JWT 請走 [JWT 策略](/zh-TW/web/auth/auth-jwt-strategy)，不要把 JWT 字串當成不透明 Bearer 去 `Map` 裡查。

生成 OpenAPI 時，把掛了 `auth.authenticate('bearer')` 的同一份 `WebApp` 傳給 `generateOpenapi({ app })`，文件裡才會出現 Bearer 安全方案。見 [生成OpenAPI](/zh-TW/openapi/)。

瀏覽器管理臺更常把會話放進 HttpOnly Cookie，見 [Session 策略](/zh-TW/web/auth/auth-session-strategy)。
