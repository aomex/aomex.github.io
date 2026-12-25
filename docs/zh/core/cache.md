# 缓存

组合根建一份共享的 **`Caching`**：选 memory / file / Redis 适配器，业务与鉴权 / 滥用 / OAuth 等插件都传**同一实例**（配置名常见 `store`）。用登录 **session**（token → 用户信息）跑通「签发、鉴权读、退出删」整条链。

类名保持 `Caching`、不要改成 `Cache`：避免和 TypeScript DOM / Web Cache API 的全局 `Cache` 撞名。实例变量推荐叫 `cache`。首次读写时懒连接，关停时经内部 `registerLifecycle` 断开。

`src/services/cache.service.ts` **只导出** `cache` 与 `remember`；登录会话、业务键前缀等写在各自 Service 里，从这里 `import { cache }`。

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter()); // [!code highlight]
export const remember = createRemember(cache);
```

`get` / `set` / `delete` / `getAndDelete` / `singleFlight` 等接受 **字符串或 `CacheKey`**。`get<T>(key)` 带上泛型后，返回值类型上是 `T | null`；`set` / `setIfNotExists` / `setIfExists` / `expire` 的过期时间是 **`DurationInput`**：毫秒数或可读字符串（`'7 days'`、`'30m'`、`'1.5 hours'`），见下文。

插件侧直接传这份实例：

```typescript
import { cache } from '@/services/cache.service';

new Abuse({ store: cache, strategies: [/* … */] });
new AuthSessionStrategy({ store: cache /* … */ });
new OAuth2Client({ store: cache /* … */ });
```

::: tip
别在各插件里各自 `new Caching(adapter)`——应组合根创建一次后共享。多套存储（本机 memory + 共享 Redis）时再建第二份实例，并各自 `createRemember`。
:::

## session 读写

登录签发 token 后，把「token → 用户信息」写入缓存；鉴权 onLoaded 里读回；退出时 delete。键名用带版本的 `CacheKey` 前缀，发版换会话结构时改一处即可整批失效——这些方法放在 User / Auth 等 Service 里：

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

业务侧（登录 / 鉴权 / 退出）：

```typescript
// 登录成功后写入
const token = auth.strategy('bearer').signature('sha256', user.id);
await services.user.setLoginToken(token, {
  userId: user.id,
  role: user.role,
}); // [!code highlight]

// 鉴权 onLoaded 里读取
const session = await services.user.getLoginToken(token);
if (!session) {
  return false;
}

// 退出登录删掉
await services.user.deleteLoginToken(token);
```

## 适配器选择

适配器决定数据落在哪：**memory** 零依赖、进程内、重启清空，适合本机和单测；**Redis** 多实例共享 session、限流计数；需要一点磁盘持久化可看 **file**。业务代码通常只改构造时传入的适配器，读写 API 不变。

本地开发、单测用 `@aomex/cache/memory`，零依赖，重启丢数据：

```typescript
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

生产或多实例共享 session / 限流时换 `@aomex/cache-redis-adapter`（`ioredis` 已随包装好）：

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

