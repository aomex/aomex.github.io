---
outline: deep
---

# 缓存

登录后的会话、验证码、短时计算结果，往往要存一会儿、过期自动消失，下次请求就不用再查库。aomex 用一份共享的 `Caching`：数据落在本机内存、本地文件，或 [Redis](https://redis.io/docs/latest/)（多台机器共用的内存数据库）。业务代码和鉴权、滥用、OAuth 等插件传**同一实例**（配置名常见 `store`）。

类名保持 `Caching`，不要改成 `Cache`，以免和 TypeScript DOM / Web Cache API 的全局 `Cache` 撞名。实例变量推荐叫 `cache`。项目已经用 [快速安装](/zh/starting/installation) 拉起来的话，脚手架通常已经写好 `src/services/cache.service.ts`。服务怎么登记见 [服务层](/zh/core/service)。

## 装包并建组合根文件

在项目根目录执行。`@aomex/cache` 自带 memory / file 适配器；本机先用 memory，零依赖：

```bash
pnpm add @aomex/cache @aomex/common
```

**新建**（脚手架通常已有）`src/services/cache.service.ts`。这个文件只导出 `cache` 与 `remember`；登录会话、业务键前缀写在各自 Service 里，从这里 `import { cache }`：

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter()); // [!code highlight]
export const remember = createRemember(cache);
```

`get` / `set` / `delete` / `getAndDelete` / `singleFlight` 等接受字符串或 `CacheKey`。`get<T>(key)` 带上泛型后，返回值类型上是 `T | null`。过期时间是 `DurationInput`：毫秒数或可读字符串（`'7 days'`、`'30m'`、`'1.5 hours'`），见下文。

插件侧直接传这份实例：

```typescript
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

new Abuse({ store: cache, strategies: [] });
```

OAuth、会话策略同样传 `store: cache`，见 [OAuth2 客户端](/zh/web/auth/oauth2-client)、[统一入口 Auth](/zh/web/auth/)。

各插件里不要各自 `new Caching(adapter)`。在组合根创建一次后共享。多套存储（本机 memory + 共享 Redis）时再建第二份实例，并各自 `createRemember`。

## 先跑通一次写入和读取

在任意能 `import { cache }` 的 Service 或临时脚本里：

```typescript
import { cache } from '@/services/cache.service';

await cache.set('hello', { ok: true }, '1 minute');
const value = await cache.get<{ ok: boolean }>('hello');
const missing = await cache.get('not-exist', { ok: false });
const deleted = await cache.delete('hello');
```

- `set` 成功返回 `true`。不传第三参则不过期，要你自己 `delete`。
- `get` 未命中时默认是 `null`。第二个参数是默认值：上面 `missing` 会得到 `{ ok: false }`。
- `delete` 删掉了返回 `true`，键本来就不在则 `false`。

`set` 能存的类型包括字符串、数字、布尔、对象、数组、`Map`、`Set`、`bigint`、`Date`。读出来会按写入时的形状还原（例如 `Date` 仍是 `Date`）。

## 登录会话：签发、鉴权、退出

登录签发 token 后，把「token → 用户信息」写入缓存；鉴权读回；退出时 `delete`。键名用带版本的 `CacheKey` 前缀，发版换会话结构时改一处即可整批失效。这些方法放在 User / Auth 等 Service 里：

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

业务侧（登录 / 鉴权 / 退出）在路由 action 里按顺序调用。下面假设 `user` 已经查到：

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

Bearer 策略怎么签发 token，见 [Bearer 策略](/zh/web/auth/auth-bearer-strategy)。

## 换适配器：数据落在哪

业务代码通常只改构造时传入的适配器，读写 API 不变。

### 本机 memory

上面组合根用的就是 memory：零依赖、只活在当前进程，重启清空。适合本地开发和单测。多开几个 Node 进程时，彼此看不见对方的 session。

### 共享 Redis

[Redis](https://redis.io/docs/latest/) 把数据放在独立进程里，多台应用实例可以共用同一份 session、限流计数。本机可用 Docker 起一个（映像与端口以 Redis 文档为准）：

```bash
docker run --rm -p 6379:6379 redis:7
```

再装适配器。`ioredis` 已随包装好，构造参数就是 [ioredis 的 `RedisOptions`](https://github.com/redis/ioredis)：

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

`getAndDelete` 对齐 Redis `GETDEL`，需要 Redis **6.2 及以上**。连不上时，第一次 `get` / `set` 会失败；核对 host、port，以及本机 Redis 是否已启动。

### 单机文件

[SQLite](https://www.sqlite.org/docs.html) 是嵌进进程的本地数据库。`@aomex/cache/file` 用它把缓存写到一个文件里，重启后还在。构造时必须给路径；`timeout` 是等待写锁的毫秒数，默认 `5000`，多进程共用同一文件时再调大：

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

`filename` 传 `':memory:'` 则用内存库，进程退出即丢。目录不存在时适配器会建。

## 键怎么拼：CacheKey

`cache.key(...)`（或静态 `CacheKey.key(...)`）返回的是 `CacheKey`：片段用 `:` 拼接，可以继续 `.key` / `.keyHash` / `.toHash()`。`cache.get` / `set` 等直接吃它。

```typescript
import { cache } from '@/services/cache.service';

