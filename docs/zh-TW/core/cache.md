# 快取

組合根建一份共享的 **`Caching`**：選 memory / file / Redis 介面卡，業務與鑑權 / 濫用 / OAuth 等外掛都傳**同一例項**（配置名常見 `store`）。用登入 **session**（token → 使用者資訊）跑通「簽發、鑑權讀、退出刪」整條鏈。

類名保持 `Caching`、不要改成 `Cache`：避免和 TypeScript DOM / Web Cache API 的全域性 `Cache` 撞名。例項變數推薦叫 `cache`。首次讀寫時懶連線，關停時經內部 `registerLifecycle` 斷開。

`src/services/cache.service.ts` **只匯出** `cache` 與 `remember`；登入會話、業務鍵字首等寫在各自 Service 裡，從這裡 `import { cache }`。

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter()); // [!code highlight]
export const remember = createRemember(cache);
```

`get` / `set` / `delete` / `getAndDelete` / `singleFlight` 等接受 **字串或 `CacheKey`**。`get<T>(key)` 帶上泛型後，返回值型別上是 `T | null`；`set` / `setIfNotExists` / `setIfExists` / `expire` 的過期時間是 **`DurationInput`**：毫秒數或可讀字串（`'7 days'`、`'30m'`、`'1.5 hours'`），見下文。

外掛側直接傳這份例項：

```typescript
import { cache } from '@/services/cache.service';

new Abuse({ store: cache, strategies: [/* … */] });
new AuthSessionStrategy({ store: cache /* … */ });
new OAuth2Client({ store: cache /* … */ });
```

::: tip
別在各外掛裡各自 `new Caching(adapter)`——應組合根建立一次後共享。多套儲存（本機 memory + 共享 Redis）時再建第二份例項，並各自 `createRemember`。
:::

## session 讀寫

登入簽發 token 後，把「token → 使用者資訊」寫入快取；鑑權 onLoaded 裡讀回；退出時 delete。鍵名用帶版本的 `CacheKey` 字首，發版換會話結構時改一處即可整批失效——這些方法放在 User / Auth 等 Service 裡：

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';
import { cache } from '@/services/cache.service';

export default class UserService extends Service {
  protected readonly loginTokenKey = cache.key('login-token', 'v1'); // [!code highlight]

  async getLoginToken(token: string) {
    return cache.get<{ userId: number; role: number }>(
      this.loginTokenKey.key(token),
    );
  }

  async setLoginToken(
    token: string,
    session: { userId: number; role: number },
  ) {
    await cache.set(this.loginTokenKey.key(token), session, '7 days');
  }

  async deleteLoginToken(token: string) {
    return cache.delete(this.loginTokenKey.key(token));
  }
}
```

業務側（登入 / 鑑權 / 退出）：

```typescript
// 登入成功後寫入
const token = auth.strategy('bearer').signature('sha256', user.id);
await services.user.setLoginToken(token, {
  userId: user.id,
  role: user.role,
}); // [!code highlight]

// 鑑權 onLoaded 裡讀取
const session = await services.user.getLoginToken(token);
if (!session) {
  return false;
}

// 退出登入刪掉
await services.user.deleteLoginToken(token);
```

## 介面卡選擇

介面卡決定資料落在哪：**memory** 零依賴、程序內、重啟清空，適合本機和單測；**Redis** 多例項共享 session、限流計數；需要一點磁碟持久化可看 **file**。業務程式碼通常只改構造時傳入的介面卡，讀寫 API 不變。

本地開發、單測用 `@aomex/cache/memory`，零依賴，重啟丟資料：

```typescript
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

生產或多例項共享 session / 限流時換 `@aomex/cache-redis-adapter`（`ioredis` 已隨包裝好）：

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

export const cache = new Caching(
  new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }),
);
```

單機要一點持久化可選 `@aomex/cache/file`：構造時指定 SQLite 檔案路徑；`timeout` 是介面卡等待鎖的毫秒數（多程序共檔案時調大）：

```typescript
import { Caching } from '@aomex/cache';
import { CacheFileAdapter } from '@aomex/cache/file';

export const cache = new Caching(
  new CacheFileAdapter({
    filename: '.cache/app.sqlite',
    timeout: 30_000,
  }),
);
```