export const cache = new Caching(
  new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }),
);
```

单机要一点持久化可选 `@aomex/cache/file`：构造时指定 SQLite 文件路径；`timeout` 是适配器等待锁的毫秒数（多进程共文件时调大）：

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

## 键怎么拼：CacheKey

`cache.key(...)`（或静态 `CacheKey.key(...)`）返回的是 **`CacheKey`**，不是普通字符串：片段用 `:` 拼接，可以继续 `.key` / `.keyHash` / `.toHash()`。`cache.get` / `set` 等直接吃它，不必再 `String(...)`。

```typescript
cache.key('user', 1); // user:1
cache.key('user').key(1); // 同上
cache.key('user').keyHash(1); // user:<md5('1')>，前缀可读
cache.key('user', 1).toHash(); // <md5('user:1')>
cache.keyHash('user', 1); // 同上，整键哈希
```

| 写法                                             | 得到什么                         |
| ------------------------------------------------ | -------------------------------- |
| `cache.key('a', 1)`                              | 可读键 `a:1`                     |
| `prefix.key(id)`                                 | 在已有 `CacheKey` 前缀后再拼一段 |
| `cache.key('a').keyHash(id)`                     | 前缀保留，**只哈希本次参数**     |
| `cache.key(...).toHash()` / `cache.keyHash(...)` | **整段** MD5，无可读前缀         |

片段过长、含奇怪字符、或不想在 Redis 里露出明文时用哈希；日常业务键留可读前缀更方便排查。旧的单独 `hash()` 已去掉，统一走上面几条。

### 前缀与版本

在对应 Service 里用 `protected readonly` 集中业务前缀（如 `login-token`），方法里再 `.key(token)` / `.key(id)`，别在各处手写魔术字符串。把版本号写进前缀（`v1` → `v2`）等于**不重名地**废弃旧 session：

```typescript
protected readonly loginTokenKey = cache.key('login-token', 'v2');
```

## 时长 DurationInput

过期时间不必再手写 `60_000`。`set` / `setIfNotExists` / `setIfExists` / `expire`，以及 `@remember` 的 `duration`，都接受：

- **number**：毫秒（与以前一样）
- **字符串**：数字 + 单位，空格可选——`'30m'`、`'1 hour'`、`'7 days'`

常用单位：`ms` / `s`（`sec` / `second`）/ `m`（`min` / `minute`）/ `h`（`hr` / `hour`）/ `d`（`day`）/ `w`（`week`）/ `month` / `y`（`year`）。`month` 按 30 天、`year` 按 365 天。也可直接 `import { parseDuration } from '@aomex/common'`，在别处把可读时长换成毫秒。

第二参数是可选取整：默认 `false` 保持精确值；`'ceil'` / `'floor'` / `'round'` 分别向上、向下、四舍五入到整数毫秒。原子过期、限流窗口这类只要正整数时，传 `'ceil'` 即可。

```typescript
await cache.set(key, session, '7 days');
await cache.setIfNotExists(lockKey, '1', '30 seconds');
await cache.expire(key, '1 hour');

import { parseDuration } from '@aomex/common';

parseDuration('1.5ms'); // 1.5
parseDuration('1.5ms', 'ceil'); // 2
```

## exists：只要有没有

只想知道某个键**在不在**、不必把值读出来解码时，用 `exists`。返回 `boolean`，同样接受字符串或 `CacheKey`。

```typescript
const key = loginTokenKey.key(token);
if (await cache.exists(key)) {
  // 会话还在，再决定要不要 get 详情
}
```

和 `get` 的差别：`get` 未命中时是 `null`（你还要自己判断），并把值反序列化一遍；`exists` 只问适配器「这个键还在吗」。适合占位标记、锁是否还握着、或先探一下再决定要不要拉大对象。

::: tip
「先 exists 再 get」两步之间别人可能删掉或改掉键，别拿它当严谨的事务条件。抢锁、幂等仍用下面的 `setIfNotExists`；一次性消费见 `getAndDelete`。
:::

## getAndDelete：读完即删

要对齐 Redis `GETDEL`、做「一次性凭证」时，用 `getAndDelete`：原子地取出并删除。并发两路同时调，只有一方能拿到值，另一边是 `null`（或你传的默认值）。

常见场景：OAuth `state`、邮件验证码、短时下载票——读到就必须作废，防止重放。

```typescript
const ticket = await cache.getAndDelete<{ userId: number }>(
  cache.key('email-verify', code),
);
if (!ticket) {
  ctx.throw(400, '验证码无效或已使用');
}
// ticket.userId 可用；键已不在缓存里
```

和「先 `get` 再 `delete`」的差别：两步之间别人可以再读一次同一键；`getAndDelete` 在适配器层一次完成。可选第二参数当默认值（未命中时返回它，类型跟 `get` 一样）。

## setIfNotExists / setIfExists 与计数

`setIfNotExists`（对齐 Redis `SET … NX`）仅在 key **不存在**时写入，用来做分布式锁、幂等「只处理一次」；TTL 要覆盖任务最坏耗时，否则锁过期后可能被第二个 worker 抢走。`setIfExists`（对齐 `SET … XX`）相反：只有 key **已存在**才更新，不存在则返回 `false`、**不会新建**——适合「刷新已有会话 / 挑战」，避免把已删或已过期的键复活。`increment` 适合验证码错误次数、固定窗口计数；过期可以在加一时一起设，不必再拆一次 `expire`。

抢锁、幂等（TTL 要大于任务最坏耗时）：

```typescript
const ok = await cache.setIfNotExists(lockKey, '1', '30 seconds');
if (!ok) {
  return;
}
```

只更新已有键（不存在则失败）：

```typescript
const updated = await cache.setIfExists(sessionKey, nextPayload, '7 days');
if (!updated) {
  // 键已过期或被删，别当成刷新成功
  return;
}
```

验证码错误次数用 `increment`。不传第二参时只改数字，和 Redis `INCR` 一样。固定窗口（首次失败起算 15 分钟）把过期写在同一次调用里：`durationOnCreate` 只在加一结果为 **1** 时设 TTL，之后再加一只改数字、已有过期不动。时长可写毫秒或 `'15 minutes'`；必须能收成非负整数毫秒，小数毫秒、负数会在加一前失败。`durationOnCreate` 与 `durationOnIncrement` **不能同时传**。

```typescript
const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnCreate: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

