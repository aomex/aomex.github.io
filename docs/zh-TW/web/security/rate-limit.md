---
outline: deep
---

# 請求限速

有人用指令碼把同一個介面打滿，或登入頁被短時間撞很多次時，你希望這個客戶端在一小段時間裡最多來 N 次，超了就返回 **429**。`@aomex/rate-limit` 在 HTTP 上按標識計數，視窗內超限就拒絕。WebSocket 入站訊息限速見 [請求限速（WebSocket）](/zh-TW/websocket/rate-limit)。

按 IP / 連線的全站限流，生產優先用 Nginx（例如 `limit_req`）：請求還沒進 Node 就被擋住，多副本也不用先上 Redis。應用裡的 `rateLimit()` 更適合：按使用者 / API Key 等業務鍵計數、給登入或發簡訊這類單條路由收緊，或本地沒有反代時先頂一陣。

計數落在必填的 [`Caching`](/zh-TW/core/cache) 上。本地用 memory；多副本必須共享同一份掛了 Redis 的 `Caching`，否則每個程序各算各的，總限額大約等於 `limit × 例項數`。腳手架通常已在 `src/services/cache.service.ts` 匯出 `cache`；還沒有時先按 [快取](/zh-TW/core/cache) 建好。限速、登入會話應傳同一份例項。

