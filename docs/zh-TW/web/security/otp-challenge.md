---
outline: deep
---

# 一次性驗證碼挑戰

註冊、找回密碼、換綁手機這類流程要發簡訊 / 郵件驗證碼：先登記挑戰，再簽發明文碼發出去，最後校驗並消費。`@aomex/otp-challenge` 只管**挑戰態**（快取裡的登記、冷卻、錯誤次數、HMAC），**不負責**發信——郵件 / 簡訊由你自己接。

```bash
pnpm add @aomex/otp-challenge
```

依賴一份共享的 [`Caching`](/zh-TW/core/cache)（生產多用 Redis），以及伺服器側的 **pepper**（HMAC 金鑰）：快取裡只存碼的雜湊，明文碼只在 `issue` 成功時返回一次。

## 組合根建一份例項

在服務層（或 `src/services`）建立一次，全站共用。先能跑的最小配置只要 **`store` + `pepper`**；其餘選項有預設值，下面一節再逐項配。

```typescript
// src/services/otp.service.ts
import { OtpChallenge } from '@aomex/otp-challenge';
import { cache } from '@/services/cache.service';

type OtpPayload =
  { action: 'register' } | { action: 'reset-password'; userId: number };

// [!code focus:4]
export const otp = new OtpChallenge<OtpPayload>({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

`payload` 必須以 `action` 欄位區分場景；`verify` 時按傳入的 `expected.action` 收窄型別。

## 三步：create → issue → verify

1. **`create`**：登記挑戰（此時還沒有可用碼，`status: 'pending'`），得到 `challengeId`
2. **`issue`**：佔住該 destination 的冷卻，生成數字碼並寫入雜湊；成功才返回明文 `code`（只此刻有）
3. **`verify`**：比對碼與 `expected`，成功則消費挑戰（鍵刪除）

發註冊碼：

```typescript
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
    // [!code focus:18]
    const { challengeId } = await otp.create({
      destination: ctx.body.email,
      ip: ctx.request.ip,
      payload: { action: 'register' },
    });

    const issued = await otp.issue(challengeId);
    if (!issued.ok) {
      // cooling_down / challenge_not_found：对外统一「稍后重试」，倒计时用 issued.cooldown
      ctx.throw(429, { code: 'OTP_COOLDOWN', message: '请稍后再试' });
    }

    await sendMail(ctx.body.email, issued.code); // 明文码勿写进日志
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

校驗：

```typescript
router.post('/auth/register/verify-code', {
  mount: [
    body({
      challengeId: rule.string(),
      code: rule.string(),
    }),
  ],
  action: async (ctx) => {
    // [!code focus:12]
    const result = await otp.verify(ctx.body.challengeId, {
      code: ctx.body.code,
      expected: {
        action: 'register',
        ip: ctx.request.ip, // 登记时绑了 IP，这里必须相同
      },
    });

    if (!result.ok) {
      // reason 供日志 / 分支；对外别枚举，防探测
      ctx.throw(400, { code: 'OTP_INVALID', message: '验证码无效' });
    }

    // result.payload.action 已收窄为 'register'
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

無瀏覽器 IP 的場景（佇列、CLI）在 `create` 時顯式傳 `ip: null`；那時 `verify` 的 `expected` **不要**帶 `ip`，否則會 `ip_mismatch`。

`verify` 第二個引數：`code` 是使用者輸入的明文碼（字串）；`expected.action` 必填；`expected.destination` / `expected.ip` 可選——傳了須與 `create` 登記一致（destination 同一套規範化）。省略 destination 時跳過比對，成功結果裡仍有 `result.destination`。

## 不想發信時的假成功：touchCooldown

風控判定「今天額度用完」或測試環境跳過真實簡訊時，仍應對該 destination 寫入冷卻，避免被刷。用 **`touchCooldown`**：與 `issue` 一樣用 `setIfNotExists` 佔冷卻，**不會**簽發碼，也不會把失敗次數清掉。已在冷卻中則保持原剩餘時間，不會被反覆呼叫續期。

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

查詢冷卻：`isCoolingDown(destination)` / `cooldownRemaining(destination)`；例項上的 `otp.cooldown` / `otp.ttl` 是預設毫秒值，方便假成功響應對齊倒計時。

`view(challengeId)` 只讀挑戰檢視（不含雜湊；不存在或已過期為 `null`）——不簽發、不校驗、不消費。`delete(challengeId)` 刪挑戰與失敗計數，**不**動 destination 冷卻。

## 構造引數：逐項怎麼配

### store（必填）

**是幹什麼的：** 挑戰、失敗次數、destination 冷卻都落在這份 [`Caching`](/zh-TW/core/cache) 上。多程序 / 多副本必須共享同一套後端（常見 Redis），否則冷卻與「一碼一用」只在本機生效。

**怎麼寫：** 組合根先 `new Caching(adapter)`，再傳給 `store`——和 Session / Abuse 用**同一例項**，別另起一份 memory。

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';
import { OtpChallenge } from '@aomex/otp-challenge';

const cache = new Caching(new CacheRedisAdapter({/* … */}));

export const otp = new OtpChallenge({
  store: cache, // [!code highlight]
  pepper: process.env['OTP_PEPPER']!,
});
```

