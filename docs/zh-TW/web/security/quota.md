---
outline: deep
---

# 時段業務額度

「每個使用者每天最多發 10 條簡訊」「試用賬號 1 小時內只能調 100 次業務介面」——按業務鍵在一段時間內扣額度，用完就等到這一窗或這一天過完再放開。按 IP 卡請求頻率見 [請求限速](/zh-TW/web/security/rate-limit)，登入輸錯後冷卻見 [嘗試次數限制](/zh-TW/web/security/attempt-limit)。

`@aomex/quota` 只負責計數，資料落在共享的 [`Caching`](/zh-TW/core/cache) 上。它不負責真正發簡訊或呼叫下游。流程是：先 `consume` 扣額 → 再做業務；業務失敗時用返回值上的 `refund()` 把這一筆退回去。要在頁面上展示「今天還剩幾次」，用只讀的 `usage`，不要拿它當閘門。

組合根裡還沒有 `cache` 時，先按 [快取](/zh-TW/core/cache) 建好 `src/services/cache.service.ts`。時長可寫 `'1h'`、`'1 hour'` 或毫秒數，見 [快取：時長 DurationInput](/zh-TW/core/cache#時長-durationinput)。登入後才能發簡訊的話，先接好 [身份認證](/zh-TW/web/auth/)。本頁 demo 為了先跑通，用手機號本身當業務鍵。HTTP 服務還沒跑起來時，先看 [Web 應用入口](/zh-TW/web/)。

## 裝包

在專案根目錄執行：

```bash
pnpm add @aomex/quota
```

若還沒有快取包：

```bash
pnpm add @aomex/cache
```

## 在服務層建一份例項

`store`、`limit`、`window` 都必填。在 `src/services/` 下新建 `sms-quota.service.ts`。

先用相對視窗：從該鍵第一次 `consume` 起算，窗內再消耗不會把視窗往後延，到期整窗清零。適合「從第一次呼叫起算 N 分鐘 / 小時」：

```typescript
// src/services/sms-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

export const smsQuota = new Quota({ // [!code focus:5]
  store: cache,
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

`limit: 10` 表示這一窗裡最多消耗 10。全站發簡訊共用這一份例項即可。

## 發簡訊：先 consume，失敗再 refund

鍵由你規範化後傳入（使用者 ID、手機號等）。空字串會拋錯。預設一次扣 1；額度不夠時整次拒絕，不會只扣一部分。

新建 `src/routers/sms.router.ts`。`sendSms` 代表你自己的簡訊通道，請換成真實實現：

```typescript
// src/routers/sms.router.ts
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { smsQuota } from '@/services/sms-quota.service';
import { sendSms } from '@/services/sms.service';

export const router = new Router();

router.post('/sms/send', {
  mount: [
    body({
      phone: rule.string(),
      text: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const phone = ctx.body.phone.trim();
    const gate = await smsQuota.consume(phone); // [!code focus:17]
    if (!gate.allowed) {
      // retryAfter：當前窗還要再等多久，單位毫秒
      return ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: '傳送次數已用完',
      });
    }

    try {
      await sendSms(phone, ctx.body.text);
    } catch (err) {
      await gate.refund();
      throw err;
    }

    ctx.send({ remaining: gate.remaining });
  },
});
```

啟動後，用同一個手機號連續呼叫 `/sms/send`：

1. 前 10 次應成功，響應裡的 `remaining` 從 9 降到 0
2. 第 11 次應得到 **429**
3. 若某一次 `sendSms` 拋錯，這一筆應被退回；隨後再發，不應白白少一次

`consume` 成功時返回：

| 欄位 | 含義 |
| --- | --- |
| `allowed: true` | 已經扣額，可以做業務 |
| `remaining` | 扣掉本次之後還剩多少 |
| `count` | 已經消耗多少（含本次） |
| `refund` | 退回這一筆的函式 |

失敗時返回 `{ allowed: false, retryAfter }`。這時不要再打下游。

`refund()` 只退這一筆憑證：不會把整個鍵刪掉，也不會把視窗重新開始計時。視窗已經換過之後再退，當前計數也不會被改亂。同一張憑證再調一次 `refund()`，什麼都不做。成功路徑不必呼叫 `refund`。

不要先呼叫 `usage` 看還剩幾次，再決定要不要 `consume`。兩個請求併發時都會看到「還剩 1」，然後一起去做業務。閘門只看 `consume` 的返回值。

## 一次扣多份

預設 `consume(key)` 扣 1。一次介面要扣 3 個積分時，傳第二個引數 `amount`。它必須是正整數，並且不能大於 `limit`，否則拋錯。剩餘額度不夠扣這麼多時，整次拒絕、一點都不扣。

```typescript
const gate = await smsQuota.consume(userId, 3);
if (!gate.allowed) {
  return ctx.throw(429, {
    code: 'POINTS_QUOTA',
    message: '積分不足',
  });
}
```

若 `limit` 是 10、當前已用 8，再 `consume(userId, 3)` 會得到 `allowed: false`，已用次數仍是 8。

## 按自然日或整點小時：calendar

要和時區日曆對齊（例如「上海時區每天 0 點換新額度」）時，把 `window.mode` 改成 `'calendar'`。

| 欄位 | 做什麼 |
| --- | --- |
| `unit: 'day'` | 該時區自然日 0:00 分桶，次日 0:00 換新額度 |
| `unit: 'hour'` | 該時區當前整點小時分桶，下一整點換新額度 |
| `timeZone` | IANA 時區名，例如 `'Asia/Shanghai'`。省略則固定為建立這份 Quota 時程序所在的時區 |

```typescript
// src/services/daily-api-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

export const dailyApiQuota = new Quota({
  store: cache,
  limit: 1000,
  window: { // [!code focus:5]
    mode: 'calendar',
    unit: 'day',
    timeZone: 'Asia/Shanghai',
  },
});
```

部署到不同機器時，請顯式寫出 `timeZone`，不要依賴伺服器系統時區。時區名寫錯（例如 `'Shanghai'`）時，建立例項就會拋錯。

按小時限額把 `unit` 換成 `'hour'` 即可。日曆模式到點自動換新額度，你不必自己寫定時清零。

## 展示剩餘：usage

只讀檢視當前窗（或當前日曆日 / 小時）已經用了多少、還剩多少、多久後清零。不扣額。設定頁展示「今日還可發 N 條」、管理端檢視用量時用它。不能代替 `consume`。

GET 用 query 收手機號。無論從哪讀入，呼叫方式都是 `await smsQuota.usage(phone)`。把下面這條加進 `src/routers/sms.router.ts`：

```typescript
// src/routers/sms.router.ts
import { query, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { smsQuota } from '@/services/sms-quota.service';

export const router = new Router();

router.get('/sms/quota', {
  mount: [
    query({
      phone: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const view = await smsQuota.usage(ctx.query.phone.trim()); // [!code focus:6]
    ctx.send({
      count: view.count,
      remaining: view.remaining,
      resetAfter: view.resetAfter,
    });
  },
});
```

返回欄位：

| 欄位 | 含義 |
| --- | --- |
| `count` | 當前窗 / 當前日曆桶內已經消耗的次數 |
| `remaining` | 剩餘可消耗次數（`limit - count`，最少為 0） |
| `resetAfter` | 預計清零前還剩多少毫秒。相對窗尚未有人 consume 過時為 `0`；日曆窗則是當前桶還剩多久 |

返回值裡沒有 `allowed`。要不要放行，只看 `consume`。

先 `consume` 一次再調 `usage`，`count` 應至少為 1，`remaining` 應等於 `limit - count`。相對窗從未開過時，`count` 為 0、`resetAfter` 為 0。

也可以直接把 `usage` 的返回值整份 `ctx.send(view)`：

```typescript
router.get('/sms/quota', {
  mount: [
    query({
      phone: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const view = await smsQuota.usage(ctx.query.phone.trim()); // [!code highlight]
    ctx.send(view);
  },
});
```

## 管理端清零：reset

清掉該鍵當前這一窗（或當前日曆桶）的計數。用於客服解鎖、運營補發額度。

```typescript
await dailyApiQuota.reset(userId);
```

`reset` 之後立刻 `usage`，`count` 應為 0，`remaining` 應回到 `limit`。它不管已經過去的歷史窗。鍵為空會拋錯。

管理端路由示例：

```typescript
router.post('/admin/quota/reset', {
  mount: [
    body({
      userId: rule.string(),
    }),
  ],
  action: async (ctx) => {
    await dailyApiQuota.reset(ctx.body.userId); // [!code highlight]
    const view = await dailyApiQuota.usage(ctx.body.userId);
    ctx.send(view);
  },
});
```

清零後 `view.remaining` 應等於當初配置的 `limit`。生產環境請給這條路由加上管理員鑑權，見 [身份認證](/zh-TW/web/auth/)。

## store

額度計數存在哪。必須是一份 [`Caching`](/zh-TW/core/cache)。

```typescript
export const smsQuota = new Quota({
  store: cache, // [!code highlight]
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

多程序、多副本必須共享同一後端（常見 Redis），否則每個程序各有一份「每天 10 條」，總額度會被放大。和限速、驗證碼用同一例項即可。

## limit

視窗內允許消耗的總量。`consume` 按 `amount` 累加，預設每次加 1。必須是正整數。

```typescript
export const smsQuota = new Quota({
  store: cache,
  limit: 20, // [!code highlight]
  window: { mode: 'relative', duration: '1h' },
});
```

寫成 0、小數或負數時，建立例項會拋錯。`limit` 小於業務一次要扣的 `amount` 時，帶 `amount` 的 `consume` 會直接拋錯，而不是返回 `allowed: false`。

## window

額度在什麼時間範圍內累計、何時清零。

| `mode` | 什麼時候用 |
| --- | --- |
| `relative` | 從該鍵第一次消耗起算一段固定時長，窗內不續期 |
| `calendar` | 對齊某個時區的自然日或整點小時 |

相對視窗必填 `duration`：

```typescript
export const trialQuota = new Quota({
  store: cache,
  limit: 100,
  window: { mode: 'relative', duration: '1 hour' }, // [!code highlight]
});
```

日曆視窗必填 `unit`，`timeZone` 建議顯式寫上，見上一節日曆 demo。

`mode` 寫錯、相對窗時長不是正數、日曆 `unit` 不是 `'hour'` / `'day'`，建立時都會失敗。產品說「每天 10 條」卻配了 `relative` + `'1h'`，使用者一小時後又能再發 10 條，和「自然日」不是一回事。

## keyPrefix

快取裡用來區分不同業務額度的字首。預設 `quota`。

同一份 `Caching` 上同時跑「簡訊日額度」和「試用 API 額度」時，各用各的字首：

```typescript
export const trialApiQuota = new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

改字首等於換了一套資料：舊字首下尚未清零的用量，新例項讀不到。上線改名要當遷移做，或等舊視窗自然結束。

## 和限速、嘗試次數怎麼分工

| 場景 | 用什麼 |
| --- | --- |
| 介面被刷、按 IP / API Key 卡請求次數 | [請求限速](/zh-TW/web/security/rate-limit) |
| 同一賬號密碼試錯、撞線冷卻 | [嘗試次數限制](/zh-TW/web/security/attempt-limit) |
| 業務時段額度（日發信、試用積分） | 本頁 `Quota` |

三者都依賴共享 `Caching`，可以掛同一例項。發簡訊介面常常：HTTP 限速擋刷介面，Quota 擋「這個手機號今天發太多」，驗證碼挑戰見 [一次性驗證碼挑戰](/zh-TW/web/security/otp-challenge)。
