---
outline: deep
---

# 一次性驗證碼挑戰

註冊、找回密碼、換綁手機時，你通常要發一條簡訊或郵件驗證碼：先在服務端登記這次挑戰，再生成驗證碼發出去，最後讓使用者填回來核對。核對成功後，這條驗證碼就不能再用。

`@aomex/otp-challenge` 只管挑戰狀態：登記、冷卻、錯誤次數、以及快取裡儲存的校驗材料。它不負責發信——郵件和簡訊通道由你自己接。資料落在共享的 [`Caching`](/zh-TW/core/cache) 上。快取裡不存驗證碼明文，只存用伺服器金鑰算出來的校驗值；明文驗證碼只在簽發成功時返回一次，給你拿去發信。

組合根裡還沒有 `cache` 時，先按 [快取](/zh-TW/core/cache) 建好。生產多用 Redis，這樣多臺機器共享冷卻和「一條驗證碼只能用一次」。準備一個伺服器側金鑰，下文叫 **pepper**。放到環境變數裡，例如 `.env` 的 `OTP_PEPPER`。不要寫進倉庫，也不要用 `123456` 這種好猜的值。客戶端 IP 來自 `ctx.request.ip`，先配好 [proxyIP](/zh-TW/web/#proxyip)。時長可寫 `'10 minutes'`、`'90s'` 或毫秒數，見 [快取：時長 DurationInput](/zh-TW/core/cache#時長-durationinput)。HTTP 服務還沒跑起來時，先看 [Web 應用入口](/zh-TW/web/)。

## 裝包

在專案根目錄執行：

```bash
pnpm add @aomex/otp-challenge
```

若還沒有快取包：

```bash
pnpm add @aomex/cache
```

## 在服務層建一份例項

在 `src/services/otp.service.ts` 建立一次，全站共用。最小配置只要 **`store` + `pepper`**。其餘選項有預設值，後面再逐項改。

`payload` 必須帶 `action` 欄位，用來區分「註冊」還是「重置密碼」。校驗成功後，你會按傳入的 `action` 拿到收窄後的型別。

```typescript
// src/services/otp.service.ts
import { OtpChallenge } from '@aomex/otp-challenge';
import { cache } from '@/services/cache.service';

type OtpPayload =
  | { action: 'register' }
  | { action: 'reset-password'; userId: number };

export const otp = new OtpChallenge<OtpPayload>({ // [!code focus:4]
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

本地啟動前，確認程序能讀到 `OTP_PEPPER`。腳手架常用 `--env-file-if-exists=.env`；若你直接跑 Node，先在當前 shell 裡匯出該變數。pepper 為空或純空白時，建立例項會拋錯，應用起不來。

預設：挑戰存活 **10 分鐘**，同一郵箱 / 手機號兩次發碼至少間隔 **90 秒**，單次挑戰最多填錯 **5** 次，驗證碼 **6** 位數字。

## 三步走通：create → issue → verify

`create` 登記挑戰。這時還沒有可用驗證碼，得到 `challengeId`。`issue` 為這個投遞目標占住冷卻，生成數字碼。成功才返回明文 `code`（只在這一次拿得到）。`verify` 核對驗證碼和場景。成功後這條挑戰被消費掉，不能再用第二次。

先做「傳送註冊驗證碼」。新建 `src/routers/auth.router.ts`。`sendMail` 換成你自己的發信函式：

```typescript
// src/routers/auth.router.ts
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { otp } from '@/services/otp.service';
import { sendMail } from '@/services/mail.service';

export const router = new Router();

router.post('/auth/register/send-code', {
  mount: [
    body({
      email: rule.email(),
    }),
  ],
  action: async (ctx) => {
    const email = ctx.body.email.trim().toLowerCase();
    const { challengeId } = await otp.create({ // [!code focus:16]
      destination: email,
      ip: ctx.request.ip,
      payload: { action: 'register' },
    });

    const issued = await otp.issue(challengeId);
    if (!issued.ok) {
      // cooling_down / challenge_not_found：對外統一「稍後重試」
      // 倒計時用 issued.cooldown（毫秒）
      return ctx.throw(429, { code: 'OTP_COOLDOWN', message: '請稍後再試' });
    }

    await sendMail(email, issued.code); // 明文驗證碼不要寫進日誌
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

再做「提交驗證碼」：

```typescript
router.post('/auth/register/verify-code', {
  mount: [
    body({
      challengeId: rule.string(),
      code: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const result = await otp.verify(ctx.body.challengeId, { // [!code focus:16]
      code: ctx.body.code,
      expected: {
        action: 'register',
        ip: ctx.request.ip, // 登記時綁了 IP，這裡必須相同
      },
    });

    if (!result.ok) {
      // reason 留給日誌和分支；對外不要逐條返回，避免被試探
      return ctx.throw(400, { code: 'OTP_INVALID', message: '驗證碼無效' });
    }

    // 這時 result.payload.action 的型別已是 'register'
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

把 `registerUser` 換成你的註冊邏輯。本地若還沒接郵件，可以暫時把驗證碼打到僅自己能看的開發日誌裡，不要把明文碼返回給瀏覽器。

建議這樣驗收：

1. `POST /auth/register/send-code` 成功時，JSON 裡有 `challengeId` 和 `cooldown`（預設大約 `90000` 毫秒）
2. 90 秒內對同一郵箱再發一次，應 **429**
3. 用錯誤驗證碼提交，應 **400**
4. 用正確驗證碼提交，應成功；同一 `challengeId` 再提交一次，應失敗（已經用過）
5. 超過預設 10 分鐘再提交，也應失敗

`issue` 失敗時：`reason` 為 `'cooling_down'` 表示還在冷卻；`'challenge_not_found'` 表示挑戰不存在或已過期。兩種失敗都帶 `cooldown` 毫秒數，方便前端做倒計時。

沒有瀏覽器 IP 的場景（佇列、命令列）在 `create` 時顯式傳 `ip: null`。這時 `verify` 的 `expected` 不要帶 `ip`，否則會失敗。

`verify` 的第二個引數：

| 欄位 | 必填 | 做什麼 |
| --- | --- | --- |
| `code` | 是 | 使用者輸入的明文驗證碼，用字串 |
| `expected.action` | 是 | 必須和 `create` 時 `payload.action` 一致 |
| `expected.destination` | 否 | 傳入時必須和登記的投遞目標一致（同一套規範化） |
| `expected.ip` | 否 | 登記了 IP 時必須傳入相同值；漏傳也失敗 |

省略 `destination` 時不做投遞目標比對，但成功結果裡仍有 `result.destination`。

## view

只讀檢視某條挑戰。不簽發、不校驗、不消費。返回值不含驗證碼，也不含快取裡的校驗材料。挑戰不存在或已過期時返回 `null`。

```typescript
router.get('/auth/otp/:challengeId', {
  action: async (ctx) => {
    const view = await otp.view(ctx.params.challengeId); // [!code highlight]
    if (!view) {
      return ctx.throw(404, '挑戰不存在或已過期');
    }
    ctx.send({
      status: view.status,
      destination: view.destination,
      action: view.payload.action,
    });
  },
});
```

`status` 為 `'pending'` 表示已經 `create`、還沒成功 `issue`；`'issued'` 表示已經簽發過可用驗證碼。生產環境不要把這個只讀介面公開給匿名使用者，否則別人可以拿 `challengeId` 探測投遞目標。排障時也可以在服務端直接調 `view`，不必做成公開路由。

## isCoolingDown 與 cooldownRemaining

查詢某個投遞目標是否還在發碼冷卻中，以及還剩多少毫秒。未在冷卻中時，剩餘時間為 `0`。

```typescript
const cooling = await otp.isCoolingDown(email);
const remainMs = await otp.cooldownRemaining(email);
ctx.send({ cooling, remainMs });
```

發碼成功後立刻查詢，`cooling` 應為 `true`，`remainMs` 應接近 `otp.cooldown`。

## cooldown 與 ttl

例項上的 `otp.cooldown`、`otp.ttl` 是解析後的毫秒數。你傳入 `'90s'` 時，這裡讀到的是 `90000`。假髮送、前端倒計時可以直接用這兩個數字。

```typescript
ctx.send({
  cooldown: otp.cooldown,
  ttl: otp.ttl,
});
```

## touchCooldown

不簽發驗證碼，只給這個投遞目標寫入冷卻。風控判定「今天不能再發」、或測試環境跳過真實簡訊時使用，避免介面被刷。已經在冷卻中再呼叫，不會把冷卻時間重新加長，只返回當前剩餘毫秒。

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

假成功路徑如果既不 `issue` 也不 `touchCooldown`，攻擊者可以不停打發送介面。`touchCooldown` 不會清掉已有的填錯次數。

## delete

刪掉這條挑戰和它的填錯計數。不會解除該投遞目標的冷卻。使用者取消流程、或你確認這條挑戰作廢時呼叫。

```typescript
await otp.delete(challengeId);
const view = await otp.view(challengeId);
// view 應為 null；同一郵箱若剛發過碼，仍可能處於冷卻中
```

## store

挑戰、填錯次數、發碼冷卻都存在這份 [`Caching`](/zh-TW/core/cache) 上。傳入組合根那份 `cache`。多程序必須共享同一後端，否則 A 機器發的碼 B 機器驗不過，冷卻也只在本機生效。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

本地單測可以用 memory。生產仍用 memory、卻按「全叢集冷卻」去排障，會以為限流壞了。

## pepper

伺服器側金鑰。快取洩露但 pepper 沒洩露時，攻擊者很難離線窮舉短驗證碼。從環境變數或金鑰管理注入。`issue` 始終用當前這把 pepper 寫入新的校驗值。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

不要把 pepper 寫死在倉庫裡。輪換金鑰時，不要只改這一把、卻不配下面的 `previousPeppers`，否則已經發出、使用者還沒填的驗證碼會全部失敗。

## previousPeppers

輪換 pepper 時的舊金鑰列表。只有 `verify` 會按「當前 pepper → 舊鑰」去試；`issue` 仍然只用當前鑰。不傳時，只能用當前 pepper 校驗。

你已經更換了 `OTP_PEPPER`，但線上還有未過期、用舊鑰簽發的挑戰時，把舊鑰放進列表。過渡期結束後，從列表裡拿掉。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

列表裡的每一項都不能是空串或純空白。與當前 `pepper` 相同的項會被忽略。不配舊鑰就直接換新鑰，舊挑戰會立刻全部驗不過。

## ttl

挑戰在快取裡能活多久。到期後 `view` 為 `null`，`verify` 失敗。預設 `'10 minutes'`（例項上的 `otp.ttl` 為 `600000`）。必須是正數時長。

簡訊延遲大、使用者填碼慢，可略加大到 `'15 minutes'`；希望驗證碼儘快作廢，可略減小。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

單次 `create` 還可以傳入自己的 `ttl`，隻影響這一條挑戰，見後文。

## cooldown

同一個投遞目標兩次發碼之間的最短間隔。`issue` 和 `touchCooldown` 都會佔用這段冷卻，佔住之後不能靠再次呼叫續期。預設 `'90s'`（`otp.cooldown` 為 `90000`）。必須是正數時長。

運營商限流嚴、怕刷信，可加大到 `'2 minutes'`；產品要求 60 秒可重發，寫成 `'60s'`，並讓前端倒計時跟 `issued.cooldown` 對齊。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

冷卻按投遞目標計算。使用者連點「重新發送」會得到冷卻失敗。

## maxAttempts

這一條挑戰允許填錯多少次。按 `challengeId` 計數。預設 `5`，必須是正整數。

6 位碼配 5 次通常夠用。若把位數降到 4，應同時收緊次數，或縮短 `ttl`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

次數用盡後，再提交只會失敗。使用者要重來，需要重新 `create` + `issue`，並且仍受冷卻限制。成功的 `issue` 會清掉該挑戰上已有的填錯次數，方便冷卻結束後重發。不要把 `maxAttempts` 理解成「每個手機號每天總共幾次」——日額度請用 [時段業務額度](/zh-TW/web/security/quota)。

## codeLength

數字驗證碼有幾位。預設 `6`。允許範圍是 **4～12** 的整數，超出範圍建立時拋錯。

預設不帶前導零（首位是 1～9），避免有人把驗證碼當數字處理時，把 `000042` 收成 `42`。若產品要求固定 n 位、允許前導零，再開啟下面的 `leadingZero`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

位數越短，越要配合更嚴的 `maxAttempts`、`cooldown` 和 `ttl`。

## leadingZero

是否允許驗證碼以 `0` 開頭。預設 `false`。這時 6 位碼不會出現 `000042` 這種形態。

設為 `true` 後，可能得到帶前導零的碼。路由上請用 `rule.string()` 接收，不要用 number，也不要 `Number(code)`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

多數簡訊 / 郵件場景保持預設即可。

## keyPrefix

快取裡用來區分不同驗證碼業務的字首。預設 `otp-challenge`。

同一份 `Caching` 上要跑兩套互不相關的驗證碼業務（例如登入驗證碼和支付驗證碼）時，各用各的字首：

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

改字首等於換了一套資料：舊字首下尚未過期的挑戰，新例項讀不到。上線改名要當遷移做，或等舊挑戰自然過期。

## create 入參

`create` 登記一條尚未簽發的挑戰，返回 `{ challengeId }`。

### destination

投遞目標（郵箱、手機號等）。由你先規範化再傳入：郵箱轉小寫、去掉空格，手機號統一區號。空串或純空白會拋錯。冷卻按投遞目標計算——同一個邏輯目標必須始終傳同一串規範化結果，否則冷卻形同虛設。

### payload

業務載荷，必須帶可判別的 `action`。不要把密碼等敏感欄位放進 payload，它會進入快取。校驗成功後，用 `result.payload` 取回你登記時寫入的資料。

### ip

有瀏覽器請求時傳 `ctx.request.ip`。佇列、命令列等沒有 IP 的場景顯式傳 `null`。登記了 IP 之後，`verify` 必須帶相同的 `expected.ip`。

### ttl

可選。只改變這一條挑戰的存活時間，不影響例項預設值，也不影響冷卻。

```typescript
const { challengeId } = await otp.create({
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // [!code highlight]
});
```

省略 `ttl` 時，使用構造時的例項預設值。

## verify 失敗原因（只給服務端看）

失敗時返回 `{ ok: false, reason }`。不要把 `reason` 原樣返回給終端使用者；對外統一成「驗證碼無效」即可。

| reason | 含義 |
| --- | --- |
| `challenge_not_found` | 不存在、已過期，或成功後已被消費 |
| `code_not_issued` | 還在等待簽發：只 `create` 了，或只做了 `touchCooldown` 假成功 |
| `invalid` | 驗證碼不對，且尚未達到 `maxAttempts` |
| `action_mismatch` | 場景和登記時不一致 |
| `destination_mismatch` | 傳入了 `expected.destination`，但和登記不一致 |
| `ip_mismatch` | IP 繫結未通過 |
| `too_many_attempts` | 這條挑戰的填錯次數已滿 |

挑戰尚未簽發時，即使 `action` 或 IP 不對，也會先返回 `code_not_issued`，避免別人靠不同的失敗原因去探測挑戰內容。

服務端日誌可以記錄 `reason`，方便你區分「使用者填錯」和「挑戰過期」：

```typescript
if (!result.ok) {
  logger.info({ reason: result.reason }, 'otp verify failed');
  return ctx.throw(400, { code: 'OTP_INVALID', message: '驗證碼無效' });
}
```

每天傳送上限見 [時段業務額度](/zh-TW/web/security/quota)。登入會話見 [Session 策略](/zh-TW/web/auth/auth-session-strategy)。真實 IP 見 [proxyIP](/zh-TW/web/#proxyip)。