## 鍵怎麼拼：CacheKey

`cache.key(...)`（或靜態 `CacheKey.key(...)`）返回的是 **`CacheKey`**，不是普通字串：片段用 `:` 拼接，可以繼續 `.key` / `.keyHash` / `.toHash()`。`cache.get` / `set` 等直接吃它，不必再 `String(...)`。

```typescript
cache.key('user', 1); // user:1
cache.key('user').key(1); // 同上
cache.key('user').keyHash(1); // user:<md5('1')>，字首可讀
cache.key('user', 1).toHash(); // <md5('user:1')>
cache.keyHash('user', 1); // 同上，整鍵雜湊
```

| 寫法                                             | 得到什麼                         |
| ------------------------------------------------ | -------------------------------- |
| `cache.key('a', 1)`                              | 可讀鍵 `a:1`                     |
| `prefix.key(id)`                                 | 在已有 `CacheKey` 字首後再拼一段 |
| `cache.key('a').keyHash(id)`                     | 字首保留，**只雜湊本次引數**     |
| `cache.key(...).toHash()` / `cache.keyHash(...)` | **整段** MD5，無可讀字首         |

片段過長、含奇怪字元、或不想在 Redis 裡露出明文時用雜湊；日常業務鍵留可讀字首更方便排查。舊的單獨 `hash()` 已去掉，統一走上面幾條。

### 字首與版本

在對應 Service 裡用 `protected readonly` 集中業務字首（如 `login-token`），方法裡再 `.key(token)` / `.key(id)`，別在各處手寫魔術字串。把版本號寫進字首（`v1` → `v2`）等於**不重名地**廢棄舊 session：

```typescript
protected readonly loginTokenKey = cache.key('login-token', 'v2');
```

## 時長 DurationInput

過期時間不必再手寫 `60_000`。`set` / `setIfNotExists` / `setIfExists` / `expire`，以及 `@remember` 的 `duration`，都接受：

- **number**：毫秒（與以前一樣）
- **字串**：數字 + 單位，空格可選——`'30m'`、`'1 hour'`、`'7 days'`

常用單位：`ms` / `s`（`sec` / `second`）/ `m`（`min` / `minute`）/ `h`（`hr` / `hour`）/ `d`（`day`）/ `w`（`week`）/ `month` / `y`（`year`）。`month` 按 30 天、`year` 按 365 天。也可直接 `import { parseDuration } from '@aomex/common'`，在別處把可讀時長換成毫秒。

第二引數是可選取整：預設 `false` 保持精確值；`'ceil'` / `'floor'` / `'round'` 分別向上、向下、四捨五入到整數毫秒。原子過期、限流視窗這類只要正整數時，傳 `'ceil'` 即可。

```typescript
await cache.set(key, session, '7 days');
await cache.setIfNotExists(lockKey, '1', '30 seconds');
await cache.expire(key, '1 hour');

import { parseDuration } from '@aomex/common';

parseDuration('1.5ms'); // 1.5
parseDuration('1.5ms', 'ceil'); // 2
```

## exists：只要有沒有

只想知道某個鍵**在不在**、不必把值讀出來解碼時，用 `exists`。返回 `boolean`，同樣接受字串或 `CacheKey`。

```typescript
const key = loginTokenKey.key(token);
if (await cache.exists(key)) {
  // 會話還在，再決定要不要 get 詳情
}
```

和 `get` 的差別：`get` 未命中時是 `null`（你還要自己判斷），並把值反序列化一遍；`exists` 只問介面卡「這個鍵還在嗎」。適合佔位標記、鎖是否還握著、或先探一下再決定要不要拉大物件。

::: tip
「先 exists 再 get」兩步之間別人可能刪掉或改掉鍵，別拿它當嚴謹的事務條件。搶鎖、冪等仍用下面的 `setIfNotExists`；一次性消費見 `getAndDelete`。
:::

## getAndDelete：讀完即刪

要對齊 Redis `GETDEL`、做「一次性憑證」時，用 `getAndDelete`：原子地取出並刪除。併發兩路同時調，只有一方能拿到值，另一邊是 `null`（或你傳的預設值）。

