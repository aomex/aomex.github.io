---
outline: deep
---

# API Key 策略

給指令碼、合作方或內部服務一條「帶鑰匙就能調」的通道。AuthApiKeyStrategy 從報頭（或你配置的 query/cookie）讀**裸**金鑰，對映成應用身份——**不是** Bearer 那種兩段式。終端使用者登入請用 [Bearer](/zh-TW/web/auth/auth-bearer-strategy) 或 [JWT](/zh-TW/web/auth/auth-jwt-strategy)。

校驗 x-api-key（或自定義頭），通過後業務裡用 ctx.auth.apiKey；開放平臺可以和使用者登入域拆成兩個 Router 字首。

## 安裝

與 Bearer 共用 `@aomex/auth` 主包。

```bash
pnpm add @aomex/auth
```

```typescript
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
```

## 開放平臺 Router

```typescript
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
import { Router } from '@aomex/web';

const auth = new Auth({
  strategies: {
    apiKey: new AuthApiKeyStrategy({
      onLoaded: async (key) => {
        const app = await clients.verify(key);
        if (!app) {
          return false;
        }
        return { appId: app.id, scopes: app.scopes };
      },
    }),
  },
});

const openApi = new Router({
  prefix: '/open',
  mount: [auth.authenticate('apiKey')], // [!code highlight]
});

openApi.get('/usage', {
  action: async (ctx) => {
    ctx.send({ appId: ctx.auth.apiKey.data.appId });
  },
});
```

需要和使用者 Bearer 並存時，策略名各管各的，掛載在不同 Router 上即可。

成功後：

```typescript
ctx.auth.apiKey // { key: string; data: T }
```

authorize('apiKey', …) 的額外引數型別，與 Bearer 一樣，來自你寫的 onAuthorize。沒寫 onAuthorize 時，一般只做「有沒有合法 key」這一層。

## 多來源取 Key 與限流維度

`onLoaded` 必填：校驗 key 並返回應用身份。預設只認報頭 `x-api-key`；要按序嘗試 header / query / cookie 時再寫 `keyLoaders`。按 scope、套餐再卡一層時補 `onAuthorize`。

支援的 loader：header（報頭裸值，key 名轉小寫匹配）、query（慎用，易進日誌）、cookie。**不支援從 body 讀 Key**，避免金鑰落進請求體日誌。生產優先 header。

```typescript
new AuthApiKeyStrategy({
  keyLoaders: [ // [!code highlight]
    { type: 'header', key: 'x-api-key' },
    { type: 'query', key: 'api_key' },
  ],
  onLoaded: async (key) => {
    return lookup(key);
  },
});
```


簽發新開放平臺客戶端時，用策略例項上的 `signature()` 生成不透明 Key（可傳摘要演算法與業務 id 做域隔離），再落庫雜湊：

```typescript
router.post('/open/clients', {
  action: async (ctx) => {
    const app = await createAppRecord(ctx.body);
    const rawKey = auth.strategy('apiKey').signature('sha256', app.id);
    await storeApiKeyHash(app.id, rawKey);
    ctx.send({ appId: app.id, apiKey: rawKey });
  },
});
```

按 scope 再卡一層時補 `onAuthorize`，與 Bearer 一樣支援例項方法或柯里化：

```typescript
new AuthApiKeyStrategy({
  onLoaded: async (key) => {
    return lookup(key);
  },
  onAuthorize(requiredScope: string) {
    const identity = this.getIdentity();
    return identity.scopes.includes(requiredScope);
  },
});

openApi.delete('/resources/:id', {
  mount: [auth.authenticate('apiKey').authorize('write')],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

和 [@aomex/rate-limit](/zh-TW/web/security/rate-limit) 搭配時，可按 key 做配額維度——通常要保證限流前已經完成認證，或你自己從 header 讀 key：

```typescript
rateLimit({
  id: (ctx) => { // [!code highlight]
    return ctx.auth.apiKey?.key ?? ctx.request.ip;
  },
});
```

OpenAPI 會注入 apiKey scheme，in / name 一般取自**第一個** keyLoader。

::: warning
金鑰洩露即許可權洩露：庫存雜湊、支援輪換，別明文長期躺在庫裡。API Key 不是 C 端使用者登入替代品，終端產品仍用 Bearer/JWT。
:::

別把使用者 session 和 API Key 混在同一路由組：開放平臺單獨 prefix + authenticate('apiKey') 更清晰。

## 相關

- [身份認證](/zh-TW/web/auth/)
- [Bearer 策略](/zh-TW/web/auth/auth-bearer-strategy)
- [限流](/zh-TW/web/security/rate-limit)