---
outline: deep
---

# 自定義鑑權策略

[Bearer](/zh-TW/web/auth/auth-bearer-strategy)、[API Key](/zh-TW/web/auth/auth-api-key-strategy)、[JWT](/zh-TW/web/auth/auth-jwt-strategy)、[Session](/zh-TW/web/auth/auth-session-strategy) 已經覆蓋常見取證方式：從 `Authorization` 頭、Cookie、`x-api-key` 裡拿出憑證。本頁是給**第一次自己寫策略**的人：閘道器已經幫你驗過身份、只往請求裡塞了一個自定義頭；或裝置證書、自研簽名等，現成策略讀不到。

你仍然希望走同一套約定：

- 路由上掛 `auth.authenticate` / `authorize`
- 沒認出身份時 **401**，認出了但許可權不夠時 **403**
- 業務裡用 `ctx.auth.策略名` 讀身份
- 生成 OpenAPI 時能帶上 security 和 401

Cookie 會話請直接用 [Session 策略](/zh-TW/web/auth/auth-session-strategy)，不要在本頁重寫。若只是往 `ctx` 上掛一個 `user`、也不在乎 401 / OpenAPI，普通 [中介軟體](/zh-TW/core/middleware) 也能跑，但未登入分支和文件要你自己寫全。`authenticate` / `authorize` 的掛法見 [身份認證](/zh-TW/web/auth/)。JWT 只是換了非對稱金鑰或要輪換舊金鑰時，繼續用 JWT 策略即可，不必自定義，見文末。

專案要已經能 `pnpm start`。從下面開始寫策略、掛路由，本機就能：不帶 `x-user-id` 訪問得到 **401**；帶上頭但角色不夠得到 **403**；頭和角色都對時，`/admin/dashboard` 返回 JSON。

## 裝上主包

自定義策略用的是主包裡的 `Strategy` 和 `AuthError`，不用另裝 JWT 包。在**專案根目錄**執行：

```bash
pnpm add @aomex/auth
```

## 先定認出來之後的身份形狀

先定成功取證後要塞進 `ctx.auth` 的資料。本頁例子是閘道器把頭 `x-user-id` 設成數字，你希望業務讀到 `{ userId: number }`。

自定義策略裡，`authenticate` **返回什麼，`ctx.auth.策略名` 就是什麼**。返回 `{ userId: 1 }` 時，業務寫 `ctx.auth.gateway.userId`。這和 Bearer 的 `{ token, data }`、Session 的 `{ sessionId, data }` 不一樣——那兩套是現成策略自己包好的形狀，你不用再包一層 `data`。

第二個型別引數是 `authorize` 會收到的額外引數列表。例如角色名寫成 `[string]`，之後就可以 `.authorize('admin')`。

## 新建策略檔案

新建 `src/auth/gateway.strategy.ts`。你要繼承 `Strategy`，並實現兩個方法：

- `authenticate(ctx)`：從當前請求取出憑證，換成身份。沒有或無效時返回 `false`，或返回 / 丟擲 `AuthError`。
- `authorize(identity, ...引數)`：第一個引數就是剛才 `authenticate` 成功時返回的那個身份，後面才是路由上 `authorize('admin')` 傳入的值。

不要在這裡拋普通 `Error` 來表示「沒登入」：那會變成 **500**，客戶端以為服務掛了。未登入用 `false` 或 `AuthError`。

```typescript
// src/auth/gateway.strategy.ts
import { Strategy, AuthError } from '@aomex/auth';
import type { WebContext } from '@aomex/web';

async function userHasRole(userId: number, role: string) {
  // 演示：使用者 1 是 admin，其它人不是。生產請查庫。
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
      return new AuthError('閘道器使用者無效');
    }
    return { userId };
  }

  protected async authorize(identity: { userId: number }, role: string) {
    return userHasRole(identity.userId, role);
  }
}
```

返回值怎麼對應到 HTTP：

| `authenticate` 返回 | 結果 |
| --- | --- |
| 身份物件 | 寫入 `ctx.auth`，繼續往後走 |
| `false` | 未登入 → **401** |
| `AuthError`（返回或丟擲） | 帶文案的認證失敗 → **401** |

| `authorize` 返回 | 結果 |
| --- | --- |
| `true` | 放行 |
| `false` 或 `AuthError` | **403** |

