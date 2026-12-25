---
outline: deep
---

# 嘗試次數限制

登入時密碼輸錯、換綁前校驗舊口令：你希望一段時間裡只許試幾次，次數用完後再冷卻一會兒。計數按業務鍵走：郵箱、使用者 ID，或你自己拼的 `user:1`。按 IP / API Key 卡請求頻率，見 [請求限速](/zh-TW/web/security/rate-limit)。

`@aomex/attempt-limit` 只負責額度和冷卻，資料落在共享的 [`Caching`](/zh-TW/core/cache) 上。它不負責核對密碼對不對。正確順序必須是：**先 `consume` 扣一次額度 → 再比對密碼 → 成功後 `clear`**。不要先核對密碼，再按成敗決定要不要 `consume`。

組合根裡還沒有 `cache` 時，先按 [快取](/zh-TW/core/cache) 建好 `src/services/cache.service.ts`。時長可以寫 `'15m'`、`'30 minutes'` 或毫秒數，見 [快取：時長 DurationInput](/zh-TW/core/cache#時長-durationinput)。HTTP 服務還沒跑起來時，先看 [Web 應用入口](/zh-TW/web/)。

## 裝包

在專案根目錄執行：

```bash
pnpm add @aomex/attempt-limit
```

若還沒有快取包：

```bash
pnpm add @aomex/cache
```

## 在服務層建一份例項

`store`、`limit`、`window`、`lockout` 都必填，沒有「先能跑的預設額度」。在 `src/services/` 下新建 `login-attempts.service.ts`：

```typescript
// src/services/login-attempts.service.ts
import { AttemptLimit } from '@aomex/attempt-limit';
import { cache } from '@/services/cache.service';

export const loginAttempts = new AttemptLimit({ // [!code focus:6]
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

- `limit: 5`：這個窗口裡最多 `consume` 5 次
- `window`：這 5 次從什麼時候開始算、怎麼過期
- `lockout: '30m'`：第 5 次扣完後，冷卻 30 分鐘；冷卻期間再 `consume` 會直接拒絕

全站登入共用這一份 `loginAttempts` 即可，不要在每個路由檔案裡再 `new` 一次。

## 登入：先 consume，再驗密，成功後 clear

開啟或新建 `src/routers/auth.router.ts`。下面用 `verifyPassword` 代表你自己的驗密函式——請換成專案裡真實的使用者服務。鍵由你規範化後再傳入：郵箱建議先轉小寫、去掉首尾空格；空字串會拋錯。

```typescript
// src/routers/auth.router.ts
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { loginAttempts } from '@/services/login-attempts.service';
import { verifyPassword } from '@/services/user.service';

export const router = new Router();

router.post('/auth/login', {
  mount: [
    body({
      email: rule.email(),
      password: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const email = ctx.body.email.trim().toLowerCase();
    const gate = await loginAttempts.consume(email); // [!code focus:17]
    if (!gate.allowed) {
      // retryAfter：建議再等待的毫秒數（冷卻剩餘時間）
      return ctx.throw(429, {
        code: 'LOGIN_LOCKED',
        message: '嘗試過多，請稍後再試',
      });
    }

    const ok = await verifyPassword(email, ctx.body.password);
    if (!ok) {
      // 額度已在 consume 時扣過；對外不要返回 remaining，避免被試探出還剩幾次
      return ctx.throw(401, { code: 'BAD_CREDENTIALS', message: '賬號或密碼錯誤' });
    }

    await loginAttempts.clear(email);
    ctx.send({ ok: true });
  },
});
```

啟動應用後，用同一個郵箱連續提交錯誤密碼：

1. 前幾次應得到 **401**（賬號或密碼錯誤）
2. 第 5 次錯誤之後，再提交應得到 **429**
3. 冷卻期間即使改對密碼，也應繼續 **429**，直到 `lockout` 結束
4. 在次數還沒用完時輸入正確密碼，應登入成功；成功後再故意輸錯，額度應重新從滿額算起（因為成功時呼叫了 `clear`）

`consume` 的返回值這樣讀：

| 欄位 | 何時出現 | 含義 |
| --- | --- | --- |
| `allowed` | 總是有 | `true` 才能繼續比對密碼；`false` 時直接拒絕，不要再驗密 |
| `remaining` | 僅 `allowed: true` | 扣掉本次之後還剩幾次 |
| `count` | 僅 `allowed: true` | 已經消耗的次數（含本次） |
| `retryAfter` | 僅 `allowed: false` | 建議等待的毫秒數 |

已經在冷卻中，或併發把次數耗穿：`allowed: false`。這時不要再比對密碼。`count === limit` 的那一次消耗仍然 `allowed: true`（允許本輪比對），同時寫入冷卻。比對成功必須 `clear`，否則冷卻會繼續擋住後續登入；比對失敗則冷卻生效。失敗路徑不必再調一個「記失敗」的方法——額度在 `consume` 時已經扣過。`clear` 除了登入成功，也可以用於改密成功、管理端解鎖、OAuth 登入成功等，把該鍵的次數和冷卻一起清掉。

memory 介面卡重啟即清空。多程序時必須共享同一份後端，否則換一臺機器又能試滿 5 次。

若先驗密碼再 `consume`，攻擊者可以並行打出遠超 `limit` 的猜測。務必先扣額度。冷卻中的 429 響應裡，不要把 `retryAfter` 以外的內部計數細節返回給瀏覽器。

## store

次數和冷卻存在哪。必須是一份 [`Caching`](/zh-TW/core/cache)。傳入組合根那份 `cache`。

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache, // [!code highlight]
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

Session、限速、濫用防護用同一例項即可。不同業務各自有自己的鍵空間，不會和它們的資料攪在一起。

## limit

視窗內允許的 `consume` 次數上限。達到後進入 `lockout`。必須是正整數。登入口令常見 5 次；支付密碼、二次驗證可以更嚴，例如 3 次。

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 3, // [!code highlight]
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

寫成 `0`、小數或負數，建立例項時就會拋錯。配得太大（例如 100）擋不住撞庫；配成 1 時，使用者手滑一次就會進入冷卻。

## window

消耗次數在多長時間內累計。物件裡必填 `mode` 和 `duration`。

| `mode` | 行為 | 什麼時候用 |
| --- | --- | --- |
| `fixed` | 第一次 `consume` 時開窗；窗內累加；到期整窗清零。中途再失敗不會把視窗往後延 | 登入口令更常見：15 分鐘內 5 次 |
| `sliding` | 每一次 `consume` 都把過期時間重新撥回 `duration` | 需要「只要還在試，視窗就一直往後順延」 |

`duration` 可寫 `'15m'`、`'15 minutes'` 或毫秒數。必須是正數時長，否則建立時拋錯。

固定視窗（登入更常用）：

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

滑動視窗：

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'sliding', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

`mode` 寫成別的字串，建立時拋錯。把登入視窗配成好幾天，使用者鎖定期會被拉得很長；配成幾秒，攻擊者稍等就能再試一輪。`sliding` 下，攻擊者只要間隔小於視窗就一直消耗，冷卻觸發會更黏。

## lockout

次數撞線之後，額外封禁多久。它和計數窗是分開的兩段時間：15 分鐘內錯滿 5 次，可以再冷卻 30 分鐘。必填，正數時長。冷卻結束前，`consume` 都會返回 `allowed: false`。

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '1h', // [!code highlight]
});
```

`lockout` 寫成 `'0'` 或負數，建立時拋錯。冷卻短於視窗時，視窗還沒過完使用者也可能已經能再試——這不一定錯，但要和產品預期一致。登入成功卻忘了 `clear`，使用者會在冷卻結束前一直 429。

## keyPrefix

快取裡用來區分不同業務嘗試次數的字首。預設 `attempt-limit`。

同一份 `Caching` 上要同時跑「登入試錯」和「支付 PIN 試錯」兩套互不相關的計數時，各用各的字首：

```typescript
export const payPinAttempts = new AttemptLimit({
  store: cache,
  limit: 3,
  window: { mode: 'fixed', duration: '10m' },
  lockout: '1h',
  keyPrefix: 'pay-pin-attempts', // [!code highlight]
});
```

改字首等於換了一套資料：舊字首下尚未過期的次數，新例項讀不到。上線改名時，要麼當遷移處理，要麼等舊冷卻自然結束。

## onLock

第一次寫入冷卻時觸發的回撥。引數是你傳入的業務鍵，以及 `{ count, lockoutMs }`：`count` 是當時的消耗次數，`lockoutMs` 是冷卻時長（毫秒）。不傳時，撞線時什麼額外的事也不做。

打審計日誌、發告警時用它。次數和冷卻在回撥之前已經寫好；回撥裡拋錯不會改變 `consume` 的返回值。不要在回撥裡再決定「這次到底鎖不鎖」。併發時只有成功寫下冷卻的那一方會呼叫。

```typescript
import { logger } from '@/services/logger.service';

export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
  onLock: async (key, detail) => { // [!code focus:6]
    logger.warn(
      { key, count: detail.count, lockoutMs: detail.lockoutMs },
      'account locked',
    );
  },
});
```

連續輸錯觸發冷卻後，日誌裡應出現這條 warn。若回撥裡去調外部告警失敗，使用者側仍應看到 429，而不是 500——請在回撥內部自己接住告警錯誤。

## consume

業務校驗之前先扣一次額度。傳入你規範化後的業務鍵，返回是否允許繼續。登入路由裡已經演示過。支付 PIN 可以複用同一模式，只是換一份例項和鍵：

```typescript
const gate = await payPinAttempts.consume(`user:${userId}`);
if (!gate.allowed) {
  return ctx.throw(429, {
    code: 'PIN_LOCKED',
    message: '嘗試過多，請稍後再試',
  });
}
```

`allowed: true` 才能繼續驗 PIN；次數用盡或還在冷卻時走上面的 429。鍵為空或純空白會拋錯。不要把未規範化的郵箱直接當鍵：`Ada@example.com` 和 `ada@example.com` 會被當成兩個人。

## clear

清掉該鍵當前的消耗計數和冷卻。登入成功後的主路徑必須呼叫；管理端「解鎖這個賬號」也可以直接調。

```typescript
router.post('/admin/users/:id/unlock-login', {
  action: async (ctx) => {
    const email = await loadUserEmail(ctx.params.id);
    await loginAttempts.clear(email.trim().toLowerCase()); // [!code highlight]
    ctx.send({ ok: true });
  },
});
```

解鎖後再用該郵箱登入，不應再立刻 429。`clear` 一個本來就沒有計數的鍵，不會報錯。鍵同樣不能為空。把 `loadUserEmail` 換成你專案裡真正按使用者 ID 取郵箱的函式。

## 和限速、額度、驗證碼怎麼分工

| 場景 | 用什麼 |
| --- | --- |
| 介面被刷、按 IP / API Key 卡請求次數 | [請求限速](/zh-TW/web/security/rate-limit) |
| 同一賬號密碼試錯、撞線冷卻 | 本頁 `AttemptLimit` |
| 業務時段額度（每天發幾條簡訊、試用積分） | [時段業務額度](/zh-TW/web/security/quota) |
| 簡訊 / 郵件驗證碼挑戰 | [一次性驗證碼挑戰](/zh-TW/web/security/otp-challenge) |

它們都依賴共享 `Caching`，可以掛同一例項。登入介面常常同時掛一層較松的 HTTP 限速，再用本頁按賬號冷卻。