限速預設按 `ctx.request.ip` 分桶。這個 IP 從哪來，取決於 [Web 應用入口](/zh-TW/web/#proxyip) 裡的 `proxyIP`。本機除錯可用 `{ mode: 'detect' }`；公網生產應改成 `specify`，只信自家反代寫的頭，否則客戶端能偽造 IP。HTTP 服務還沒跑起來時，先看 [Web 應用入口](/zh-TW/web/)。

## 裝包

在專案根目錄執行：

```bash
pnpm add @aomex/rate-limit
```

限速還依賴快取包。若專案裡還沒有：

```bash
pnpm add @aomex/cache
```

多例項共享計數時再裝 Redis 介面卡，見 [快取](/zh-TW/core/cache)。HTTP 入口是 `import { rateLimit } from '@aomex/rate-limit'`。

## 掛上全站限速

邊緣已經按 IP 限過的話，應用裡不必再掛一層很緊的全站 `rateLimit()`。需要按業務鍵、或本地直連時，把 `rateLimit()` 放在 `src/web.ts` 的 `mount` 裡，並且放在 `routers` 前面：視窗內超限直接 429，不必在每個 action 裡自己數次數。

`store` 必填——傳入組合根那份 `Caching`：

```typescript
// src/web.ts
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:8]
    rateLimit({
      store: cache,
      limit: 100,
      window: '1 minute',
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`window` 是計數視窗，可寫毫秒數或 `'1 minute'`、`'30s'`、`'1 hour'` 這類可讀時長，單位見 [快取：時長 DurationInput](/zh-TW/core/cache#時長-durationinput)。`limit` 是這個視窗內、同一個標識允許的次數。

什麼都不配時：按 IP、一小時 2500 次。本地排障建議像上面這樣先收成「一分鐘 100 次」，既容易測到超限，又不容易把自己鎖死太久。

啟動後連續請求同一個介面：

```bash
curl -i http://localhost:3000/
```

未超限時，響應頭裡能看到：

| 響應頭 | 含義 |
| --- | --- |
| `X-RateLimit-Limit` | 視窗內允許的總次數，等於你配的 `limit` |
| `X-RateLimit-Remaining` | 這一次之後還剩幾次 |
| `X-RateLimit-Reset` | 視窗重置時刻，單位是 UTC 秒（不是毫秒） |

把 `limit` 臨時改成 `2`，同一 IP 連打第三次，應看到 **429**，並且多一個 `Retry-After`（建議等待的秒數）。視窗過完後再請求，會重新放行。memory 介面卡的資料在程序記憶體裡，重啟就清空。

多副本仍各用一份 memory 時，打到不同程序的請求各算各的，你會以為限速沒生效。生產請換成共享 Redis 的同一份 `Caching`。

## store

請求計數存在哪。必須是一份 [`Caching`](/zh-TW/core/cache) 例項。從組合根匯入已經建好的 `cache`，不要在限速這裡再 `new Caching(...)`。

```typescript
rateLimit({
  store: cache, // [!code highlight]
  limit: 100,
  window: '1 minute',
});
```

漏傳 `store` 時 TypeScript 會報錯。每個外掛自己 `new` 一份 memory，登入會話和限速就對不上，多程序也共享不了計數。

## window

計數視窗有多長。視窗走完後，同一個標識的次數重新算。預設 `'1 hour'`。

防刷登入可寫成 `'1 minute'` 或 `'15 minutes'`；全站軟限制可保持小時級。寫太短，正常使用者重新整理幾下就 429；寫太長，誤傷後要等很久。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute', // [!code highlight]
});
```

也可以寫毫秒：`window: 60_000`。非法時長（例如負數、沒有單位的字串）會在建立中介軟體時拋錯，應用起不來。

## limit

一個視窗內，同一個 `id` 最多允許多少次請求。預設 `2500`。

全站可鬆一些；登入、發簡訊這類熱點路由應明顯收緊，見下文「只限單條路由」。

```typescript
rateLimit({
  store: cache,
  window: '1 minute',
  limit: 10, // [!code highlight]
});
```

第一次成功請求後，`X-RateLimit-Remaining` 應是 `9`（若 `limit` 為 10）。把 `limit` 配得比健康檢查頻率還低，探活也會 429。

## id

決定「按誰計數」。返回一個字串，相同字串共用一個桶。返回 `false` 表示這一次請求不計數、也不限速。不傳時用 `ctx.request.ip`。`id` 必須同步返回，不能寫成 `async`。

登入後的介面更適合按使用者 ID 或 API Key 分桶。NAT 後面整棟辦公樓共用一個出口 IP，只按 IP 限容易誤傷。健康檢查可以返回 `false` 跳過。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => { // [!code focus:10]
    if (ctx.request.pathname === '/health') {
      return false;
    }
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string' && key.length > 0) {
      return key;
    }
    return ctx.request.ip;
  },
});
```

這時 `/health` 連續請求不應出現 429；帶不同 `x-api-key` 的請求應分開計數。

若鑑權已經跑過，也可以按登入身份分桶，但要保證 `rateLimit` 掛在鑑權後面，否則 `ctx.auth` 還是空的。更常見的做法是：全站仍按 IP，熱點路由再按使用者收緊。API Key 場景也可對照 [API Key 策略](/zh-TW/web/auth/auth-api-key-strategy)。

`id` 寫成固定字串（例如永遠返回 `'all'`），全站所有人共用一個桶，一個人刷介面全站 429。返回空字串會把不相干的請求算到一起。

## headers

要不要把限額寫進響應頭，以及三個頭分別叫什麼。不傳或傳 `{}` 時會寫頭，名字是 `X-RateLimit-Remaining`、`X-RateLimit-Reset`、`X-RateLimit-Limit`。

不想把限額細節暴露給客戶端時，傳 `false`。閘道器或前端已經約定別的頭名時，用物件改名。

關掉響應頭：

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: '1 minute',
  headers: false, // [!code highlight]
});
```

關掉後，成功響應裡不應再出現 `X-RateLimit-*`。超限時仍是 429；`Retry-After` 仍會帶上，方便客戶端等待。

改成自定義頭名：

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: '1 minute',
  headers: {
    remaining: 'X-Quota-Remaining', // [!code highlight]
    reset: 'X-Quota-Reset',
    total: 'X-Quota-Limit',
  },
});
```

物件裡某個欄位不寫，就繼續用該欄位的預設頭名。改名後，前端或監控要改讀新名字，否則會以為限速沒生效。

## errorMessage

超限返回 429 時，響應正文裡的說明文字。不傳時用 HTTP 標準文案，一般是 `Too Many Requests`。

你希望 429 正文對使用者更具體時再寫。若全站已經掛了 [錯誤格式](/zh-TW/web/errors)，最終 JSON 形狀仍由那一層決定。

```typescript
rateLimit({
  store: cache,
  limit: 10,
  window: '1 minute',
  errorMessage: '請求過於頻繁，請稍後再試', // [!code highlight]
});
```

超限後再 `curl -i`，429 的正文應能看到你寫的這句話（未掛自定義錯誤信封時）。

## allowList

白名單。函式返回 `true` 時，這一次請求不做頻率限制。可以同步返回，也可以返回 Promise。不傳時誰也不在白名單裡。

內網探活、本機除錯 IP、已經在邊緣限過流的健康檢查適合放進來。和 `id` 返回 `false` 的效果類似，但 `allowList` 更適合按 IP / 網段整段放過。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  allowList: (ctx) => {
    return ctx.request.ip === '127.0.0.1'; // [!code highlight]
  },
});
```