每次失败都要把窗口往后推（滑动窗口）时，用 `durationOnIncrement`：每一次加一都重设这段过期，加一和这次过期在同一次存储操作里完成。

```typescript
const n = await cache.increment(key, { durationOnIncrement: '15 minutes' });
```

memory 适配器在**不传**过期选项时，自增 / 自减会**保留已有 TTL**，不会因为改数字把过期清掉。`decrement` **没有**过期选项——窗口过后要减计数（例如每日额度慢慢恢复）时仍只改数字：

```typescript
const quotaKey = cache.key('daily-quota', userId);
await cache.decrement(quotaKey);
```

要**多键一次提交**（转账式扣减、限流滑动窗口、尝试次数 + lockout）用下面的 `atomic`。单键加一加过期已经能在 `increment` 里一次做完，不必再 `increment` 后补 `expire`。

## atomic：多键原子流程

`cache.atomic(flow, keys, argv?)` 一次往返跑完一整段脚本：整段成功才提交，中途抛错则回滚。memory / file / Redis 适配器都支持。读写的是适配器**原始字符串**（与 `increment` 一致），**不**走本门面的 JSON 编解码——数字请自己 `String` / `Number`。

先用 `defineAtomicFlow` 声明键名、参数名和步骤；执行时 `keys` / `argv` 必须带上声明过的每个名字。例如一次性抢锁（`SET NX` + TTL）：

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
  return; // 别人正握着锁
}
```

同一键上要存多个字段（计数、凭证、日历桶元数据）用哈希步骤。`hSet` 没有该键时会创建哈希；已有键的 TTL 不变。`hGet` / `hGetDel` 字段不存在为 `null`，也不会凭空建键：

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

`hGetDel` 取走并删除该字段；删掉**最后一个**字段时整键消失（对齐 Redis `HDEL`）。键上已经是普通字符串时再做哈希读写，会抛类型错误并回滚整段流程。

步骤里还能用 `setNx` / `setXx`、`compareAndSet` / `compareAndDel`、`incr` / `decr`、`pttl` / `pexpire`，以及有序集合 `zAdd` / `zCard` / `zRange` / `zRemRangeByScore` / `zRemRangeByRank`（限流滑动窗口就靠这套）。只能碰 `keys` 里声明过的键；返回值必须是字符串（对象用 `step.return({ … })`，框架会序列化）。

业务上更常见的是直接用已封装好的 [请求限速](/zh/web/security/rate-limit)、[尝试次数限制](/zh/web/security/attempt-limit)、[时段业务额度](/zh/web/security/quota)、[滥用防护](/zh/web/security/abuse)——它们内部已经走 `atomic`。自己拼流程前，先确认单键 `setIfNotExists` / `getAndDelete` 够不够用。

## singleFlight：并发只跑一次

同一 key 上很多人同时要「现算」一份结果（拉 JWKS、打一次贵接口），又不想把结果长期塞进缓存时，用 `singleFlight`：第一个进 `factory`，其余等共享结果；**飞行结束后不留长期缓存**，下次再调会重新算。

```typescript
async function loadJwks() {
  // [!code focus:3]
  return cache.singleFlight(cache.key('jwks'), async () => {
    return fetchJwksFromIdp();
  });
}
```

和 `@remember` 的分工：`remember` = 单飞 + **按 `duration` 写入长期缓存**；`singleFlight` = **只要这次并发共享**，算完就散。持锁大约 30 秒、执行中会续期；失败时等待方会收到同一错误。执行方崩溃且没写出结果时，等待方会重新竞争（有轮次上限）。

::: tip
多实例时 key 要落在共享适配器（如 Redis）上，单飞才跨进程生效；本机 memory 只护住当前进程。
:::

## 缓存装饰器

业务方法里反复写「先 get → 没有再算 → set」很啰嗦，同一 key 并发打进来还会算很多次。`createRemember` 做出一个方法装饰器 `@remember`：命中直接返回；未命中才跑原方法并写入；**同一 key 并发时只让一个执行**，其余等结果（占位锁与 `singleFlight` 同一套约 30 秒续期）。

装饰器绑在**具体 `Caching` 实例**上——`createRemember(cache)`，不能传适配器或类构造函数。在 `cache.ts` 里导出后，业务 Service 直接 import `remember`：

```typescript
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
export const remember = createRemember(cache); // [!code highlight]
```

连接由 `Caching` 懒加载负责。

### 挂到业务方法

方法必须是 **async**（返回 Promise）。只传时长时，等于「缓存多久」（`DurationInput`）：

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

要自定义 key 或缺省值时改传对象；这时 `await services.report.find(1)` 的第一次会进库，窗口内再调同参就读缓存。`duration` 仍是写入后的过期时间：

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

| 写法                                          | 干什么                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| `@remember('1 minute')` / `@remember(60_000)` | 只定过期时间；key 用默认规则                                                         |
| `duration`                                    | 必填（对象写法里）；缓存多久                                                         |
| `key: '固定串'`                               | 整方法共用一个键（无参、全站单例结果）；**必须传普通字符串**，不要传 `CacheKey` 实例 |
| `key: (...args) => string`                    | 按参数拼键；`this` 仍是业务实例                                                      |
| `defaultValue`                                | 原方法返回 `null` 时，对外换成这个值（默认仍是 `null`）                              |

### 默认 key 怎么拼

没写 `key` 时，框架用：

`类名或 displayName` + `-` + `方法名` + `-` + `JSON.stringify(参数)`

继承 `Service` 且类名以 `Service` 结尾时，会用去掉后缀的 `displayName`（`ReportService` → `Report`），避免键里一长串后缀。参数会进 JSON，**别塞不可序列化或会抖的值**（`Date`、循环引用、每次不同的对象字面量），否则 key 对不上、等于没缓存。参数多或结构乱时，自己写 `key` 更稳。

### 并发与空结果

同一 key 打进来时，第一个用 `setIfNotExists` 占位去跑原方法，占位键大约 30 秒、执行中会续期；其它调用轮询等到占位消失，再读缓存（或拿到 `defaultValue`）。这是防缓存击穿用的，不是分布式锁业务语义——别拿它当通用锁。只要「这次并发共享、不长期缓存」，直接用上面的 `singleFlight`。

原方法返回 `null` 时**不会**把 `null` 写进缓存（避免把「没有」锁死太久）；调用方看到的是 `defaultValue`。真要缓存「明确没有」这类结果，需要你自己设计键或换手写 `cache.set`。

全站配置、特性开关这类**无参单例**结果，用固定字符串键最直接：

```typescript
class ConfigService extends Service {
  @remember({ key: 'app:public-config', duration: '5 minutes' })
  async loadPublicConfig() {
    return fetchPublicConfigFromDb();
  }
}
```

### 多套缓存

本机 memory 一套、共享 Redis 一套时：各 `new Caching(adapter)` 一次，再各调一次 `createRemember`。作用域按**实例**区分，没有 `fork()`。业务方法上挂哪份 `remember`，就进哪套存储。

::: warning
只挂**读多写少、可短暂过期**的查询。写库、发短信、扣库存这类有副作用的方法别加——缓存里会是旧结果。数据变了要失效时，自己 `cache.delete` 对应键，或换 key 版本（见上文「键怎么拼」）。
:::

## 下一步

- 服务注册与生命周期：[服务层](/zh/core/service)
- OAuth `state` 与 `store`：[OAuth2 客户端](/zh/web/auth/oauth2-client)
- 请求限速 / 尝试次数 / 时段额度 / 滥用的 `store`：[请求限速](/zh/web/security/rate-limit) · [尝试次数限制](/zh/web/security/attempt-limit) · [时段业务额度](/zh/web/security/quota) · [滥用防护](/zh/web/security/abuse)
- 鉴权里怎么用 session：[统一入口 Auth](/zh/web/auth/)
- Bearer 与 token 策略：[Bearer 策略](/zh/web/auth/auth-bearer-strategy)
