---
outline: deep
---

# 快取

登入後的會話、驗證碼、短時計算結果，往往要存一會兒、過期自動消失，下次請求就不用再查庫。aomex 用一份共享的 `Caching`：資料落在本機記憶體、本地檔案，或 [Redis](https://redis.io/docs/latest/)（多臺機器共用的記憶體資料庫）。業務程式碼和鑑權、濫用、OAuth 等外掛傳**同一例項**（配置名常見 `store`）。

類名保持 `Caching`，不要改成 `Cache`，以免和 TypeScript DOM / Web Cache API 的全域性 `Cache` 撞名。例項變數推薦叫 `cache`。專案已經用 [快速安裝](/zh-TW/starting/installation) 拉起來的話，腳手架通常已經寫好 `src/services/cache.service.ts`。服務怎麼登記見 [服務層](/zh-TW/core/service)。

## 裝包並建組合根檔案

在專案根目錄執行。`@aomex/cache` 自帶 memory / file 介面卡；本機先用 memory，零依賴：

```bash
pnpm add @aomex/cache @aomex/common
```

**新建**（腳手架通常已有）`src/services/cache.service.ts`。這個檔案只匯出 `cache` 與 `remember`；登入會話、業務鍵字首寫在各自 Service 裡，從這裡 `import { cache }`：

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter()); // [!code highlight]
export const remember = createRemember(cache);
```

`get` / `set` / `delete` / `getAndDelete` / `singleFlight` 等接受字串或 `CacheKey`。`get<T>(key)` 帶上泛型後，返回值型別上是 `T | null`。過期時間是 `DurationInput`：毫秒數或可讀字串（`'7 days'`、`'30m'`、`'1.5 hours'`），見下文。

外掛側直接傳這份例項：

```typescript
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

new Abuse({ store: cache, strategies: [] });
```

OAuth、會話策略同樣傳 `store: cache`，見 [OAuth2 客戶端](/zh-TW/web/auth/oauth2-client)、[統一入口 Auth](/zh-TW/web/auth/)。

各外掛裡不要各自 `new Caching(adapter)`。在組合根建立一次後共享。多套儲存（本機 memory + 共享 Redis）時再建第二份例項，並各自 `createRemember`。

## 先跑通一次寫入和讀取

在任意能 `import { cache }` 的 Service 或臨時腳本里：

```typescript
import { cache } from '@/services/cache.service';

await cache.set('hello', { ok: true }, '1 minute');
const value = await cache.get<{ ok: boolean }>('hello');
const missing = await cache.get('not-exist', { ok: false });
const deleted = await cache.delete('hello');
```

- `set` 成功返回 `true`。不傳第三參則不過期，要你自己 `delete`。
- `get` 未命中時預設是 `null`。第二個引數是預設值：上面 `missing` 會得到 `{ ok: false }`。
- `delete` 刪掉了返回 `true`，鍵本來就不在則 `false`。

`set` 能存的型別包括字串、數字、布林、物件、陣列、`Map`、`Set`、`bigint`、`Date`。讀出來會按寫入時的形狀還原（例如 `Date` 仍是 `Date`）。

## 登入會話：簽發、鑑權、退出

登入簽發 token 後，把「token → 使用者資訊」寫入快取；鑑權讀回；退出時 `delete`。鍵名用帶版本的 `CacheKey` 字首，發版換會話結構時改一處即可整批失效。這些方法放在 User / Auth 等 Service 裡：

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

業務側（登入 / 鑑權 / 退出）在路由 action 裡按順序呼叫。下面假設 `user` 已經查到：

```typescript
import { auth } from '@/auth';
import { services } from '@/services';

const token = auth.strategy('bearer').signature('sha256', user.id);
await services.user.setLoginToken(token, {
  userId: user.id,
  role: user.role,
});

const session = await services.user.getLoginToken(token);
if (!session) {
  return false;
}