本地單測可用 memory；生產漏換成 Redis、卻按「全叢集冷卻」預期排障，會以為限流壞了。

### pepper（必填）

**是幹什麼的：** 伺服器側 HMAC 金鑰。快取裡存的是碼的雜湊，不是明文。即便 Redis 洩露，只要 pepper 沒丟，攻擊者也很難離線窮舉短驗證碼。

**怎麼寫：** 從環境變數或金鑰管理注入（`process.env` 用下標）。空串 / 純空白會在構造時拋錯。`issue` **始終**用當前 `pepper` 寫新雜湊。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!, // [!code highlight]
});
```

::: warning
禁止把 pepper 寫死在倉庫或用可猜的弱值。輪換時不要直接改掉唯一一把鑰而不配 `previousPeppers`，否則過渡期內已發出、尚未驗證的碼會全部驗不過。
:::

### previousPeppers

**是幹什麼的：** pepper 輪換時的**過渡期舊鑰列表**。僅 `verify` 會按「當前 pepper → 舊鑰」順序嘗試；`issue` 仍只寫當前鑰。條目不能為空或純空白；與當前 `pepper` 相同的項會被忽略。比對會跑完全部鑰再返回，降低「第幾把鑰命中」的計時差異。

**什麼時候用：** 你更換了 `OTP_PEPPER`，但線上還有未過期挑戰是用舊鑰簽發的。過渡期結束後可從列表拿掉舊鑰。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

不配則只有當前鑰能驗過——金鑰一換，舊挑戰立刻全部失敗。

### ttl

**是幹什麼的：** 挑戰在快取裡能活多久（登記後到自動消失）。預設 **`10 minutes`**，可寫毫秒或 `'10m'` / `'15 minutes'` 這類 [`DurationInput`](/zh-TW/core/cache#時長-durationinput)。必須大於 0，否則構造拋錯。

**什麼時候改：** 簡訊延遲大、使用者填碼慢 → 略加大（如 `'15 minutes'`）；安全要求更緊、碼應儘快作廢 → 略減小。例項上的 `otp.ttl` 是解析後的毫秒數。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

單次 `create` 還可以傳自己的 `ttl`，隻影響這一次挑戰，見下文 [create 入參](#create-入參)。

### cooldown

**是幹什麼的：** 同一 `destination`（郵箱 / 手機號）兩次**發碼**之間的最短間隔。`issue` 與 `touchCooldown` 都用 `setIfNotExists` 佔冷卻鍵——**佔住後不可續期**，已在冷卻中再調只會讀到剩餘時間。預設 **`90s`**，必須大於 0。

**什麼時候改：** 運營商限流嚴、怕刷信 → 加大（如 `'2 minutes'`）；產品要「60 秒可重發」→ 寫成 `'60s'`，並與前端倒計時用 `issued.cooldown` / `otp.cooldown` 對齊。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

冷卻按 destination 計，**不是**按 `challengeId`。使用者狂點「重新發送」會拿到 `cooling_down`；假髮送路徑務必走 `touchCooldown`，否則額度耗盡時仍可能被刷真實簡訊通道。

### maxAttempts

**是幹什麼的：** **單次挑戰**允許的錯誤校驗次數上限（按 `challengeId` 計數，不是按 destination）。預設 **`5`**，須為正整數。佔座在雜湊比對**之前**完成：超額請求直接 `too_many_attempts`，不再耗比對算力。成功 `issue` 會清掉該挑戰的失敗計數（便於冷卻結束後重籤）。

**什麼時候改：** 6 位碼暴力空間仍不小，預設 5 通常夠用；若 `codeLength` 降到 4，應**收緊**次數或配合更短 `ttl`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

次數用盡後該挑戰再驗只會 `too_many_attempts`；使用者要重來須重新 `create` + `issue`（並受 cooldown 約束）。別把 maxAttempts 理解成「每個手機號每天總共幾次」——日額度要你自己在業務層做。

### codeLength

**是幹什麼的：** 數字驗證碼位數。預設 **`6`**，允許範圍 **4～12**（整數）。預設不帶前導零（首位 1～9，均勻取自 `10^(n-1) … 10^n - 1`），避免 JSON / 數字校驗把 `000042` 收成 `42`。若必須固定含前導零的 n 位串，再開下面的 `leadingZero`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

位數越短越要配更嚴的 `maxAttempts` / `cooldown` / `ttl`。超出 4～12 會在構造時拋錯。

### leadingZero

**是幹什麼的：** 是否允許前導零。預設 **`false`**：碼恆為 n 位且首位非 0。設為 **`true`** 時均勻取自 `0 … 10^n - 1` 再左補零（如 `000042`）——路由上請用 `rule.string()` 收碼，別用 number，也別 `Number(code)`。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

多數簡訊 / 郵件場景保持預設即可；只有產品強制「始終顯示 n 位、含前導零」時再開啟。

### keyPrefix

**是幹什麼的：** 快取鍵的字首片段，預設 **`otp-challenge`**。內部會再拼 `challenge` / `attempts` / `cooldown` 等段。同一 `Caching` 上若跑多套互不相關的驗證碼業務（或擔心與其它模組鍵衝突），換成自己的字首。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

改字首等於換了一套鍵空間：舊字首下未過期的挑戰不會被新例項讀到。上線改名要當遷移做，或等舊 TTL 自然掉光。

## create 入參

`create` 登記一條尚未簽發的挑戰（`pending`），返回 `{ challengeId }`。

### destination

投遞目標（郵箱 / 手機號等），由**你**先規範化再傳入（大小寫、區號、去空格）。空串會拋錯。冷卻鍵按 destination 的雜湊計——同一邏輯目標請始終傳同一規範化字串，否則冷卻形同虛設。`verify` 時可再傳 `expected.destination` 做二次確認；不一致則 `destination_mismatch`，省略則跳過比對。

### payload

業務載荷，**必須**帶可判別的 `action`（建議用字面量聯合）。`verify` 時傳入 `expected.action`，成功結果裡的 `payload` 會按該 action 收窄。別把密碼等敏感欄位塞進 payload——它會進快取。

### ip

客戶端 IP 繫結。有瀏覽器請求時傳 `ctx.request.ip`（先配好 [`proxyIP`](/zh-TW/web/#proxyip)）；佇列 / CLI 等無 IP 場景顯式傳 **`null`**。登記了 IP 後，`verify` 的 `expected.ip` 必須相同（漏傳也失敗）；登記為 `null` 時若仍傳 `expected.ip` 會 `ip_mismatch`。

### ttl（可選，覆蓋例項預設）

只拉長 / 縮短**這一次**挑戰的存活，不影響例項預設，也不影響 cooldown。

```typescript
const { challengeId } = await otp.create({
  // [!code focus:8]
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // 本次更久；省略则用构造时的 ttl
});
```

## verify 的 reason（對內用）

失敗結果是 `{ ok: false, reason }`。**別把 reason 原樣返回給終端使用者**（反列舉時對外統一成驗證失敗即可）：

| reason                                                     | 含義                                                                 |
| ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `challenge_not_found`                                      | 不存在、已過期，或成功後已被消費                                     |
| `code_not_issued`                                          | 還在 `pending`（create 後尚未成功 issue；或只 touchCooldown 假成功） |
| `invalid`                                                  | 碼錯，且尚未達 `maxAttempts`                                         |
| `action_mismatch` / `destination_mismatch` / `ip_mismatch` | 與登記不一致                                                         |
| `too_many_attempts`                                        | 錯誤次數已滿（佔座在雜湊比對前完成，超額不再耗比對算力）             |

未簽發前即使 action / IP 不對，也先返回 `code_not_issued`，避免用 reason 探測挑戰內容。

## 下一步

- 共享快取：[快取](/zh-TW/core/cache)（`setIfNotExists` / `setIfExists`）
- 登入會話：[Session 策略](/zh-TW/web/auth/auth-session-strategy)
- 統一鑑權入口：[Auth](/zh-TW/web/auth/)
- 錯誤信封：[錯誤格式](/zh-TW/web/errors)
