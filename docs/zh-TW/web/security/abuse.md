---
outline: deep
---

# 濫用防護

有人掃目錄、去碰你故意放的誘餌路徑、短時間刷出大量 404、或拿著假 token 反覆試探退出——這些多半是在摸你的邊界。`@aomex/abuse` 按策略計數，次數滿了就封 IP，或者回調你去封賬號。

它和 [請求限速](/zh-TW/web/security/rate-limit) 互補：限速擋的是突發請求次數；濫用擋的是探測，以及業務程式碼主動上報的惡意行為。本頁只寫 HTTP。WebSocket 上的事件蜜罐見 [濫用防護（WebSocket）](/zh-TW/websocket/abuse)。

計數和封禁狀態落在共享的 [`Caching`](/zh-TW/core/cache) 上。多例項要共享封禁時，組合根換成 Redis。封禁按 `ctx.request.ip` 認定是誰，所以生產必須配好 [proxyIP](/zh-TW/web/#proxyip)，否則全站可能只看到反代的 IP。本機除錯可用 `{ mode: 'detect' }`。腳手架通常已在 `src/services/cache.service.ts` 匯出 `cache`；還沒有時先按 [快取](/zh-TW/core/cache) 建好。時長可寫 `'1 hour'`、`'1 day'` 或毫秒數，見 [快取：時長 DurationInput](/zh-TW/core/cache#時長-durationinput)。HTTP 服務還沒跑起來時，先看 [Web 應用入口](/zh-TW/web/)。

## 裝包

在專案根目錄執行：

```bash
pnpm add @aomex/abuse
```

若還沒有快取包：

```bash
pnpm add @aomex/cache
```

多例項共享封禁時再裝 Redis 介面卡，見 [快取](/zh-TW/core/cache)。

## 先建立服務，再掛上 `.web()`

`new Abuse(...)` 得到的是一份服務：上面有 `ipAbuse`、`blockIP` 等方法，但不能直接塞進 `mount`。HTTP 側要再呼叫 `abuse.web()`，得到中介軟體後掛到 `WebApp` 的 `mount` 裡，並且放在 `routers` 前面。

業務程式碼裡繼續拿同一個 `abuse` 例項調方法。它不會出現在 `ctx` 上，需要時從服務檔案 `import`。

建議把例項放在 `src/services/abuse.service.ts`（沒有就新建），`src/web.ts` 只負責掛載。先配兩條最常見的 HTTP 策略：

- `http-honeypot`：蜜罐路徑。正常使用者不會訪問 `/.env`、`/wp-admin` 這類地址，掃到就按 IP 計數，滿額封禁
- `http-error`：錯誤狀態碼累計。短時間刷出大量 401 / 404 才封

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({ // [!code focus:19]
  store: cache,
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env', '/wp-admin/**'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 month',
    },
    {
      strategy: 'http-error',
      statusCodes: [401, 404],
      limit: 30,
      window: '10 minutes',
      blockFor: '1 week',
    },
  ],
});
```

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { abuse } from '@/services/abuse.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:5]
    abuse.web(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`limit: 1` 表示這個蜜罐策略命中 1 次就封。啟動後訪問：

```bash
curl -i http://localhost:3000/.env
```

你會看到 **403**。再用同一個客戶端訪問一個本來存在的介面，也應繼續 **403**——因為這個 IP 已經被封。`http-error` 是在響應結束之後才計數：撞線的那一次仍返回原來的 401 / 404，下一次請求才會因為封禁變成 403。

memory 介面卡的資料在程序記憶體裡，重啟即清空。多副本若各用一份 memory，封禁只在本機生效。

`window`、`blockFor` 從該 IP 第一次命中這條策略時開始算；視窗到期後計數清零，可以重新累計。

`.web()` 必須掛在 `routers` 前，並且健康檢查路徑要用後面的 `bypass` 放行。否則負載均衡探活一旦被算進 404 累計，可能把探活 IP 封掉，例項會被摘掉。

## store

計數和封禁狀態存在哪。必須是一份 [`Caching`](/zh-TW/core/cache)。

```typescript
export const abuse = new Abuse({
  store: cache, // [!code highlight]
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
});
```

漏傳 `store` 時 TypeScript 會報錯。生產多副本卻仍用 memory，你會看到「這臺 403、那臺還能訪問」。

## strategies

宣告有哪些濫用規則。可以同時配多條；每條用 `strategy` 欄位區分種類。本頁用到的 HTTP 相關種類：

| `strategy` | 誰來觸發 | 滿額之後 |
| --- | --- | --- |
| `http-honeypot` | `.web()` 按請求路徑匹配 | 封 IP |
| `http-error` | `.web()` 按響應狀態碼累計 | 封 IP |
| `ip-abuse` | 你在業務裡呼叫 `ipAbuse` | 封 IP |
| `user-abuse` | 你在業務裡呼叫 `userAbuse` | 只回調 `onBanUser`，不自動封 IP |

`.web()` 不會跑 WebSocket 策略。後面按種類逐項教怎麼寫。

`strategies` 可以是空陣列：這時 `.web()` 仍會檢查 IP 是否已被手動封禁，只是不會按蜜罐或錯誤碼自動累計。

## onBlockIP

IP 剛剛被封上時呼叫。策略撞線、`ipAbuse` 滿額、或你手動 `blockIP`，都會進這個回撥。適合打審計日誌。不傳時，封禁照常生效，只是沒有額外日誌。

| 引數 | 含義 |
| --- | --- |
| `ip` | 被封的 IP |
| `reason` | HTTP 側常見為 `'http-honeypot'`、`'http-error'`、`'ip-abuse'`、`'manual'` |
| `detail.count` / `detail.limit` | 當時的計數和上限；手動 `blockIP` 時這兩個都是 `1` |
| `detail.blockFor` | 封禁時長，單位毫秒 |

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';
import { logger } from '@/services/logger.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
  onBlockIP: async (ip, reason, detail) => { // [!code focus:3]
    logger.warn({ ip, reason, ...detail }, 'abuse.block');
  },
});
```

訪問蜜罐被封后，日誌裡應出現 `abuse.block`。已經處於封禁中的 IP 再被 `blockIP`，會跳過：不重新整理剩餘時間，也不再次回撥。

## onBanUser

某使用者在某條 `user-abuse` 策略上次數滿額時呼叫。包內不會寫使用者庫，封號、踢會話要你在回撥裡自己做。

`strategies` 裡只要出現任意一條 `user-abuse`，就必須提供 `onBanUser`，否則建立例項時拋錯。沒有 `user-abuse` 時可以不傳。具體寫法見下文「業務上報：賬號維度」。

## 蜜罐路徑：http-honeypot

故意放一些正常使用者不會訪問的路徑。請求打中後按 IP 計數，滿額封禁。只在 `.web()` 裡生效。

| 欄位 | 必填 | 做什麼 |
| --- | --- | --- |
| `strategy` | 是 | 固定寫 `'http-honeypot'` |
| `paths` | 是 | 蜜罐路徑，不能為空 |
| `methods` | 否 | 只統計這些 HTTP 方法；不配則不限方法 |
| `limit` | 是 | 視窗內累計上限，正整數 |
| `window` | 是 | 計數視窗，正數時長 |
| `blockFor` | 是 | 撞線後封 IP 多久，正數時長 |

```typescript
{
  strategy: 'http-honeypot',
  paths: ['/.env', '/.env*', '/.git/**', '/wp-*.php', /^\/admin\?.*dump=/], // [!code highlight]
  methods: ['GET'],
  limit: 1,
  window: '1 hour',
  blockFor: '1 day',
}
```

`paths` 可以寫精確字串、簡單 glob，或正則：

| 寫法 | 匹配範圍 |
| --- | --- |
| 精確串（沒有 `*`） | 整段路徑完全相等。`'/.env'` 不會命中 `'/.env.local'` |
| `*` | 單段內任意字元，不跨 `/`。`'/wp-*.php'` 命中 `/wp-login.php`，不命中 `/wp/admin.php` |
| `**` | 可以跨多段。`'/a/**/c'` 命中 `/a/b/d/c`，不命中 `/a/c` |
| 末尾 `/**` | 目錄自身以及任意深層子路徑。`'/.git/**'` 命中 `/.git`、`/.git/config`，不會誤傷 `/.github` |
| 正則 | 拿「路徑 + 查詢串」去測，例如 `/^\/admin\?.*dump=/` |

glob 只看路徑，查詢串不影響；要連查詢串一起判斷時用正則。花括號不是擴充套件語法，按字面量匹配。`paths` 為空時，建立例項就會拋錯。

只想統計 GET 時加上 `methods: ['GET']`。不配 `methods` 時，POST 打到蜜罐路徑也會計數。

把真實存在的業務路徑寫進蜜罐（例如 `'/admin'`），管理員一開啟後臺就被封。`limit` 寫成 0 或小數，建立時拋錯。

## 按錯誤狀態碼累計：http-error

短時間刷出大量 404 / 401，往往是在掃介面或撞憑證。同一條策略裡的多個 `statusCodes` 混在一起累計。只在 `.web()` 裡、並且在響應結束之後計數。

| 欄位 | 必填 | 做什麼 |
| --- | --- | --- |
| `strategy` | 是 | 固定寫 `'http-error'` |
| `statusCodes` | 是 | 計入的狀態碼，不能為空 |
| `paths` | 否 | 只統計這些路徑；寫法與蜜罐相同。不配則全站該狀態碼都算 |
| `methods` | 否 | 只統計這些方法；不配則不限 |
| `limit` / `window` / `blockFor` | 是 | 與蜜罐相同 |

```typescript
{
  strategy: 'http-error',
  statusCodes: [404], // [!code highlight]
  paths: ['/api/**'],
  methods: ['GET', 'POST'],
  limit: 50,
  window: '15 minutes',
  blockFor: '2 hours',
}
```

適合擋掃介面。登入介面上的 401 若也想嚴管，請另寫一條帶 `paths: ['/auth/login']` 的策略，不要和全站 404 放進同一個 `statusCodes` 數組裡混加。

把 `limit` 臨時改成 `3`，連續請求三個不存在的 `/api/...` 地址：前三次仍是 404，第四次起同一 IP 應變 **403**。

全站把 401 和 404 放進同一條、且 `limit` 很小，使用者輸錯一次密碼、再點幾個失效連結，就可能被封。`statusCodes` 寫成空陣列，建立時拋錯。

## 業務上報：假 token 試探（ip-abuse）

有的介面無論成功失敗都返回同一個狀態碼。例如退出登入：token 在不在都返回 204。這時 HTTP 狀態碼幫不上忙，需要你在業務裡主動報告「這次很可疑」。用 `ip-abuse` 策略，並在路由裡呼叫 `abuse.ipAbuse`。

`reason` 是分桶名字，用字串即可，必須和策略裡宣告的一致。寫了一個沒配置過的 `reason`，執行時會拋錯。同一個 `reason` 只能配一條策略。

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'ip-abuse',
      reason: 'logout-miss',
      limit: 5,
      window: '1 hour',
      blockFor: '6 hours',
    },
  ],
});
```

```typescript
// src/routers/auth.router.ts
import { Router } from '@aomex/web';
import { abuse } from '@/services/abuse.service';