本機用 `127.0.0.1` 訪問時，連續請求不應 429；換一個不在名單裡的 IP（或改掉判斷）應重新受限。

白名單寫成「所有請求都返回 `true`」，限速等於沒掛。生產把辦公網整段放進白名單前，先確認這些 IP 不會被偽造；`proxyIP` 配錯時，白名單會對錯人。

## denyList

黑名單。函式返回 `true` 時，直接 **403**，不再走計數視窗。可以同步返回，也可以返回 Promise。不傳時誰也不直接拒絕。

已經確認要擋掉的 IP、或明顯的掃描探針用它。黑名單表示「不準來」；限速表示視窗內次數用完，返回 429。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  denyList: (ctx) => {
    return ctx.request.ip === '203.0.113.9'; // [!code highlight]
  },
});
```

用被列入的 IP 訪問（或在測試裡把判斷改成 `true`），應看到 **403**，而不是 429。正文預設是 `denied`。

檢查順序是：先看黑名單，再看 `id` / 白名單，最後才計數。同一個請求既在黑名單又在白名單時，黑名單優先。

把普通超限也寫進 `denyList`，使用者會看到 403，客戶端按「沒許可權」處理，而不是「稍後再試」。黑名單依賴 `ctx.request.ip`，`proxyIP` 配錯會封錯人或封不到人。

## 只限單條路由

登入、發驗證碼這類介面，全站限額往往太鬆。把 `rateLimit()` 掛到該路由的 `mount` 上，和 `body()` 並列即可。全站若已經掛了較松的限速，路由上可以再掛更緊的一層；兩層都會數自己的次數。

開啟或新建 `src/routers/auth.router.ts`：

```typescript
// src/routers/auth.router.ts
import { rateLimit } from '@aomex/rate-limit';
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { cache } from '@/services/cache.service';

export const router = new Router();

router.post('/login', {
  mount: [ // [!code focus:8]
    rateLimit({
      store: cache,
      limit: 10,
      window: '1 minute',
    }),
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

對 `/login` 在一分鐘內打超過 10 次，應看到 429；其它路由不受這層 `limit: 10` 影響（除非你在全站也掛了限速）。

密碼試錯、撞線後再冷卻一段時間，更適合按賬號計數的 [嘗試次數限制](/zh-TW/web/security/attempt-limit)，不要只靠 HTTP 限速。按時段扣業務額度（每天發幾條簡訊）見 [時段業務額度](/zh-TW/web/security/quota)。

## 生產多副本

多 Pod 仍各用一份 memory，總配額會翻倍。把組合根掛了 Redis 的同一份 [`Caching`](/zh-TW/core/cache) 傳給 `store`——和 Session、濫用防護、驗證碼共用即可。

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { cache } from '@/services/cache.service';

rateLimit({ // [!code focus:12]
  store: cache,
  limit: 500,
  window: '1 hour',
  id: (ctx) => {
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string' && key.length > 0) {
      return key;
    }
    return ctx.request.ip;
  },
});
```

本地組合根用 memory 介面卡即可；多副本換成 Redis。換介面卡的寫法見 [快取](/zh-TW/core/cache)。

生產有 Nginx 時：優先用閘道器做 IP / 連線限流；應用層留給登入、簡訊、按 Key 的配額。不要和閘道器用同一套過緊的 IP 限額疊在一起，否則正常使用者很容易被誤傷。

登入口令撞庫冷卻見 [嘗試次數限制](/zh-TW/web/security/attempt-limit)。蜜罐與錯誤累計見 [濫用防護](/zh-TW/web/security/abuse)。真實 IP 見 [proxyIP](/zh-TW/web/#proxyip)。
