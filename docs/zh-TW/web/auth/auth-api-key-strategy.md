---
outline: deep
---

# API Key 策略

**API Key** 是發給指令碼、合作方或內部服務的一把「鑰匙」：請求裡帶上這串金鑰，服務端認出「這是哪個應用」，而不是「這是哪個終端使用者」。它不是給瀏覽器裡的人點登入用的。終端使用者登入請用 [Bearer](/zh-TW/web/auth/auth-bearer-strategy)、[JWT](/zh-TW/web/auth/auth-jwt-strategy) 或 [Session](/zh-TW/web/auth/auth-session-strategy)。選型對照見 [身份認證](/zh-TW/web/auth/)。

和 Bearer 不同：預設從請求頭 `x-api-key` 讀取**裸金鑰**，不要寫成 `Authorization: Bearer <key>`。金鑰洩露就等於這個應用的許可權洩露，庫存應存雜湊，並支援輪換。自定義頭的一般說明見 [MDN HTTP 頭](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Headers)。

專案要已經能 `pnpm start`。從下面開始裝包、寫開放平臺路由、掛鑑權，本機就能：給演示應用發一把 key → 帶頭訪問 `/open/usage` 看到應用身份 → 不帶頭或 key 無效時看到 **401**。

## 裝上主包

API Key 隨 `@aomex/auth` 提供。在**專案根目錄**執行：

```bash
pnpm add @aomex/auth
```

```typescript
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
```

## 把裸金鑰換成應用身份

新建 `src/auth.ts`。`onLoaded` 必填：拿到裸 key 之後，由你查庫（演示裡用 Map）換成應用身份。找不到就返回 `false`，結果是 **401**。需要自定義 401 文案時，返回或丟擲 `AuthError`。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';

type AppIdentity = { appId: number; name: string; scopes: string[] };

/** 演示用：原始 key → 應用。生產請存雜湊再比對，不要明文長期躺在庫裡 */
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

預設只認 `x-api-key`。頭名大小寫不敏感。若客戶端誤寫成 `Authorization: Bearer ...`，這裡讀不到，會 401。

只做「有沒有合法 key」時，不必寫 `onAuthorize`。若還要按許可權範圍（scope）再卡一層，在策略上補 `onAuthorize`，寫法與 Bearer 相同，見後文。

## 開放平臺路由掛上認證

新建 `src/routers/open.router.ts`。把開放平臺介面放在單獨字首 `/open` 下，並掛 `authenticate('apiKey')`。使用者登入介面繼續走另一套策略和另一個 Router，不要混在同一組裡。

簽發新客戶端時，用策略上的 `signature('sha256', app.id)` 生成不透明 key，把原文只在建立時返回一次，同時寫入你的儲存。演示裡先預置一把 key，方便你第一次 curl；真實後臺應在「建立應用」接口裡簽發。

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

認證成功後，`ctx.auth.apiKey` 是 `{ key, data }`：`key` 是請求裡的原文，`data` 是 `onLoaded` 的返回值。業務讀應用資訊用 `ctx.auth.apiKey.data`。

確認 `src/web.ts` 已掛 `routers('./src/routers')`。若同一專案還有使用者 Bearer，`strategies` 裡兩個名字並存即可，掛載時各用各的 `authenticate('bearer')` / `authenticate('apiKey')`。

## 用 curl 帶頭訪問

```bash
pnpm start
```

帶上演示 key：

```bash
curl -s http://localhost:3000/open/usage \
  -H 'x-api-key: demo-open-key'
```

成功時類似：

```json
{ "appId": 1, "name": "demo" }
```

失敗情況：

```bash
# 沒帶頭 → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage

# 錯 key → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'x-api-key: wrong'

# 誤用 Bearer 寫法 → 401（API Key 策略不解析 Bearer）
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'Authorization: Bearer demo-open-key'
```

沒掛 [錯誤格式](/zh-TW/web/errors) 時，401 正文常常是 `Unauthorized`。若得到 404，先檢查路由檔案是否被掃到、字首是否寫成了 `/open`。

## 建立應用時簽發一把新 key

管理端介面（它自己要用管理員登入態保護，這裡只演示簽發）：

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

把返回的 `apiKey` 立刻交給合作方。之後列表介面不要再把原文讀出來。生產儲存請儲存雜湊，`onLoaded` 裡對傳入的 key 做同樣雜湊再查。

上面這條 POST 若直接貼進已鑑權的 `/open` Router，呼叫方也要帶合法 `x-api-key`。真正給管理員用時，應另開 Router，掛使用者側的 `authenticate`。

## 從 query 或 Cookie 取 Key

預設只認頭。舊客戶端只能把 key 放在 URL 或 Cookie 時，再寫 `keyLoaders`，從左到右嘗試。支援 `header` / `query` / `cookie`。**不能從 body 讀 Key**，避免金鑰落進請求體日誌。query 容易進訪問日誌和 Referer，生產能免則免。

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

改完後可以用下面這條驗證 query（僅除錯）：

```bash
curl -s 'http://localhost:3000/open/usage?api_key=demo-open-key'
```

生成 OpenAPI 時，`in` / `name` 一般取自**第一個** `keyLoader`。所以生產請把 header 放在陣列第一項。

## 按 scope 再卡一層

演示應用只有 `read`。給刪除介面要求 `write` 時，把 `onAuthorize` 補進 `src/auth.ts` 裡已有的 `apiKey` 策略（不要另起一個 `Auth`），並在路由上 `authorize`：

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

`demo-open-key` 沒有 `write`，這條會 **403**。沒寫 `onAuthorize` 卻掛了 `authorize`，也會 403。

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE \
  http://localhost:3000/open/resources/1 \
  -H 'x-api-key: demo-open-key'
```

## 按 Key 限流

全站按 IP 限流生產優先放在 Nginx。若要按「哪一把 API Key」分桶，用 [@aomex/rate-limit](/zh-TW/web/security/rate-limit)，並且保證限流發生在認證**之後**，這樣 `ctx.auth.apiKey` 才有值。也可以不依賴 `ctx.auth`，直接讀頭。

先安裝：

```bash
pnpm add @aomex/rate-limit @aomex/cache
```

準備與其它外掛共享的 `cache` 後，把限流掛在認證後面：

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

超限會 **429**。`window` 是毫秒或 `'1 minute'` 這類時長。

金鑰洩露即許可權洩露：庫存雜湊、支援輪換，建立時只展示一次原文。API Key 不能替代 C 端使用者登入。