現成策略的 `onAuthorize` 裡可以用 `this.getIdentity()`。自定義策略請直接用 `authorize` 的第一個引數，不要假設基類上有 `getIdentity`。

`ctx.request.headers['x-user-id']` 用來讀請求頭。沒有這個頭時按未登入處理。本頁假定前面的閘道器已經保證這個頭不能被外網偽造；若 API 直接暴露在公網，任何人都能自己加這個頭，不能當登入用。

## 交給 Auth，鍵名就是策略名

新建 `src/auth/index.ts`（若專案裡已有 `src/auth.ts`，把 `gateway` 並進同一個 `strategies` 即可，並改下面路由的 import 路徑）：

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

鍵名 `gateway` 決定三件事，三處必須寫成同一個詞：

1. `auth.authenticate('gateway')`
2. `ctx.auth.gateway`
3. OpenAPI 裡你稍後要掛上的方案（名字可以另取，但要和取證方式對得上）

## 掛到管理端路由上

新建 `src/routers/admin.router.ts`。`/admin/dashboard` 要求已識別使用者且角色為 `admin`。健康檢查之類公開介面不要放進這個 Router。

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

Router 上已經掛了 `authenticate('gateway')`，單條路由再鏈式寫一次是為了同時卡角色。也可以拆成先認證、再 `auth.authorize('gateway', 'admin')`。只掛 `authorize`、不先認證，執行時不會幫你兜底。

`ctx.auth.gateway.userId` 這時已經是 number。角色不夠時框架直接 403，action 裡不必再判一次 `admin`（更細的業務許可權另說）。

確認 `src/web.ts` 已掛 `routers('./src/routers')`。

## 用 curl 看 401、403 和 200

```bash
pnpm start
```

三種結果各打一次：

```bash
# 1. 沒有頭 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard

# 2. 有頭，但使用者 2 不是 admin → 403
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 2'

# 3. 使用者 1 且是 admin → 200
curl -s http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 1'
```

第 3 步成功時正文是 `{ "userId": 1 }`。把頭寫成 `abc` 或 `0` 會走 `AuthError`，**401**，正文類似 `閘道器使用者無效`。沒掛 [錯誤格式](/zh-TW/web/errors) 時，普通 401 / 403 的正文常常是 `Unauthorized` / `Forbidden`。

若第 1 步得到的是 404，先檢查路由檔案是否被掃到、字首是否寫成了 `/admin`。

## 補上 OpenAPI 的 security

自寫策略預設只會給掛了認證的操作加上 **401** 響應說明。若不宣告 security scheme，Swagger 上的 Authorize 對不上你的自定義頭，按 Bearer 生成的客戶端會一直 401。

在 `src/auth/gateway.strategy.ts` 的 `GatewayStrategy` 類裡覆蓋 `openapi()`。先留下基類已經寫好的 401 說明，再補 security。`import type { OpenApiInjector }` 加到檔案頂部。欄位以編輯器型別提示為準：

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

按 [生成OpenAPI](/zh-TW/openapi/) 重新生成後，開啟該操作：應能看到 `gatewayUser`，以及 401（若路由還掛了 `authorize`，還會有 403）。

文件裡寫的頭名必須和 `authenticate` 裡讀取的一致。一邊讀 `x-user-id`、一邊在 security 裡寫成 `Authorization`，聯調時會反覆 401。

## 什麼時候繼續用現成策略

| 場景 | 做法 |
| --- | --- |
| 標準 Bearer / JWT / API Key / Session | 用現成策略 |
| 閘道器頭、mTLS 摘下來的身份、自研簽名 | 自定義 `Strategy`（本頁） |
| 健康檢查、靜態頁 | 另開不鑑權的 Router，或中介軟體 `.skip`，見 [中介軟體](/zh-TW/core/middleware) |

## JWT 換金鑰時仍用現成策略

自定義策略解決的是「憑證從哪來、長什麼樣」。JWT 換成 RS256、或更換金鑰後仍要認一段舊票，繼續配 [JWT 策略](/zh-TW/web/auth/auth-jwt-strategy)，不必重寫驗籤：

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

簽發時同樣帶上 `{ algorithm: 'RS256' }`。完整步驟（含 curl）見 JWT 專頁。401 / 403 要收成 JSON 時，見 [錯誤格式](/zh-TW/web/errors)。
