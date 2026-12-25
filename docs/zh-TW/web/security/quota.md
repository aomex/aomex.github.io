---
outline: deep
---

# 時段業務額度

「每個使用者每天發 10 條簡訊」「試用賬號 1 小時內只能調 API 100 次」——按**業務鍵**在一段時間內扣額度，滿了等到窗 / 日曆桶過期再放開。這和按 IP 卡 QPS 的 [請求限速](/zh-TW/web/security/rate-limit)、登入撞庫冷卻的 [嘗試次數限制](/zh-TW/web/security/attempt-limit) 不是同一層。

`@aomex/quota` 只管計數（落在共享 [`Caching`](/zh-TW/core/cache)），**不負責**真正發信或調下游。流程是：先 `consume` → 再做業務；業務失敗用返回的 `refund()` 退回這一筆。要展示剩餘額度用只讀的 `usage`，別拿它當閘門。

```bash
pnpm add @aomex/quota
```

## 組合根建一份例項

在服務層建立一次。`store`、`limit`、`window` 都必填。

相對視窗：首次 `consume` 起算，窗內**不**續期，到期整窗清零——適合「從第一次呼叫起算 N 分鐘」：

```typescript
// src/services/sms-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

// [!code focus:5]
export const smsQuota = new Quota({
  store: cache,
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

`limit` 是視窗內允許的消耗總量（正整數）。`window.duration` 接受 [`DurationInput`](/zh-TW/core/cache#時長-durationinput)；毫秒小數會**向上取整**。

## 發簡訊：consume → 業務 → 失敗 refund

鍵由**你**規範化後傳入（使用者 ID、手機號等），空串會拋錯。預設一次扣 1；不夠整次拒絕、**不**部分扣。

```typescript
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
    // [!code focus:18]
    const gate = await smsQuota.consume(ctx.body.phone);
    if (!gate.allowed) {
      // retryAfter：当前窗 / 桶剩余毫秒
      ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: '今日发送次数已用完',
      });
    }

    try {
      await sendSms(ctx.body.phone, ctx.body.text);
    } catch (err) {
      await gate.refund(); // 同一笔再调一次是空操作
      throw err;
    }

    ctx.send({ remaining: gate.remaining });
  },
});
```

語義要點：

- `allowed: false` 帶 `retryAfter`——不要再打下游。
- `allowed: true` 時已扣額；`remaining` / `count` 含本次。
- `refund()` 只退**這一筆**憑證：不刪鍵、不續期；窗 / 日曆桶已經換過時也不改當前計數。成功路徑**不必**調 refund。

一次扣多份（例如「一次介面扣 3 個積分」）傳第二引數；須為正整數且 `<= limit`，否則拋錯：

```typescript
const gate = await smsQuota.consume(userId, 3);
```

## 按自然日 / 整點小時：calendar

要和時區日曆對齊（「上海時區每天 0 點換桶」）用 `mode: 'calendar'`：

| `unit` | 行為                                   |
| ------ | -------------------------------------- |
| `day`  | 該時區自然日 0:00 分桶，次日 0:00 換桶 |
| `hour` | 該時區當前整點小時分桶，下一整點換桶   |

```typescript
export const dailyApiQuota = new Quota({
  store: cache,
  limit: 1000,
  window: {
    // [!code focus:4]
    mode: 'calendar',
    unit: 'day',
    timeZone: 'Asia/Shanghai',
  },
});
```

`timeZone` 省略時固定為**構造瞬間**的執行環境時區（`Temporal.Now.timeZoneId()` / `TZ`）。換環境部署時顯式傳 IANA 名更穩。非法時區構造會拋錯。

日曆模式下快取鍵按主體 + unit + timeZone 固定，當前桶寫在雜湊欄位裡——跨日不換鍵，額度到點自動切桶。

## 展示剩餘：usage（只讀）

查當前窗 / 當前日曆桶已經用了多少、還剩多少、多久清零——**不扣額**。適合儀表盤、「今日還可發 N 條」這類展示；**不能**代替 `consume` 做閘門，也不要「先 `usage` 再決定是否 `consume`」（併發會穿）。

```typescript
router.get('/sms/quota', {
  action: async (ctx) => {
    // [!code focus:6]
    const view = await smsQuota.usage(ctx.auth.user.phone);
    ctx.send({
      count: view.count,
      remaining: view.remaining,
      resetAfter: view.resetAfter,
    });
  },
});
```

返回欄位：

| 欄位         | 含義                                                                   |
| ------------ | ---------------------------------------------------------------------- |
| `count`      | 當前窗 / 當前日曆桶內已消耗次數                                        |
| `remaining`  | 剩餘可消耗（`limit - count`，下限 0）                                  |
| `resetAfter` | 預計清零前的剩餘毫秒；相對窗尚未開窗時為 **0**；日曆窗為當前桶剩餘時長 |

不含 `allowed`——要不要放行只看 `consume` 的結果。

## 管理端清零：reset

清掉該鍵當前窗 / 當前日曆桶的計數（客服解鎖、運營補發額度）：

```typescript
await dailyApiQuota.reset(userId);
```

`reset` 不管歷史窗；只動「現在」這一桶。

## 構造選項

### store

計數落在這份 [`Caching`](/zh-TW/core/cache)。多程序 / 多副本必須共享同一後端（常見 Redis），否則額度只在本機生效。

### limit

視窗內允許的消耗上限（按 `amount` 累加）。須為正整數。

### window

| `mode`     | 什麼時候用                         |
| ---------- | ---------------------------------- |
| `relative` | 從首次消耗起算固定時長，窗內不續期 |
| `calendar` | 對齊時區自然日 / 整點小時          |

### keyPrefix

快取鍵字首片段，預設 **`quota`**。同一 `Caching` 上多套互不相關的額度業務時換成自己的字首。

```typescript
new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

## 和限流、嘗試次數怎麼分工

| 場景                             | 用什麼                                       |
| -------------------------------- | -------------------------------------------- |
| 介面被刷、按 IP / API Key 卡 QPS | [請求限速](/zh-TW/web/security/rate-limit)        |
| 同一賬號密碼試錯、撞線冷卻       | [嘗試次數限制](/zh-TW/web/security/attempt-limit) |
| 業務時段額度（日發信、試用積分） | **本頁** `Quota`                             |

三者都依賴共享 `Caching`；鍵空間不同，可掛同一例項。

## 下一步

- [嘗試次數限制](/zh-TW/web/security/attempt-limit)
- [請求限速](/zh-TW/web/security/rate-limit)
- [快取](/zh-TW/core/cache)（`atomic` 雜湊欄位）
- [統一入口 Auth](/zh-TW/web/auth/)