await services.user.deleteLoginToken(token);
```

Bearer 策略怎麼簽發 token，見 [Bearer 策略](/zh-TW/web/auth/auth-bearer-strategy)。

## 換介面卡：資料落在哪

業務程式碼通常只改構造時傳入的介面卡，讀寫 API 不變。

### 本機 memory

上面組合根用的就是 memory：零依賴、只活在當前程序，重啟清空。適合本地開發和單測。多開幾個 Node 程序時，彼此看不見對方的 session。

### 共享 Redis

[Redis](https://redis.io/docs/latest/) 把資料放在獨立程序裡，多臺應用例項可以共用同一份 session、限流計數。本機可用 Docker 起一個（映像與埠以 Redis 文件為準）：

```bash
docker run --rm -p 6379:6379 redis:7
```

再裝介面卡。`ioredis` 已隨包裝好，構造引數就是 [ioredis 的 `RedisOptions`](https://github.com/redis/ioredis)：

```bash
pnpm add @aomex/cache-redis-adapter
```

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

export const cache = new Caching(
  new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }), // [!code focus:2]
);
export const remember = createRemember(cache);
```

`getAndDelete` 對齊 Redis `GETDEL`，需要 Redis **6.2 及以上**。連不上時，第一次 `get` / `set` 會失敗；核對 host、port，以及本機 Redis 是否已啟動。

### 單機檔案