cache.key('user', 1); // user:1
cache.key('user').key(1); // 同上
cache.key('user').keyHash(1); // user:<md5('1')>，前缀可读
cache.key('user', 1).toHash(); // <md5('user:1')>
cache.keyHash('user', 1); // 同上，整键哈希
```

不经过 `cache` 实例时，用 `CacheKey.key('user', 1)` / `CacheKey.keyHash('user', 1)`，结果一样。

| 写法 | 得到什么 |
| --- | --- |
| `cache.key('a', 1)` | 可读键 `a:1` |
| `prefix.key(id)` | 在已有 `CacheKey` 前缀后再拼一段 |
| `cache.key('a').keyHash(id)` | 前缀保留，只哈希本次参数 |
| `cache.key(...).toHash()` / `cache.keyHash(...)` | 整段 MD5，无可读前缀 |

片段过长、含奇怪字符、或不想在 Redis 里露出明文时用哈希；日常业务键留可读前缀更方便排查。

在对应 Service 里用 `protected readonly` 集中业务前缀，方法里再 `.key(token)` / `.key(id)`。把版本号写进前缀（`v1` → `v2`）等于不重名地废弃旧 session：

```typescript
protected readonly loginTokenKey = cache.key('login-token', 'v2');
```

## 时长 DurationInput

过期时间不必再手写 `60_000`。`set` / `setIfNotExists` / `setIfExists` / `expire`，以及 `@remember` 的 `duration`，都接受：

- **number**：毫秒
- **字符串**：数字 + 单位，空格可选——`'30m'`、`'1 hour'`、`'7 days'`

常用单位：`ms` / `s`（`sec` / `second`）/ `m`（`min` / `minute`）/ `h`（`hr` / `hour`）/ `d`（`day`）/ `w`（`week`）/ `month` / `y`（`year`）。`month` 按 30 天、`year` 按 365 天。也可直接 `import { parseDuration } from '@aomex/common'`，在别处把可读时长换成毫秒。

第二参数是可选取整：默认 `false` 保持精确值；`'ceil'` / `'floor'` / `'round'` 分别向上、向下、四舍五入到整数毫秒。原子过期、限流窗口这类只要正整数时，传 `'ceil'` 即可。

```typescript
import { parseDuration } from '@aomex/common';
import { cache } from '@/services/cache.service';

await cache.set('session', { userId: 1 }, '7 days');
await cache.setIfNotExists('lock:job-1', '1', '30 seconds');
await cache.expire('session', '1 hour');

parseDuration('1.5ms'); // 1.5
parseDuration('1.5ms', 'ceil'); // 2
```

写错单位（例如 `'7天'`）会在调用时抛错，键不会被改掉。

## exists：只要有没有

只想知道某个键在不在、不必把值读出来解码时，用 `exists`。返回 `boolean`，同样接受字符串或 `CacheKey`。

```typescript
import { cache } from '@/services/cache.service';