常見場景：OAuth `state`、郵件驗證碼、短時下載票——讀到就必須作廢，防止重放。

```typescript
const ticket = await cache.getAndDelete<{ userId: number }>(
  cache.key('email-verify', code),
);
if (!ticket) {
  ctx.throw(400, '验证码无效或已使用');
}
// ticket.userId 可用；鍵已不在快取裡
```

和「先 `get` 再 `delete`」的差別：兩步之間別人可以再讀一次同一鍵；`getAndDelete` 在介面卡層一次完成。可選第二引數當預設值（未命中時返回它，型別跟 `get` 一樣）。

## setIfNotExists / setIfExists 與計數

`setIfNotExists`（對齊 Redis `SET … NX`）僅在 key **不存在**時寫入，用來做分散式鎖、冪等「只處理一次」；TTL 要覆蓋任務最壞耗時，否則鎖過期後可能被第二個 worker 搶走。`setIfExists`（對齊 `SET … XX`）相反：只有 key **已存在**才更新，不存在則返回 `false`、**不會新建**——適合「重新整理已有會話 / 挑戰」，避免把已刪或已過期的鍵復活。`increment` 適合驗證碼錯誤次數、固定視窗計數；過期可以在加一時一起設，不必再拆一次 `expire`。

搶鎖、冪等（TTL 要大於任務最壞耗時）：

```typescript
const ok = await cache.setIfNotExists(lockKey, '1', '30 seconds');
if (!ok) {
  return;
}
```

只更新已有鍵（不存在則失敗）：

```typescript
const updated = await cache.setIfExists(sessionKey, nextPayload, '7 days');
if (!updated) {
  // 鍵已過期或被刪，別當成重新整理成功
  return;
}
```

驗證碼錯誤次數用 `increment`。不傳第二參時只改數字，和 Redis `INCR` 一樣。固定視窗（首次失敗起算 15 分鐘）把過期寫在同一次呼叫裡：`durationOnCreate` 只在加一結果為 **1** 時設 TTL，之後再加一只改數字、已有過期不動。時長可寫毫秒或 `'15 minutes'`；必須能收成非負整數毫秒，小數毫秒、負數會在加一前失敗。`durationOnCreate` 與 `durationOnIncrement` **不能同時傳**。

```typescript
const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnCreate: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

每次失敗都要把視窗往後推（滑動視窗）時，用 `durationOnIncrement`：每一次加一都重設這段過期，加一和這次過期在同一次儲存操作裡完成。

```typescript
const n = await cache.increment(key, { durationOnIncrement: '15 minutes' });
```

memory 介面卡在**不傳**過期選項時，自增 / 自減會**保留已有 TTL**，不會因為改數字把過期清掉。`decrement` **沒有**過期選項——視窗過後要減計數（例如每日額度慢慢恢復）時仍只改數字：

```typescript
const quotaKey = cache.key('daily-quota', userId);
await cache.decrement(quotaKey);
```

要**多鍵一次提交**（轉賬式扣減、限流滑動視窗、嘗試次數 + lockout）用下面的 `atomic`。單鍵加一加過期已經能在 `increment` 裡一次做完，不必再 `increment` 後補 `expire`。

## atomic：多鍵原子流程

`cache.atomic(flow, keys, argv?)` 一次往返跑完一整段指令碼：整段成功才提交，中途拋錯則回滾。memory / file / Redis 介面卡都支援。讀寫的是介面卡**原始字串**（與 `increment` 一致），**不**走本門面的 JSON 編解碼——數字請自己 `String` / `Number`。

先用 `defineAtomicFlow` 宣告鍵名、引數名和步驟；執行時 `keys` / `argv` 必須帶上宣告過的每個名字。例如一次性搶鎖（`SET NX` + TTL）：

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const takeLock = defineAtomicFlow({
  keys: ['lock'],
  argv: ['owner', 'ttlMs'],
  steps: (step) => [
    // [!code focus:3]
    step.setNx('lock', step.argv('owner'), step.num(step.argv('ttlMs')), 'ok'),
    step.return({ ok: step.ref('ok') }),
  ],
});

const raw = await cache.atomic(
  takeLock,
  { lock: cache.key('job-lock', jobId) },
  { owner: workerId, ttlMs: 30_000 },
);
const { ok } = JSON.parse(raw) as { ok: boolean };
if (!ok) {
  return; // 別人正握著鎖
}
```