[SQLite](https://www.sqlite.org/docs.html) 是嵌進程序的本地資料庫。`@aomex/cache/file` 用它把快取寫到一個檔案裡，重啟後還在。構造時必須給路徑；`timeout` 是等待寫鎖的毫秒數，預設 `5000`，多程序共用同一檔案時再調大：

```typescript
import { Caching } from '@aomex/cache';
import { CacheFileAdapter } from '@aomex/cache/file';

export const cache = new Caching(
  new CacheFileAdapter({
    filename: '.cache/app.sqlite', // [!code focus:2]
    timeout: 30_000,
  }),
);
```

`filename` 傳 `':memory:'` 則用記憶體庫，程序退出即丟。目錄不存在時介面卡會建。

## 鍵怎麼拼：CacheKey

`cache.key(...)`（或靜態 `CacheKey.key(...)`）返回的是 `CacheKey`：片段用 `:` 拼接，可以繼續 `.key` / `.keyHash` / `.toHash()`。`cache.get` / `set` 等直接吃它。

```typescript
import { cache } from '@/services/cache.service';

cache.key('user', 1); // user:1
cache.key('user').key(1); // 同上
cache.key('user').keyHash(1); // user:<md5('1')>，字首可讀
cache.key('user', 1).toHash(); // <md5('user:1')>
cache.keyHash('user', 1); // 同上，整鍵雜湊
```

不經過 `cache` 例項時，用 `CacheKey.key('user', 1)` / `CacheKey.keyHash('user', 1)`，結果一樣。

| 寫法 | 得到什麼 |
| --- | --- |
| `cache.key('a', 1)` | 可讀鍵 `a:1` |
| `prefix.key(id)` | 在已有 `CacheKey` 字首後再拼一段 |
| `cache.key('a').keyHash(id)` | 字首保留，只雜湊本次引數 |
| `cache.key(...).toHash()` / `cache.keyHash(...)` | 整段 MD5，無可讀字首 |

片段過長、含奇怪字元、或不想在 Redis 裡露出明文時用雜湊；日常業務鍵留可讀字首更方便排查。

在對應 Service 裡用 `protected readonly` 集中業務字首，方法裡再 `.key(token)` / `.key(id)`。把版本號寫進字首（`v1` → `v2`）等於不重名地廢棄舊 session：

```typescript
protected readonly loginTokenKey = cache.key('login-token', 'v2');
```

## 時長 DurationInput

過期時間不必再手寫 `60_000`。`set` / `setIfNotExists` / `setIfExists` / `expire`，以及 `@remember` 的 `duration`，都接受：

- **number**：毫秒
- **字串**：數字 + 單位，空格可選——`'30m'`、`'1 hour'`、`'7 days'`

常用單位：`ms` / `s`（`sec` / `second`）/ `m`（`min` / `minute`）/ `h`（`hr` / `hour`）/ `d`（`day`）/ `w`（`week`）/ `month` / `y`（`year`）。`month` 按 30 天、`year` 按 365 天。也可直接 `import { parseDuration } from '@aomex/common'`，在別處把可讀時長換成毫秒。

第二引數是可選取整：預設 `false` 保持精確值；`'ceil'` / `'floor'` / `'round'` 分別向上、向下、四捨五入到整數毫秒。原子過期、限流視窗這類只要正整數時，傳 `'ceil'` 即可。

```typescript
import { parseDuration } from '@aomex/common';
import { cache } from '@/services/cache.service';

await cache.set('session', { userId: 1 }, '7 days');
await cache.setIfNotExists('lock:job-1', '1', '30 seconds');
await cache.expire('session', '1 hour');

parseDuration('1.5ms'); // 1.5
parseDuration('1.5ms', 'ceil'); // 2
```

寫錯單位（例如 `'7天'`）會在呼叫時拋錯，鍵不會被改掉。

## exists：只要有沒有

只想知道某個鍵在不在、不必把值讀出來解碼時，用 `exists`。返回 `boolean`，同樣接受字串或 `CacheKey`。

```typescript
import { cache } from '@/services/cache.service';

const loginTokenKey = cache.key('login-token', 'v1');
const key = loginTokenKey.key(token);
if (await cache.exists(key)) {
  // 會話還在，再決定要不要 get 詳情
}
```

`get` 未命中時是 `null`，並把值反序列化一遍；`exists` 只問這個鍵還在嗎。適合佔位標記、鎖是否還握著、或先探一下再決定要不要拉大物件。

先 `exists` 再 `get`，兩步之間別人可能刪掉或改掉鍵，別拿它當嚴謹的事務條件。搶鎖、冪等用下面的 `setIfNotExists`；一次性消費見 `getAndDelete`。

## getAndDelete：讀完即刪

做一次性憑證時用 `getAndDelete`：取出並刪除一次完成，對齊 Redis `GETDEL`。併發兩路同時調，只有一方能拿到值，另一邊是 `null`（或你傳的預設值）。

常見場景：OAuth `state`、郵件驗證碼、短時下載票——讀到就必須作廢，防止重放。

```typescript
import { cache } from '@/services/cache.service';

const ticket = await cache.getAndDelete<{ userId: number }>(
  cache.key('email-verify', code),
);
if (!ticket) {
  ctx.throw(400, '驗證碼無效或已使用');
}
```

可選第二引數當預設值，未命中時返回它，例如 `cache.getAndDelete(key, null)`。先 `get` 再 `delete` 時，兩步之間別人可以再讀一次同一鍵。

## setIfNotExists / setIfExists

`setIfNotExists`（對齊 Redis `SET … NX`）僅在 key **不存在**時寫入，用來做分散式鎖、冪等「只處理一次」。TTL 要覆蓋任務最壞耗時，否則鎖過期後可能被第二個 worker 搶走。成功返回 `true`，鍵已存在返回 `false`。

```typescript
import { cache } from '@/services/cache.service';

const lockKey = cache.key('job-lock', jobId);
const ok = await cache.setIfNotExists(lockKey, '1', '30 seconds');
if (!ok) {
  return;
}
```

`setIfExists`（對齊 `SET … XX`）相反：只有 key **已存在**才更新，不存在則返回 `false`、不會新建——適合重新整理已有會話 / 挑戰，避免把已刪或已過期的鍵復活。

```typescript
import { cache } from '@/services/cache.service';

const updated = await cache.setIfExists(sessionKey, nextPayload, '7 days');
if (!updated) {
  return;
}
```

舊名 `setNX` 仍能呼叫，新程式碼請一律用 `setIfNotExists`。

## increment：計數，並可帶上過期

`increment` 適合驗證碼錯誤次數、固定視窗計數。不傳第二參時只改數字，和 Redis `INCR` 一樣：鍵不存在時先當成 `0` 再加一，返回加完後的數字。

```typescript
import { cache } from '@/services/cache.service';

const n = await cache.increment(cache.key('page-hit', 'home'));
```

固定視窗（首次失敗起算 15 分鐘）把過期寫在同一次呼叫裡。下面這段貼進已經拿到 `phone` 的路由 action。`durationOnCreate` 只在加一結果為 **1** 時設 TTL，之後再加一隻改數字、已有過期不動。時長可寫毫秒或 `'15 minutes'`；必須能收成**非負整數毫秒**，小數毫秒、負數會在加一前失敗，原值不變。`durationOnCreate` 與 `durationOnIncrement` **不能同時傳**。

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnCreate: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

每次失敗都要把視窗往後推（滑動視窗）時，用 `durationOnIncrement`：每一次加一都重設這段過期，加一和這次過期在同一次呼叫裡完成。

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnIncrement: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

不傳過期選項時，加一 / 減一會保留已有 TTL，不會因為改數字把過期清掉。

## decrement：減一

視窗過後要減計數（例如每日額度慢慢恢復）時用 `decrement`。它沒有過期選項，只改數字。鍵不存在時先當成 `0` 再減一，可能得到負數。

```typescript
import { cache } from '@/services/cache.service';

const quotaKey = cache.key('daily-quota', userId);
await cache.decrement(quotaKey);
```

## expire 和 ttl：改過期、看還剩多久

某個鍵已經寫進去了，只想改還能活多久時用 `expire`。鍵不存在返回 `false`，不會新建。

```typescript
import { cache } from '@/services/cache.service';

const ok = await cache.expire(cache.key('login-token', 'v1').key(token), '1 hour');
```

`ttl` 看剩餘生存時間，單位**毫秒**：

- 鍵不存在：`-2`
- 鍵在、但沒設過期：`-1`
- 已設過期：剩餘毫秒數

```typescript
await cache.set('session', { userId: 1 }, '1 minute');
const left = await cache.ttl('session');
```

`increment` 的視窗過期請寫在 `durationOnCreate` / `durationOnIncrement` 裡，不必加一後再補一次 `expire`。

## 列表：leftPush / rightPop

要把若干條記錄推進一個佇列（最新的在左邊），用 `leftPush`；從右邊彈出最舊的一條用 `rightPop`。鍵已存在但不是列表時會失敗。`leftPush` 一個值都不傳時返回 `false`。

```typescript
import { cache } from '@/services/cache.service';

const feedKey = cache.key('user-feed', userId);
await cache.leftPush(feedKey, { id: 2, title: '第二條' });
await cache.leftPush(feedKey, { id: 3, title: '第三條' }, { id: 4, title: '第四條' });
const oldest = await cache.rightPop<{ id: number; title: string }>(feedKey);
```

空列表時 `rightPop` 得到 `null`。

## deleteAll：清空當前介面卡裡的全部鍵

測試收尾、或本機要丟掉全部快取時用 `deleteAll`。Redis 介面卡會清當前庫（若配了 `keyPrefix` 則只清帶此字首的鍵）。生產慎用，會把 session、限流計數一併清掉。

```typescript
import { cache } from '@/services/cache.service';

await cache.deleteAll();
```

## atomic：多鍵一次提交

`cache.atomic(flow, keys, argv?)` 一次往返跑完一整段步驟：整段成功才提交，中途拋錯則這次寫入作廢。memory / file / Redis 介面卡都支援。讀寫的是儲存裡的**原始字串**（與 `increment` 一致），不走 `get` / `set` 那套 JSON 編解碼——數字請自己 `String` / `Number`。

先用 `defineAtomicFlow` 宣告鍵名、引數名和步驟；執行時 `keys` / `argv` 必須帶上宣告過的每個名字。引數裡的數字會按十進位制轉成字串。

一次性搶鎖（鍵不存在才寫入，並帶過期）：

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const takeLock = defineAtomicFlow({
  keys: ['lock'],
  argv: ['owner', 'ttlMs'],
  steps: (step) => {
    return [
      step.setNx('lock', step.argv('owner'), step.num(step.argv('ttlMs')), 'ok'), // [!code focus:2]
      step.return({ ok: step.ref('ok') }),
    ];
  },
});

const raw = await cache.atomic(
  takeLock,
  { lock: cache.key('job-lock', jobId) },
  { owner: workerId, ttlMs: 30_000 },
);
const { ok } = JSON.parse(raw) as { ok: boolean };
if (!ok) {
  return;
}
```

`step.return` 必須給出字串，或給出物件（框架會序列化成 JSON 字串）。上面用物件，所以業務側再 `JSON.parse`。

同一鍵上要存多個欄位（計數、憑證）用雜湊步驟。`hSet` 沒有該鍵時會建立雜湊；已有鍵的 TTL 不變。`hGet` / `hGetDel` 欄位不存在為 `null`，也不會憑空建鍵。`hGetDel` 取走並刪除該欄位；刪掉最後一個欄位時整鍵消失。鍵上已經是普通字串時再做雜湊讀寫，會拋型別錯誤並整段失敗。

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const writeField = defineAtomicFlow({
  keys: ['slot'],
  argv: ['field', 'value'],
  steps: (step) => {
    return [
      step.hSet('slot', step.argv('field'), step.argv('value')), // [!code focus:3]
      step.hGet('slot', step.argv('field'), 'got'),
      step.return({ got: step.ref('got') }),
    ];
  },
});

await cache.atomic(
  writeField,
  { slot: cache.key('quota', userId) },
  { field: 'count', value: '1' },
);
```

限流滑動視窗常用有序集合：先丟掉視窗外的成員，再寫入當前請求，再數還剩幾條。視窗左邊界用 `step.sub` 從當前時刻減去視窗毫秒。

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const hitWindow = defineAtomicFlow({
  keys: ['hits'],
  argv: ['now', 'windowMs', 'member'],
  steps: (step) => {
    return [
      step.zRemRangeByScore( // [!code focus:9]
        'hits',
        0,
        step.sub(step.num(step.argv('now')), step.num(step.argv('windowMs'))),
        'dropped',
      ),
      step.zAdd('hits', step.num(step.argv('now')), step.argv('member'), 'added'),
      step.zCard('hits', 'count'),
      step.return({ count: step.ref('count') }),
    ];
  },
});
```

鍵不存在才寫入用上面的 `setNx`。鍵**已經存在**才更新、不復活過期鍵，用 `setXx`。讀出當前值用 `get`；直接覆蓋寫入用 `set`（第三參是毫秒過期，會蓋掉已有 TTL）：

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const refreshIfPresent = defineAtomicFlow({
  keys: ['session'],
  argv: ['payload'],
  steps: (step) => {
    return [
      step.get('session', 'before'), // [!code focus:3]
      step.setXx('session', step.argv('payload'), 60_000, 'ok'),
      step.return({ before: step.ref('before'), ok: step.ref('ok') }),
    ];
  },
});

await cache.atomic(
  refreshIfPresent,
  { session: cache.key('login-token', token) },
  { payload: '{"userId":1}' },
);
```

不管鍵在不在都覆蓋時，把上面的 `setXx` 換成 `step.set('session', step.argv('payload'), 60_000)`。第三參仍是毫秒，會蓋掉已有 TTL。

取出並刪除用 `getDel`；刪鍵用 `del`。計數加減用 `incr` / `decr`，剩餘毫秒用 `pttl`（不存在 `-2`，沒過期 `-1`），重設過期用 `pexpire`。數值相加減分別用 `step.add` / `step.sub`（滑動視窗例子裡已經用了 `sub`）：

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const bumpAndReadTtl = defineAtomicFlow({
  keys: ['count'],
  steps: (step) => {
    return [
      step.incr('count', 'n'), // [!code focus:4]
      step.pexpire('count', 60_000, 'expired'),
      step.pttl('count', 'left'),
      step.return({ n: step.ref('n'), left: step.ref('left') }),
    ];
  },
});
```

當前值必須等於預期才改、才刪（樂觀鎖）用 `compareAndSet` / `compareAndDel`。比較的是規範字符串：`null` 只匹配不存在的鍵，數字 `1` 只匹配 `"1"`。

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const swapOwner = defineAtomicFlow({
  keys: ['lock'],
  argv: ['expect', 'next'],
  steps: (step) => {
    return [
      step.compareAndSet('lock', step.argv('expect'), step.argv('next'), 30_000, 'ok'), // [!code focus:2]
      step.return({ ok: step.ref('ok') }),
    ];
  },
});
```

等於預期才刪用 `compareAndDel`。取出並刪除整鍵用 `getDel`；減一用 `decr`：

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const releaseLock = defineAtomicFlow({
  keys: ['lock', 'ticket', 'quota'],
  argv: ['expect'],
  steps: (step) => {
    return [
      step.compareAndDel('lock', step.argv('expect'), 'released'), // [!code focus:4]
      step.getDel('ticket', 'taken'),
      step.decr('quota', 'left'),
      step.return({ released: step.ref('released'), taken: step.ref('taken') }),
    ];
  },
});
```

雜湊欄位取走用 `hGetDel`。有序集合按名次丟掉最舊成員用 `zRemRangeByRank`；`zRange` 只取出區間裡的**第一個** member（空則為 `null`），不會返回整段列表：

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const takeHashAndTrim = defineAtomicFlow({
  keys: ['slot', 'hits'],
  argv: ['field'],
  steps: (step) => {
    return [
      step.hGetDel('slot', step.argv('field'), 'taken'), // [!code focus:4]
      step.zRemRangeByRank('hits', 0, 0, 'trimmed'),
      step.zRange('hits', 0, 0, 'first'),
      step.return({ taken: step.ref('taken'), first: step.ref('first') }),
    ];
  },
});
```

條件分支用 `when`：第二段是成立才跑的步驟，可選第三段是不成立時跑的。區域性變數用 `assign`。比較還有 `ne` / `gt` / `lt` / `gte` / `lte` / `and` / `or`。字面量可用 `step.lit`。

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const firstHit = defineAtomicFlow({
  keys: ['count'],
  steps: (step) => {
    return [
      step.incr('count', 'n'),
      step.assign('one', step.lit(1)),
      step.when( // [!code focus:5]
        step.eq(step.ref('n'), step.ref('one')),
        [step.return({ first: true })],
        [step.return({ first: false })],
      ),
    ];
  },
});
```

刪整鍵用 `step.del('tmp')`。流程沒有 `argv` 時，`cache.atomic` 只傳 `flow` 和 `keys` 即可。`keys` / `argv` 少寫一個宣告過的名字，呼叫會立刻拋錯。

業務上更常見的是直接用已封裝好的 [請求限速](/zh-TW/web/security/rate-limit)、[嘗試次數限制](/zh-TW/web/security/attempt-limit)、[時段業務額度](/zh-TW/web/security/quota)、[濫用防護](/zh-TW/web/security/abuse)——它們內部已經走 `atomic`。自己拼流程前，先確認單鍵 `setIfNotExists` / `getAndDelete` 夠不夠用。

## singleFlight：併發只跑一次

同一 key 上很多人同時要現算一份結果（拉 JWKS、打一次貴介面），又不想把結果長期塞進快取時，用 `singleFlight`：第一個進 `factory`，其餘等共享結果。這次併發結束後不留長期快取，下次再調會重新算。

```typescript
import { cache } from '@/services/cache.service';

async function loadJwks() {
  return cache.singleFlight(cache.key('jwks'), async () => { // [!code focus:4]
    return fetchJwksFromIdp();
  });
}
```

`@remember` 是單飛再加上按 `duration` 寫入長期快取；`singleFlight` 只要這次併發共享，算完就散。持鎖大約 30 秒、執行中會續期。失敗時等待方會收到同一錯誤。執行方崩潰且沒寫出結果時，等待方會重新競爭（有輪次上限）。

多例項時 key 要落在共享介面卡（如 Redis）上，單飛才跨程序生效；本機 memory 只護住當前程序。

## 快取裝飾器

業務方法裡反覆寫「先 get → 沒有再算 → set」很囉嗦，同一 key 併發打進來還會算很多次。`createRemember` 做出一個方法裝飾器 `@remember`：命中直接返回；未命中才跑原方法並寫入。同一 key 併發時只讓一個執行，其餘等結果（佔位大約 30 秒、執行中會續期）。

裝飾器綁在具體 `Caching` 例項上——`createRemember(cache)`，不能傳介面卡或類建構函式。本頁開頭的 `src/services/cache.service.ts` 已經匯出了 `remember`，業務 Service 直接 import 即可。

### 掛到業務方法

方法必須是 **async**（返回 Promise）。只傳時長時，等於快取多久（`DurationInput`）：

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

export default class ReportService extends Service {
  @remember('1 minute')
  async build(id: number) {
    return heavyCompute(id);
  }
}
```

要自定義 key 或預設值時改傳物件。`duration` 仍是寫入後的過期時間：

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

export default class ReportService extends Service {
  @remember({
    duration: '1 minute', // [!code focus:6]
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

| 寫法 | 幹什麼 |
| --- | --- |
| `@remember('1 minute')` / `@remember(60_000)` | 只定過期時間；key 用預設規則 |
| `duration` | 必填（物件寫法裡）；快取多久 |
| `key: '固定串'` | 整方法共用一個鍵（無參、全站單例結果）；必須傳普通字串，不要傳 `CacheKey` 例項 |
| `key: (...args) => string` | 按引數拼鍵；`this` 仍是業務例項 |
| `defaultValue` | 原方法返回 `null` 時，對外換成這個值（預設仍是 `null`） |

### 預設 key 怎麼拼

沒寫 `key` 時，框架用：

`類名或 displayName` + `-` + `方法名` + `-` + `JSON.stringify(引數)`

繼承 `Service` 且類名以 `Service` 結尾時，會用去掉字尾的名字（`ReportService` → `Report`），避免鍵裡一長串字尾。引數會進 JSON，別塞不可序列化或會抖的值（`Date`、迴圈引用、每次不同的物件字面量），否則 key 對不上、等於沒快取。引數多或結構亂時，自己寫 `key` 更穩。

### 併發與空結果

同一 key 打進來時，第一個先佔位去跑原方法；其它呼叫等到佔位消失，再讀快取（或拿到 `defaultValue`）。這是防快取擊穿用的，別拿它當通用分散式鎖。只要這次併發共享、不長期快取，直接用上面的 `singleFlight`。

原方法返回 `null` 時不會把 `null` 寫進快取（避免把「沒有」鎖死太久）；呼叫方看到的是 `defaultValue`。真要快取「明確沒有」這類結果，需要你自己設計鍵或換手寫 `cache.set`。

全站配置、特性開關這類無參單例結果，用固定字串鍵最直接：

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

export default class ConfigService extends Service {
  @remember({ key: 'app:public-config', duration: '5 minutes' })
  async loadPublicConfig() {
    return fetchPublicConfigFromDb();
  }
}
```

### 多套快取

本機 memory 一套、共享 Redis 一套時：各 `new Caching(adapter)` 一次，再各調一次 `createRemember`。作用域按例項區分。業務方法上掛哪份 `remember`，就進哪套儲存。

只掛讀多寫少、可短暫過期的查詢。寫庫、發簡訊、扣庫存這類有副作用的方法別加——快取裡會是舊結果。資料變了要失效時，自己 `cache.delete` 對應鍵，或換 key 版本（見上文「鍵怎麼拼」）。