export const router = new Router();

router.post('/logout', {
  action: async (ctx) => {
    const token = ctx.request.headers['authorization'];
    const hit = await deleteLoginToken(token);
    if (!hit) { // [!code focus:3]
      await abuse.ipAbuse(ctx.request.ip, 'logout-miss');
    }
    ctx.send(204);
  },
});
```

把上面的 `deleteLoginToken` 換成你專案裡真正刪登入態的函式。同一 IP 連續 5 次「token 對不上仍走退出」之後，第 6 次請求應因封禁得到 403。上報當次仍返回你原來的 204。

`reason` 多了之後，可以用 TypeScript `enum` 收攏，避免魔法字串散落。策略和 `ipAbuse` 都傳列舉成員；沒配過的成員、以及隨手寫的 `'logout-miss'`，會被型別攔住。

```typescript
enum IpAbuseReason {
  LogoutMiss = 'logout-miss',
  TokenProbe = 'token-probe',
}

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'ip-abuse',
      reason: IpAbuseReason.LogoutMiss,
      limit: 5,
      window: '1 hour',
      blockFor: '6 hours',
    },
  ],
});

await abuse.ipAbuse(ctx.request.ip, IpAbuseReason.LogoutMiss);
```

數字列舉也可以。寫入前會先收成字串，所以 `1` 和 `'1'` 會進同一個桶。

## 業務上報：賬號維度（user-abuse）

刷優惠、撞庫之後的「這個使用者很可疑」，應按使用者計。用 `user-abuse`。滿額後只調用 `onBanUser`，由你改庫、踢掉登入態。

| 欄位 | 必填 | 做什麼 |
| --- | --- | --- |
| `strategy` | 是 | 固定寫 `'user-abuse'` |
| `reason` | 是 | 與 `userAbuse` 的第二參對應 |
| `limit` / `window` | 是 | 與其它策略相同 |
| `banFor` | 否 | 建議封禁多久，經回撥傳出；包內不執行封號 |

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'user-abuse',
      reason: 'order-probe',
      limit: 10,
      window: '1 day',
      banFor: '7 days',
    },
  ],
  onBanUser: async (id, reason, detail) => { // [!code focus:7]
    await banUserInDatabase({
      userId: Number(id),
      reason,
      bannedUntil: new Date(Date.now() + (detail.banFor ?? 0)),
    });
  },
});
```