const loginTokenKey = cache.key('login-token', 'v1');
const key = loginTokenKey.key(token);
if (await cache.exists(key)) {
  // 会话还在，再决定要不要 get 详情
}
```

`get` 未命中时是 `null`，并把值反序列化一遍；`exists` 只问这个键还在吗。适合占位标记、锁是否还握着、或先探一下再决定要不要拉大对象。

先 `exists` 再 `get`，两步之间别人可能删掉或改掉键，别拿它当严谨的事务条件。抢锁、幂等用下面的 `setIfNotExists`；一次性消费见 `getAndDelete`。

## getAndDelete：读完即删

做一次性凭证时用 `getAndDelete`：取出并删除一次完成，对齐 Redis `GETDEL`。并发两路同时调，只有一方能拿到值，另一边是 `null`（或你传的默认值）。

常见场景：OAuth `state`、邮件验证码、短时下载票——读到就必须作废，防止重放。

```typescript
import { cache } from '@/services/cache.service';

const ticket = await cache.getAndDelete<{ userId: number }>(
  cache.key('email-verify', code),
);
if (!ticket) {
  ctx.throw(400, '验证码无效或已使用');
}
```

可选第二参数当默认值，未命中时返回它，例如 `cache.getAndDelete(key, null)`。先 `get` 再 `delete` 时，两步之间别人可以再读一次同一键。

## setIfNotExists / setIfExists

`setIfNotExists`（对齐 Redis `SET … NX`）仅在 key **不存在**时写入，用来做分布式锁、幂等「只处理一次」。TTL 要覆盖任务最坏耗时，否则锁过期后可能被第二个 worker 抢走。成功返回 `true`，键已存在返回 `false`。

```typescript
import { cache } from '@/services/cache.service';

const lockKey = cache.key('job-lock', jobId);
const ok = await cache.setIfNotExists(lockKey, '1', '30 seconds');
if (!ok) {
  return;
}
```

`setIfExists`（对齐 `SET … XX`）相反：只有 key **已存在**才更新，不存在则返回 `false`、不会新建——适合刷新已有会话 / 挑战，避免把已删或已过期的键复活。

```typescript
import { cache } from '@/services/cache.service';

const updated = await cache.setIfExists(sessionKey, nextPayload, '7 days');
if (!updated) {
  return;
}
```

旧名 `setNX` 仍能调用，新代码请一律用 `setIfNotExists`。

## increment：计数，并可带上过期

`increment` 适合验证码错误次数、固定窗口计数。不传第二参时只改数字，和 Redis `INCR` 一样：键不存在时先当成 `0` 再加一，返回加完后的数字。

```typescript
import { cache } from '@/services/cache.service';

const n = await cache.increment(cache.key('page-hit', 'home'));
```

固定窗口（首次失败起算 15 分钟）把过期写在同一次调用里。下面这段贴进已经拿到 `phone` 的路由 action。`durationOnCreate` 只在加一结果为 **1** 时设 TTL，之后再加一只改数字、已有过期不动。时长可写毫秒或 `'15 minutes'`；必须能收成**非负整数毫秒**，小数毫秒、负数会在加一前失败，原值不变。`durationOnCreate` 与 `durationOnIncrement` **不能同时传**。

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnCreate: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

每次失败都要把窗口往后推（滑动窗口）时，用 `durationOnIncrement`：每一次加一都重设这段过期，加一和这次过期在同一次调用里完成。

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnIncrement: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

不传过期选项时，加一 / 减一会保留已有 TTL，不会因为改数字把过期清掉。

## decrement：减一

窗口过后要减计数（例如每日额度慢慢恢复）时用 `decrement`。它没有过期选项，只改数字。键不存在时先当成 `0` 再减一，可能得到负数。

```typescript
import { cache } from '@/services/cache.service';

const quotaKey = cache.key('daily-quota', userId);
await cache.decrement(quotaKey);
```

## expire 和 ttl：改过期、看还剩多久

某个键已经写进去了，只想改还能活多久时用 `expire`。键不存在返回 `false`，不会新建。

```typescript
import { cache } from '@/services/cache.service';

const ok = await cache.expire(cache.key('login-token', 'v1').key(token), '1 hour');
```

`ttl` 看剩余生存时间，单位**毫秒**：

- 键不存在：`-2`
- 键在、但没设过期：`-1`
- 已设过期：剩余毫秒数

```typescript
await cache.set('session', { userId: 1 }, '1 minute');
const left = await cache.ttl('session');
```

`increment` 的窗口过期请写在 `durationOnCreate` / `durationOnIncrement` 里，不必加一后再补一次 `expire`。

## 列表：leftPush / rightPop

要把若干条记录推进一个队列（最新的在左边），用 `leftPush`；从右边弹出最旧的一条用 `rightPop`。键已存在但不是列表时会失败。`leftPush` 一个值都不传时返回 `false`。

```typescript
import { cache } from '@/services/cache.service';