同一鍵上要存多個欄位（計數、憑證、日曆桶後設資料）用雜湊步驟。`hSet` 沒有該鍵時會建立雜湊；已有鍵的 TTL 不變。`hGet` / `hGetDel` 欄位不存在為 `null`，也不會憑空建鍵：

```typescript
const writeField = defineAtomicFlow({
  keys: ['slot'],
  argv: ['field', 'value'],
  steps: (step) => [
    // [!code focus:4]
    step.hSet('slot', step.argv('field'), step.argv('value')),
    step.hGet('slot', step.argv('field'), 'got'),
    step.return({ got: step.ref('got') }),
  ],
});

await cache.atomic(
  writeField,
  { slot: cache.key('quota', userId) },
  { field: 'count', value: '1' },
);
```

`hGetDel` 取走並刪除該欄位；刪掉**最後一個**欄位時整鍵消失（對齊 Redis `HDEL`）。鍵上已經是普通字串時再做雜湊讀寫，會拋型別錯誤並回滾整段流程。

步驟裡還能用 `setNx` / `setXx`、`compareAndSet` / `compareAndDel`、`incr` / `decr`、`pttl` / `pexpire`，以及有序集合 `zAdd` / `zCard` / `zRange` / `zRemRangeByScore` / `zRemRangeByRank`（限流滑動視窗就靠這套）。只能碰 `keys` 裡宣告過的鍵；返回值必須是字串（物件用 `step.return({ … })`，框架會序列化）。

業務上更常見的是直接用已封裝好的 [請求限速](/zh-TW/web/security/rate-limit)、[嘗試次數限制](/zh-TW/web/security/attempt-limit)、[時段業務額度](/zh-TW/web/security/quota)、[濫用防護](/zh-TW/web/security/abuse)——它們內部已經走 `atomic`。自己拼流程前，先確認單鍵 `setIfNotExists` / `getAndDelete` 夠不夠用。

## singleFlight：併發只跑一次

同一 key 上很多人同時要「現算」一份結果（拉 JWKS、打一次貴介面），又不想把結果長期塞進快取時，用 `singleFlight`：第一個進 `factory`，其餘等共享結果；**飛行結束後不留長期快取**，下次再調會重新算。

```typescript
async function loadJwks() {
  // [!code focus:3]
  return cache.singleFlight(cache.key('jwks'), async () => {
    return fetchJwksFromIdp();
  });
}
```

和 `@remember` 的分工：`remember` = 單飛 + **按 `duration` 寫入長期快取**；`singleFlight` = **只要這次併發共享**，算完就散。持鎖大約 30 秒、執行中會續期；失敗時等待方會收到同一錯誤。執行方崩潰且沒寫出結果時，等待方會重新競爭（有輪次上限）。

::: tip
多例項時 key 要落在共享介面卡（如 Redis）上，單飛才跨程序生效；本機 memory 只護住當前程序。
:::

## 快取裝飾器

業務方法裡反覆寫「先 get → 沒有再算 → set」很囉嗦，同一 key 併發打進來還會算很多次。`createRemember` 做出一個方法裝飾器 `@remember`：命中直接返回；未命中才跑原方法並寫入；**同一 key 併發時只讓一個執行**，其餘等結果（佔位鎖與 `singleFlight` 同一套約 30 秒續期）。

裝飾器綁在**具體 `Caching` 例項**上——`createRemember(cache)`，不能傳介面卡或類建構函式。在 `cache.ts` 裡匯出後，業務 Service 直接 import `remember`：

```typescript
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
export const remember = createRemember(cache); // [!code highlight]
```

連線由 `Caching` 懶載入負責。

### 掛到業務方法

方法必須是 **async**（返回 Promise）。只傳時長時，等於「快取多久」（`DurationInput`）：

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