把 `banUserInDatabase` 換成你自己的寫庫函式。`detail` 裡有 `count`、`limit`，以及換成毫秒後的 `banFor`（策略沒配則為 `undefined`）。

在業務路由裡上報：

```typescript
await abuse.userAbuse(userId, 'order-probe');
```

`userId` 可以是字串或數字。同一使用者、同一 `reason`，在視窗內只會成功觸發一次 `onBanUser`。若回撥拋錯，這次不算封成功，視窗內允許再觸發，方便你重試寫庫。

用 `enum` 時，策略、`userAbuse`、`onBanUser` 的 `reason` 都會收成你宣告過的成員。

配了 `user-abuse` 卻忘了 `onBanUser`，程序建立服務時就會拋錯。只在回撥裡打日誌、不寫庫，使用者看起來「沒被封」。`userAbuse` 傳入未配置的 `reason` 會在執行時拋錯。

## `.web()` 的選項

`abuse.web()` 可以不傳引數。需要放行探活、或改掉預設 403 時，再傳入物件。

### bypass

返回 `true` 時，這一次請求跳過封禁檢查，也不做蜜罐 / 錯誤碼累計。可以同步返回，也可以返回 Promise。不傳時誰也不跳過。

```typescript
abuse.web({
  bypass: (ctx) => {
    return ctx.request.pathname === '/health'; // [!code highlight]
  },
});
```