const feedKey = cache.key('user-feed', userId);
await cache.leftPush(feedKey, { id: 2, title: '第二条' });
await cache.leftPush(feedKey, { id: 3, title: '第三条' }, { id: 4, title: '第四条' });
const oldest = await cache.rightPop<{ id: number; title: string }>(feedKey);
```

空列表时 `rightPop` 得到 `null`。

## deleteAll：清空当前适配器里的全部键

测试收尾、或本机要丢掉全部缓存时用 `deleteAll`。Redis 适配器会清当前库（若配了 `keyPrefix` 则只清带此前缀的键）。生产慎用，会把 session、限流计数一并清掉。

```typescript
import { cache } from '@/services/cache.service';

await cache.deleteAll();
```

## atomic：多键一次提交

`cache.atomic(flow, keys, argv?)` 一次往返跑完一整段步骤：整段成功才提交，中途抛错则这次写入作废。memory / file / Redis 适配器都支持。读写的是存储里的**原始字符串**（与 `increment` 一致），不走 `get` / `set` 那套 JSON 编解码——数字请自己 `String` / `Number`。

先用 `defineAtomicFlow` 声明键名、参数名和步骤；执行时 `keys` / `argv` 必须带上声明过的每个名字。参数里的数字会按十进制转成字符串。

一次性抢锁（键不存在才写入，并带过期）：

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

`step.return` 必须给出字符串，或给出对象（框架会序列化成 JSON 字符串）。上面用对象，所以业务侧再 `JSON.parse`。

同一键上要存多个字段（计数、凭证）用哈希步骤。`hSet` 没有该键时会创建哈希；已有键的 TTL 不变。`hGet` / `hGetDel` 字段不存在为 `null`，也不会凭空建键。`hGetDel` 取走并删除该字段；删掉最后一个字段时整键消失。键上已经是普通字符串时再做哈希读写，会抛类型错误并整段失败。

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

限流滑动窗口常用有序集合：先丢掉窗口外的成员，再写入当前请求，再数还剩几条。窗口左边界用 `step.sub` 从当前时刻减去窗口毫秒。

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

键不存在才写入用上面的 `setNx`。键**已经存在**才更新、不复活过期键，用 `setXx`。读出当前值用 `get`；直接覆盖写入用 `set`（第三参是毫秒过期，会盖掉已有 TTL）：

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

不管键在不在都覆盖时，把上面的 `setXx` 换成 `step.set('session', step.argv('payload'), 60_000)`。第三参仍是毫秒，会盖掉已有 TTL。

取出并删除用 `getDel`；删键用 `del`。计数加减用 `incr` / `decr`，剩余毫秒用 `pttl`（不存在 `-2`，没过期 `-1`），重设过期用 `pexpire`。数值相加减分别用 `step.add` / `step.sub`（滑动窗口例子里已经用了 `sub`）：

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

当前值必须等于预期才改、才删（乐观锁）用 `compareAndSet` / `compareAndDel`。比较的是规范字符串：`null` 只匹配不存在的键，数字 `1` 只匹配 `"1"`。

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

等于预期才删用 `compareAndDel`。取出并删除整键用 `getDel`；减一用 `decr`：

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

哈希字段取走用 `hGetDel`。有序集合按名次丢掉最旧成员用 `zRemRangeByRank`；`zRange` 只取出区间里的**第一个** member（空则为 `null`），不会返回整段列表：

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

条件分支用 `when`：第二段是成立才跑的步骤，可选第三段是不成立时跑的。局部变量用 `assign`。比较还有 `ne` / `gt` / `lt` / `gte` / `lte` / `and` / `or`。字面量可用 `step.lit`。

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

删整键用 `step.del('tmp')`。流程没有 `argv` 时，`cache.atomic` 只传 `flow` 和 `keys` 即可。`keys` / `argv` 少写一个声明过的名字，调用会立刻抛错。

业务上更常见的是直接用已封装好的 [请求限速](/zh/web/security/rate-limit)、[尝试次数限制](/zh/web/security/attempt-limit)、[时段业务额度](/zh/web/security/quota)、[滥用防护](/zh/web/security/abuse)——它们内部已经走 `atomic`。自己拼流程前，先确认单键 `setIfNotExists` / `getAndDelete` 够不够用。

## singleFlight：并发只跑一次

同一 key 上很多人同时要现算一份结果（拉 JWKS、打一次贵接口），又不想把结果长期塞进缓存时，用 `singleFlight`：第一个进 `factory`，其余等共享结果。这次并发结束后不留长期缓存，下次再调会重新算。

```typescript
import { cache } from '@/services/cache.service';