class ReportService extends Service {
  @remember('1 minute')
  async build(id: number) {
    return heavyCompute(id);
  }
}
```

要自定義 key 或預設值時改傳物件；這時 `await services.report.find(1)` 的第一次會進庫，視窗內再調同參就讀快取。`duration` 仍是寫入後的過期時間：

```typescript
class ReportService extends Service {
  @remember({
    // [!code focus:8]
    duration: '1 minute',
    key: (id) => {
      return `report:${id}`;
    },
    defaultValue: null,
  })
  async find(id: number) {
    return db.report.find(id);
  }
}
```

| 寫法                                          | 幹什麼                                                                             |
| --------------------------------------------- | ---------------------------------------------------------------------------------- |
| `@remember('1 minute')` / `@remember(60_000)` | 只定過期時間；key 用預設規則                                                       |
| `duration`                                    | 必填（物件寫法裡）；快取多久                                                       |
| `key: '固定串'`                               | 整方法共用一個鍵（無參、全站單例結果）；**必須傳普通字串**，不要傳 `CacheKey` 例項 |
| `key: (...args) => string`                    | 按引數拼鍵；`this` 仍是業務例項                                                    |
| `defaultValue`                                | 原方法返回 `null` 時，對外換成這個值（預設仍是 `null`）                            |

### 預設 key 怎麼拼

沒寫 `key` 時，框架用：

`類名或 displayName` + `-` + `方法名` + `-` + `JSON.stringify(引數)`

繼承 `Service` 且類名以 `Service` 結尾時，會用去掉字尾的 `displayName`（`ReportService` → `Report`），避免鍵裡一長串字尾。引數會進 JSON，**別塞不可序列化或會抖的值**（`Date`、迴圈引用、每次不同的物件字面量），否則 key 對不上、等於沒快取。引數多或結構亂時，自己寫 `key` 更穩。

### 併發與空結果

同一 key 打進來時，第一個用 `setIfNotExists` 佔位去跑原方法，佔位鍵大約 30 秒、執行中會續期；其它呼叫輪詢等到佔位消失，再讀快取（或拿到 `defaultValue`）。這是防快取擊穿用的，不是分散式鎖業務語義——別拿它當通用鎖。只要「這次併發共享、不長期快取」，直接用上面的 `singleFlight`。

原方法返回 `null` 時**不會**把 `null` 寫進快取（避免把「沒有」鎖死太久）；呼叫方看到的是 `defaultValue`。真要快取「明確沒有」這類結果，需要你自己設計鍵或換手寫 `cache.set`。

全站配置、特性開關這類**無參單例**結果，用固定字串鍵最直接：

```typescript
class ConfigService extends Service {
  @remember({ key: 'app:public-config', duration: '5 minutes' })
  async loadPublicConfig() {
    return fetchPublicConfigFromDb();
  }
}
```

### 多套快取

本機 memory 一套、共享 Redis 一套時：各 `new Caching(adapter)` 一次，再各調一次 `createRemember`。作用域按**例項**區分，沒有 `fork()`。業務方法上掛哪份 `remember`，就進哪套儲存。

::: warning
只掛**讀多寫少、可短暫過期**的查詢。寫庫、發簡訊、扣庫存這類有副作用的方法別加——快取裡會是舊結果。資料變了要失效時，自己 `cache.delete` 對應鍵，或換 key 版本（見上文「鍵怎麼拼」）。
:::

## 下一步

- 服務註冊與生命週期：[服務層](/zh-TW/core/service)
- OAuth `state` 與 `store`：[OAuth2 客戶端](/zh-TW/web/auth/oauth2-client)
- 請求限速 / 嘗試次數 / 時段額度 / 濫用的 `store`：[請求限速](/zh-TW/web/security/rate-limit) · [嘗試次數限制](/zh-TW/web/security/attempt-limit) · [時段業務額度](/zh-TW/web/security/quota) · [濫用防護](/zh-TW/web/security/abuse)
- 鑑權裡怎麼用 session：[統一入口 Auth](/zh-TW/web/auth/)
- Bearer 與 token 策略：[Bearer 策略](/zh-TW/web/auth/auth-bearer-strategy)