把這層重新掛回 `src/web.ts` 的 `mount`。某個 IP 已被封之後，訪問 `/health` 仍應成功；訪問其它路徑仍是 403。

健康檢查沒放行，探活 IP 被 404 累計封掉。`bypass` 寫得太寬，濫用防護等於沒掛。

### blockedError

IP 已被封時丟擲的錯誤，用來改狀態碼和響應內容。不傳時拋 **403**。

你希望和限速一樣讓客戶端按「稍後再試」處理時，改成 429。需要自定義 JSON 時，傳入 `HttpError`。

```typescript
import { HttpError } from '@aomex/web';

mount: [
  abuse.web({
    blockedError: new HttpError(429, 'blocked', { code: 'ABUSE_BLOCKED' }), // [!code highlight]
  }),
  routers('./src/routers'),
],
```

被封 IP 再訪問時，狀態碼應變成 429，而不是 403。若全站掛了 [錯誤格式](/zh-TW/web/errors)，最終 JSON 形狀仍由那一層決定。

## 手動封禁、解封、查詢

運維要臨時封某個 IP，不必等策略撞線。三個方法都在同一個 `abuse` 例項上：

| 方法 | 做什麼 |
| --- | --- |
| `blockIP(ip, duration)` | 手動封禁。尚未封禁時寫入並觸發 `onBlockIP`；已經封禁則跳過 |
| `unblockIP(ip)` | 解除封禁 |
| `isIPBlocked(ip)` | 查詢是否仍在封禁中，返回 `true` / `false` |

`duration` 同樣是 `'1 day'` 或毫秒數，必須為正。

```typescript
await abuse.blockIP('203.0.113.8', '1 day');

const blocked = await abuse.isIPBlocked('203.0.113.8');
if (blocked) {
  await abuse.unblockIP('203.0.113.8');
}
```

你可以在管理端路由裡呼叫這些方法。手動封禁後，該 IP 訪問業務介面應 403；`unblockIP` 之後應恢復。對已經封禁的 IP 再 `blockIP`，剩餘時間不會被重新整理。

```typescript
router.post('/admin/abuse/block', {
  action: async (ctx) => {
    await abuse.blockIP('203.0.113.8', '1 day'); // [!code highlight]
    const blocked = await abuse.isIPBlocked('203.0.113.8');
    ctx.send({ blocked });
  },
});
```

生產環境請給管理端路由加上管理員鑑權，見 [身份認證](/zh-TW/web/auth/)。

濫用封禁偏「抓到了就關一陣」；全站軟限制仍看 [請求限速](/zh-TW/web/security/rate-limit)。兩者可以同時掛：限速靠前擋毛刺，濫用按策略累計後再封。真實 IP 見 [proxyIP](/zh-TW/web/#proxyip)。