async function loadJwks() {
  return cache.singleFlight(cache.key('jwks'), async () => { // [!code focus:4]
    return fetchJwksFromIdp();
  });
}
```

`@remember` 是单飞再加上按 `duration` 写入长期缓存；`singleFlight` 只要这次并发共享，算完就散。持锁大约 30 秒、执行中会续期。失败时等待方会收到同一错误。执行方崩溃且没写出结果时，等待方会重新竞争（有轮次上限）。

多实例时 key 要落在共享适配器（如 Redis）上，单飞才跨进程生效；本机 memory 只护住当前进程。

## 缓存装饰器

业务方法里反复写「先 get → 没有再算 → set」很啰嗦，同一 key 并发打进来还会算很多次。`createRemember` 做出一个方法装饰器 `@remember`：命中直接返回；未命中才跑原方法并写入。同一 key 并发时只让一个执行，其余等结果（占位大约 30 秒、执行中会续期）。

装饰器绑在具体 `Caching` 实例上——`createRemember(cache)`，不能传适配器或类构造函数。本页开头的 `src/services/cache.service.ts` 已经导出了 `remember`，业务 Service 直接 import 即可。

### 挂到业务方法

方法必须是 **async**（返回 Promise）。只传时长时，等于缓存多久（`DurationInput`）：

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

要自定义 key 或缺省值时改传对象。`duration` 仍是写入后的过期时间：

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

| 写法 | 干什么 |
| --- | --- |
| `@remember('1 minute')` / `@remember(60_000)` | 只定过期时间；key 用默认规则 |
| `duration` | 必填（对象写法里）；缓存多久 |
| `key: '固定串'` | 整方法共用一个键（无参、全站单例结果）；必须传普通字符串，不要传 `CacheKey` 实例 |
| `key: (...args) => string` | 按参数拼键；`this` 仍是业务实例 |
| `defaultValue` | 原方法返回 `null` 时，对外换成这个值（默认仍是 `null`） |

### 默认 key 怎么拼

没写 `key` 时，框架用：

`类名或 displayName` + `-` + `方法名` + `-` + `JSON.stringify(参数)`

继承 `Service` 且类名以 `Service` 结尾时，会用去掉后缀的名字（`ReportService` → `Report`），避免键里一长串后缀。参数会进 JSON，别塞不可序列化或会抖的值（`Date`、循环引用、每次不同的对象字面量），否则 key 对不上、等于没缓存。参数多或结构乱时，自己写 `key` 更稳。

### 并发与空结果

同一 key 打进来时，第一个先占位去跑原方法；其它调用等到占位消失，再读缓存（或拿到 `defaultValue`）。这是防缓存击穿用的，别拿它当通用分布式锁。只要这次并发共享、不长期缓存，直接用上面的 `singleFlight`。

原方法返回 `null` 时不会把 `null` 写进缓存（避免把「没有」锁死太久）；调用方看到的是 `defaultValue`。真要缓存「明确没有」这类结果，需要你自己设计键或换手写 `cache.set`。

全站配置、特性开关这类无参单例结果，用固定字符串键最直接：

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

### 多套缓存

本机 memory 一套、共享 Redis 一套时：各 `new Caching(adapter)` 一次，再各调一次 `createRemember`。作用域按实例区分。业务方法上挂哪份 `remember`，就进哪套存储。

只挂读多写少、可短暂过期的查询。写库、发短信、扣库存这类有副作用的方法别加——缓存里会是旧结果。数据变了要失效时，自己 `cache.delete` 对应键，或换 key 版本（见上文「键怎么拼」）。
