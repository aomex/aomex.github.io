---
outline: deep
---

# 嘗試次數限制

登入輸錯密碼、換綁前校驗舊口令這類場景：需要「視窗內只許試幾次，撞線後再冷卻一段時間」，並按**業務鍵**（郵箱、使用者 ID、`user:1:ip:…`）計數——不是按 HTTP 請求刷介面的 [請求限速](/zh-TW/plugins/rate-limit)。

`@aomex/attempt-limit` 只管額度與冷卻（落在共享 [`Caching`](/zh-TW/core/cache)），**不負責**驗密碼本身。流程是：驗憑證前 `consume` → 比對 → 成功再 `clear`。

```bash
pnpm add @aomex/attempt-limit
```

## 組合根建一份例項

在服務層建立一次。`store`、`limit`、`window`、`lockout` 都必填——沒有「先能跑的預設額度」。

```typescript
// src/services/login-attempts.service.ts
import { AttemptLimit } from '@aomex/attempt-limit';
import { cache } from '@/cache';

export const loginAttempts = new AttemptLimit({
  // [!code focus:6]
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

`limit` 是視窗內允許的 **`consume` 次數**（正整數）。`window.duration` / `lockout` 接受 [`DurationInput`](/zh-TW/core/cache#時長-durationinput)；內部會把毫秒小數**向上取整**（原子過期只要正整數）。

## 登入：consume → 驗密 → clear

鍵由**你**規範化後傳入（郵箱大小寫、手機號區號等），空串會拋錯。先 `consume`：允許才比對密碼；成功必須 `clear`，否則最後一次消耗寫上的 lockout 會一直擋著。

```typescript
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
    // [!code focus:18]
    const gate = await loginAttempts.consume(ctx.body.email);
    if (!gate.allowed) {
      // retryAfter：建议等待的毫秒数（lockout 剩余）
      ctx.throw(429, {
        code: 'LOGIN_LOCKED',
        message: '尝试过多，请稍后再试',
      });
    }

    const ok = await verifyPassword(ctx.body.email, ctx.body.password);
    if (!ok) {
      // 额度已在 consume 扣过；对外别暴露 remaining，防探测
      ctx.throw(401, { code: 'BAD_CREDENTIALS', message: '账号或密码错误' });
    }

    await loginAttempts.clear(ctx.body.email);
    ctx.send({ ok: true });
  },
});
```

語義要點：

- 已在 lockout，或併發把次數耗穿：`allowed: false`，帶 `retryAfter`——此時**不要**再比對密碼。
- `count === limit` 的那一次消耗仍 `allowed: true`（允許本輪比對），同時寫入 lockout；比對成功就要 `clear`，失敗則冷卻生效。
- 失敗路徑**不必**再調什麼「記失敗」——額度在 `consume` 時已經扣過。

## 只讀探測：check

`check(key)` 不寫快取：看是否還能試、剩餘次數或冷卻剩餘。給服務端日誌 / 受信管理端用；**別**把 `remaining` 原樣回給匿名客戶端，也**不能**代替 `consume` 當閘門。

```typescript
const snapshot = await loginAttempts.check(email);
if (!snapshot.allowed) {
  logger.info({ email, retryAfter: snapshot.retryAfter }, 'login locked');
}
```

## 構造選項

### store

挑戰計數與 lockout 都落在這份 [`Caching`](/zh-TW/core/cache)。多程序 / 多副本必須共享同一後端（常見 Redis），否則額度只在本機生效。和 Session / Abuse / 限流用同一例項即可。

### limit

視窗內允許的消耗次數上限；達到後進入 `lockout`。須為正整數。

### window

消耗計數視窗：

| `mode` | 行為 |
| --- | --- |
| `fixed` | 首次 `consume` 開窗，窗內累加，到期整窗清零（中途消耗**不**續期） |
| `sliding` | 每次 `consume` 都把過期撥回 `duration` |

```typescript
new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'sliding', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

登入口令更常見 `fixed`（15 分鐘內 5 次）；需要「只要還在試就一直順延視窗」再用 `sliding`。

### lockout

撞線後的封禁時長，與計數窗**分開**。寫上 lockout 後，在冷卻結束前 `consume` / `check` 都會拒絕。

### keyPrefix

快取鍵字首片段，預設 **`attempt-limit`**。同一 `Caching` 上要跑多套互不相關的嘗試業務（登入 vs 支付 PIN）時換成自己的字首。

```typescript
new AttemptLimit({
  store: cache,
  limit: 3,
  window: { mode: 'fixed', duration: '10m' },
  lockout: '1h',
  keyPrefix: 'pay-pin-attempts', // [!code highlight]
});
```

### onLock

**首次**寫入 lockout 時觸發（併發下只有搶到鍵的一方會調）。次數與封禁已經提交；回撥拋錯**不會**改變 `consume` 的返回值。適合打審計日誌、告警，別在這裡再改閘門邏輯。

```typescript
new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
  onLock: async (key, detail) => { // [!code focus:4]
    logger.warn({ key, count: detail.count, lockoutMs: detail.lockoutMs }, 'account locked');
  },
});
```

## 和限流、OTP 怎麼分工

| 場景 | 用什麼 |
| --- | --- |
| 介面被刷、按 IP / API Key 卡 QPS | [請求限速](/zh-TW/plugins/rate-limit) |
| 同一賬號密碼試錯、撞線冷卻 | **本頁** `AttemptLimit` |
| 簡訊 / 郵件驗證碼挑戰 | [一次性驗證碼挑戰](/zh-TW/plugins/otp-challenge) |

三者都依賴共享 `Caching`；鍵空間不同，可掛同一例項。

## 下一步

- [請求限速](/zh-TW/plugins/rate-limit)
- [一次性驗證碼挑戰](/zh-TW/plugins/otp-challenge)
- [快取](/zh-TW/core/cache)
- [統一入口 Auth](/zh-TW/plugins/auth)
