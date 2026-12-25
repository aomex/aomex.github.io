---
outline: deep
---

# Кэш

Сессия после входа, коды подтверждения и короткие результаты вычислений часто нужно подержать немного, а потом дать им истечь самим, чтобы следующий запрос не бил в базу. aomex использует один общий `Caching`: данные лежат в локальной памяти, локальном файле или в [Redis](https://redis.io/docs/latest/) (памятная база, которую могут делить несколько машин). Бизнес-код и плагины вроде auth, abuse и OAuth передают **тот же экземпляр** (опцию часто называют `store`).

Имя класса оставляй `Caching`, не переименовывай в `Cache`, иначе оно столкнётся с глобальным `Cache` из TypeScript DOM / Web Cache API. Экземпляр обычно называют `cache`. Если проект уже поднят через [быструю установку](/ru/starting/installation), скаффолд обычно уже записал `src/services/cache.service.ts`. Как регистрировать сервисы: [сервисный слой](/ru/core/service).

## Поставь пакеты и создай файл корня композиции

Выполни из корня проекта. В `@aomex/cache` уже есть адаптеры memory / file; локально начни с memory, без лишних зависимостей:

```bash
pnpm add @aomex/cache @aomex/common
```

**Создай** (скаффолд обычно уже содержит) `src/services/cache.service.ts`. Этот файл экспортирует только `cache` и `remember`; сессии входа и префиксы бизнес-ключей живут в своих Service, которые `import { cache }` отсюда:

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter()); // [!code highlight]
export const remember = createRemember(cache);
```

`get` / `set` / `delete` / `getAndDelete` / `singleFlight` принимают строку или `CacheKey`. После дженерика `get<T>(key)` тип результата — `T | null`. Срок жизни — `DurationInput`: миллисекунды или читаемая строка (`'7 days'`, `'30m'`, `'1.5 hours'`), см. ниже.

Плагины принимают этот экземпляр напрямую:

```typescript
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

new Abuse({ store: cache, strategies: [] });
```

OAuth и стратегии сессии тоже передают `store: cache`; см. [OAuth2-клиент](/ru/web/auth/oauth2-client) и [вход Auth](/ru/web/auth/).

Не делай `new Caching(adapter)` в каждом плагине. Создай один раз в корне композиции и дели. Когда нужны два хранилища (локальный memory + общий Redis), создай второй экземпляр и для каждого вызови `createRemember`.

## Один раз запиши и прочитай

В любом Service или временном скрипте, который может `import { cache }`:

```typescript
import { cache } from '@/services/cache.service';

await cache.set('hello', { ok: true }, '1 minute');
const value = await cache.get<{ ok: boolean }>('hello');
const missing = await cache.get('not-exist', { ok: false });
const deleted = await cache.delete('hello');
```

- `set` при успехе возвращает `true`. Без третьего аргумента ключ не истекает; удаляешь сам через `delete`.
- `get` при промахе по умолчанию `null`. Второй аргумент — значение по умолчанию: `missing` выше станет `{ ok: false }`.
- `delete` возвращает `true`, если ключ удалили, и `false`, если ключа не было.

`set` умеет хранить строки, числа, булевы, объекты, массивы, `Map`, `Set`, `bigint` и `Date`. При чтении значения возвращаются в той форме, в какой писали (например `Date` остаётся `Date`).

## Сессия входа: выдача, аутентификация, выход

После того как вход выдал token, запиши в кэш «token → данные пользователя»; аутентификация читает обратно; выход делает `delete`. Имя ключа — префикс `CacheKey` с версией: при релизе, который меняет форму сессии, правишь одно место и инвалидируешь пачку. Эти методы положи в Service User / Auth:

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

Бизнес (вход / аутентификация / выход) вызывает их по порядку из action маршрута. Фрагмент ниже предполагает, что `user` уже найден:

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

Как стратегия Bearer выдаёт token: [стратегия Bearer](/ru/web/auth/auth-bearer-strategy).

## Смени адаптер: где лежат данные

Бизнес-код обычно меняет только адаптер при конструировании; API чтения/записи остаётся тем же.

### Локальный memory

Корень композиции выше использует memory: без лишних зависимостей, живёт только в текущем процессе, после рестарта пусто. Подходит для локальной разработки и юнит-тестов. Несколько процессов Node не видят сессии друг друга.

### Общий Redis

[Redis](https://redis.io/docs/latest/) держит данные в отдельном процессе, поэтому несколько экземпляров приложения могут делить одни сессии и счётчики лимитов. Локально можно поднять через Docker (образ и порт — по документации Redis):

```bash
docker run --rm -p 6379:6379 redis:7
```

Затем поставь адаптер. `ioredis` уже идёт с пакетом; параметры конструктора — [ioredis `RedisOptions`](https://github.com/redis/ioredis):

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

`getAndDelete` соответствует Redis `GETDEL` и требует Redis **6.2 и новее**. Если соединение не удалось, первый `get` / `set` упадёт; проверь host, port и что Redis локально запущен.

### Файл на одной машине

[SQLite](https://www.sqlite.org/docs.html) — локальная база, встроенная в процесс. `@aomex/cache/file` пишет кэш в файл, значения переживают рестарт. При конструировании обязателен путь; `timeout` — сколько миллисекунд ждать write lock, по умолчанию `5000`; увеличь, когда несколько процессов делят один файл:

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

`filename` со значением `':memory:'` — база в памяти, пропадает при выходе процесса. Если каталога нет, адаптер его создаст.

## Как собирать ключ: CacheKey

`cache.key(...)` (или статический `CacheKey.key(...)`) возвращает `CacheKey`: фрагменты склеиваются через `:`, дальше можно вызывать `.key` / `.keyHash` / `.toHash()`. `cache.get` / `set` принимают его напрямую.

```typescript
import { cache } from '@/services/cache.service';

cache.key('user', 1); // user:1
cache.key('user').key(1); // то же, что выше
cache.key('user').keyHash(1); // user:<md5('1')>, префикс остаётся читаемым
cache.key('user', 1).toHash(); // <md5('user:1')>
cache.keyHash('user', 1); // то же, хеш всего ключа
```

Без экземпляра `cache` используй `CacheKey.key('user', 1)` / `CacheKey.keyHash('user', 1)`; результат тот же.

| Вызов | Что получается |
| --- | --- |
| `cache.key('a', 1)` | читаемый ключ `a:1` |
| `prefix.key(id)` | дописать фрагмент к уже существующему префиксу `CacheKey` |
| `cache.key('a').keyHash(id)` | префикс оставить, хешировать только этот аргумент |
| `cache.key(...).toHash()` / `cache.keyHash(...)` | MD5 всего ключа, без читаемого префикса |

Хеш используй, когда фрагмент длинный, содержит странные символы или не хочешь светить plaintext в Redis. Повседневные бизнес-ключи проще отлаживать с читаемым префиксом.

В соответствующем Service собери бизнес-префиксы через `protected readonly`, а в методах вызывай `.key(token)` / `.key(id)`. Версия в префиксе (`v1` → `v2`) снимает старые сессии без столкновения имён:

```typescript
protected readonly loginTokenKey = cache.key('login-token', 'v2');
```

## Длительность DurationInput

Срок жизни не нужно писать руками как `60_000`. `set` / `setIfNotExists` / `setIfExists` / `expire` и `duration` у `@remember` принимают:

- **number**: миллисекунды
- **строка**: число + единица, пробел необязателен — `'30m'`, `'1 hour'`, `'7 days'`

Частые единицы: `ms` / `s` (`sec` / `second`) / `m` (`min` / `minute`) / `h` (`hr` / `hour`) / `d` (`day`) / `w` (`week`) / `month` / `y` (`year`). `month` — 30 дней, `year` — 365 дней. Можно также `import { parseDuration } from '@aomex/common'` и в другом месте превратить читаемую длительность в миллисекунды.

Второй аргумент — необязательное округление: по умолчанию `false` оставляет точное значение; `'ceil'` / `'floor'` / `'round'` округляют вверх, вниз или до ближайшего целого числа миллисекунд. Когда атомарное истечение или окно лимита хотят только положительное целое, передай `'ceil'`.

```typescript
import { parseDuration } from '@aomex/common';
import { cache } from '@/services/cache.service';

await cache.set('session', { userId: 1 }, '7 days');
await cache.setIfNotExists('lock:job-1', '1', '30 seconds');
await cache.expire('session', '1 hour');

parseDuration('1.5ms'); // 1.5
parseDuration('1.5ms', 'ceil'); // 2
```

Неверная единица (например `'7дней'`) бросает ошибку при вызове; ключ не меняется.

## exists: только «есть ли ключ»

Когда нужно знать лишь, существует ли ключ, и не хочется декодировать значение, используй `exists`. Возвращает `boolean` и по-прежнему принимает строку или `CacheKey`.

```typescript
import { cache } from '@/services/cache.service';

const loginTokenKey = cache.key('login-token', 'v1');
const key = loginTokenKey.key(token);
if (await cache.exists(key)) {
  // сессия ещё есть; реши, нужно ли get деталей
}
```

`get` при промахе даёт `null` и десериализует значение; `exists` только спрашивает, жив ли ещё ключ. Удобно для флага-заглушки, проверки, держится ли ещё lock, или пробы перед вытягиванием большого объекта.

`exists`, затем `get` могут гоняться: между шагами другой вызов может удалить или изменить ключ. Не считай эту пару строгим условием транзакции. Для lock и идемпотентности бери `setIfNotExists` ниже; одноразовое потребление — `getAndDelete`.

## getAndDelete: прочитал и удалил

Для одноразовых учётных данных используй `getAndDelete`: взять и удалить за один шаг, как Redis `GETDEL`. Два параллельных вызова — значение получит только один; второй получит `null` (или переданное значение по умолчанию).

Частые случаи: OAuth `state`, коды из писем, короткие билеты на скачивание — после чтения их нужно аннулировать, чтобы нельзя было воспроизвести.

```typescript
import { cache } from '@/services/cache.service';

const ticket = await cache.getAndDelete<{ userId: number }>(
  cache.key('email-verify', code),
);
if (!ticket) {
  ctx.throw(400, 'Код недействителен или уже использован');
}
```

Необязательный второй аргумент — значение по умолчанию при промахе, например `cache.getAndDelete(key, null)`. Если сделать `get`, затем `delete`, между шагами другой вызов может снова прочитать тот же ключ.

## setIfNotExists / setIfExists

`setIfNotExists` (как Redis `SET … NX`) пишет только когда ключа **нет**. Для распределённого lock или идемпотентности «обработать один раз». TTL должен покрывать худшее время задачи, иначе после истечения lock может забрать второй worker. Успех возвращает `true`; если ключ уже есть — `false`.

```typescript
import { cache } from '@/services/cache.service';

const lockKey = cache.key('job-lock', jobId);
const ok = await cache.setIfNotExists(lockKey, '1', '30 seconds');
if (!ok) {
  return;
}
```

`setIfExists` (как `SET … XX`) наоборот: обновляет только когда ключ **уже есть**. Если ключа нет, возвращает `false` и не создаёт — удобно обновлять существующую сессию / challenge, не воскрешая удалённый или истёкший ключ.

```typescript
import { cache } from '@/services/cache.service';

const updated = await cache.setIfExists(sessionKey, nextPayload, '7 days');
if (!updated) {
  return;
}
```

Старое имя `setNX` всё ещё работает; в новом коде всегда `setIfNotExists`.

## increment: счётчик, можно с истечением

`increment` подходит для числа неверных кодов и счётчиков фиксированного окна. Без второго аргумента меняет только число, как Redis `INCR`: отсутствующий ключ считается `0`, затем увеличивается, и возвращается новое число.

```typescript
import { cache } from '@/services/cache.service';

const n = await cache.increment(cache.key('page-hit', 'home'));
```

Фиксированное окно (15 минут с первой ошибки) пишет истечение в том же вызове. Фрагмент ниже вставь в action маршрута, где уже есть `phone`. `durationOnCreate` ставит TTL только когда результат increment равен **1**; дальнейшие increment меняют только число и не трогают уже стоящее истечение. Длительность можно задать миллисекундами или `'15 minutes'`; она должна сводиться к **неотрицательному целому числу миллисекунд**. Дробные миллисекунды или отрицательное значение падают до increment, старое значение остаётся. `durationOnCreate` и `durationOnIncrement` **нельзя передавать вместе**.

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnCreate: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

Когда каждая ошибка должна сдвигать окно вперёд (скользящее окно), используй `durationOnIncrement`: каждый increment заново ставит это истечение, increment и истечение выполняются в одном вызове.

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnIncrement: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

Без опций истечения increment / decrement сохраняют уже стоящий TTL; смена числа истечение не сбрасывает.

## decrement: минус один

Когда после окна счётчик должен уменьшаться (например дневная квота медленно восстанавливается), используй `decrement`. Опций истечения нет; меняется только число. Отсутствующий ключ считается `0`, затем уменьшается, поэтому результат может быть отрицательным.

```typescript
import { cache } from '@/services/cache.service';

const quotaKey = cache.key('daily-quota', userId);
await cache.decrement(quotaKey);
```

## expire и ttl: сменить истечение, посмотреть остаток

Когда ключ уже записан и нужно только сменить, сколько он ещё живёт, используй `expire`. Отсутствующий ключ возвращает `false` и не создаётся.

```typescript
import { cache } from '@/services/cache.service';

const ok = await cache.expire(cache.key('login-token', 'v1').key(token), '1 hour');
```

`ttl` — оставшееся время жизни в **миллисекундах**:

- ключа нет: `-2`
- ключ есть, истечение не задано: `-1`
- истечение задано: оставшиеся миллисекунды

```typescript
await cache.set('session', { userId: 1 }, '1 minute');
const left = await cache.ttl('session');
```

Истечение окна у `increment` пиши в `durationOnCreate` / `durationOnIncrement`; второй `expire` после increment не нужен.

## Списки: leftPush / rightPop

Чтобы положить несколько записей в очередь (новые слева), используй `leftPush`; снять самую старую справа — `rightPop`. Если ключ есть, но это не список, вызов падает. `leftPush` без значений возвращает `false`.

```typescript
import { cache } from '@/services/cache.service';

const feedKey = cache.key('user-feed', userId);
await cache.leftPush(feedKey, { id: 2, title: 'Вторая' });
await cache.leftPush(feedKey, { id: 3, title: 'Третья' }, { id: 4, title: 'Четвёртая' });
const oldest = await cache.rightPop<{ id: number; title: string }>(feedKey);
```

На пустом списке `rightPop` даёт `null`.

## deleteAll: очистить все ключи текущего адаптера

Хвост тестов или локальное «сбросить весь кэш» — `deleteAll`. Redis-адаптер чистит текущую базу (или только ключи с `keyPrefix`, если он задан). В проде осторожно: вместе сотрутся сессии и счётчики лимитов.

```typescript
import { cache } from '@/services/cache.service';

await cache.deleteAll();
```

## atomic: несколько ключей за один commit

`cache.atomic(flow, keys, argv?)` за один round trip выполняет целую последовательность: последовательность коммитится только если каждый шаг успешен; throw посередине отменяет эту запись. Адаптеры memory / file / Redis это поддерживают. Чтение и запись используют **сырые строки** в хранилище (как `increment`), а не JSON encode/decode у `get` / `set` — числа сам преобразуй через `String` / `Number`.

Сначала объяви имена ключей, имена аргументов и шаги через `defineAtomicFlow`. Во время выполнения `keys` / `argv` должны содержать каждое объявленное имя. Числа в аргументах становятся десятичными строками.

Одноразовый lock (писать только если ключа нет, с истечением):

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

`step.return` должен дать строку или объект (фреймворк сериализует его в JSON-строку). Пример выше использует объект, поэтому бизнес-сторона делает `JSON.parse`.

Чтобы на одном ключе хранить несколько полей (счётчик, учётные данные), используй hash-шаги. `hSet` создаёт хеш, если ключа нет; TTL существующего ключа не меняется. `hGet` / `hGetDel` дают `null`, если поля нет, и не создают ключ из ничего. `hGetDel` забирает поле и удаляет его; удаление последнего поля снимает весь ключ. Hash-чтение/запись по ключу, где уже лежит обычная строка, бросает ошибку типа и валит весь flow.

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

Скользящее окно лимита часто использует sorted set: выбросить члены вне окна, записать текущий запрос, затем посчитать, сколько осталось. Левую границу окна даёт `step.sub`: текущее время минус окно в миллисекундах.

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

Писать только если ключа нет — `setNx` выше. Обновлять только если ключ **уже есть**, не воскрешая истёкший ключ, — `setXx`. Прочитать текущее значение — `get`; перезаписать — `set` (третий аргумент — истечение в миллисекундах, он заменяет уже стоящий TTL):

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

Чтобы перезаписать независимо от того, есть ли ключ, замени `setXx` выше на `step.set('session', step.argv('payload'), 60_000)`. Третий аргумент по-прежнему миллисекунды и заменяет уже стоящий TTL.

Взять и удалить — `getDel`; удалить ключ — `del`. Счёт вверх / вниз — `incr` / `decr`; оставшиеся миллисекунды — `pttl` (нет ключа `-2`, нет истечения `-1`); заново поставить истечение — `pexpire`. Сложение и вычитание чисел — `step.add` / `step.sub` (пример скользящего окна уже использует `sub`):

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

Менять или удалять только когда текущее значение равно ожидаемому (оптимистичный lock) — `compareAndSet` / `compareAndDel`. Сравнение идёт по канонической строке: `null` совпадает только с отсутствующим ключом; число `1` совпадает только с `"1"`.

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

Удалять только при равенстве — `compareAndDel`. Взять и удалить весь ключ — `getDel`; минус один — `decr`:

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

Забрать поле хеша — `hGetDel`. Выбросить самые старые члены sorted set по рангу — `zRemRangeByRank`; `zRange` возвращает только **первый** member в диапазоне (пусто — `null`), а не весь список:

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

Ветвление — `when`: вторая часть — шаги, которые выполняются, когда условие истинно; необязательная третья — когда ложно. Локальные переменные — `assign`. Другие сравнения: `ne` / `gt` / `lt` / `gte` / `lte` / `and` / `or`. Литералы можно задать через `step.lit`.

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

Удалить весь ключ — `step.del('tmp')`. Если у flow нет `argv`, `cache.atomic` нужны только `flow` и `keys`. Если в `keys` / `argv` нет объявленного имени, вызов сразу бросает ошибку.

В бизнесе чаще используют уже обёрнутые [ограничение частоты](/ru/web/security/rate-limit), [лимит попыток](/ru/web/security/attempt-limit), [квоту](/ru/web/security/quota) и [защиту от злоупотреблений](/ru/web/security/abuse) — внутри они уже ходят через `atomic`. Прежде чем собирать flow самому, сначала проверь, хватит ли одноключевых `setIfNotExists` / `getAndDelete`.

## singleFlight: параллельные вызовы считают один раз

Когда много вызовов на один ключ должны сейчас посчитать результат (забрать JWKS, ударить в дорогой API), и не хочется класть этот результат в кэш надолго, используй `singleFlight`: первый вызов входит в `factory`; остальные ждут общий результат. После этой пачки ничего не остаётся в долгом кэше; следующий вызов считает снова.

```typescript
import { cache } from '@/services/cache.service';

async function loadJwks() {
  return cache.singleFlight(cache.key('jwks'), async () => { // [!code focus:4]
    return fetchJwksFromIdp();
  });
}
```

`@remember` — это single-flight плюс долгая запись в кэш по `duration`; `singleFlight` только делит эту пачку, после расчёта расходится. Lock держится около 30 секунд и продлевается, пока идёт выполнение. При ошибке ждущие получают ту же ошибку. Если исполнитель упал, не записав результат, ждущие снова конкурируют (есть лимит раундов).

Между инстансами ключ должен жить на общем адаптере (например Redis), иначе single-flight не работает между процессами; локальный memory покрывает только текущий процесс.

## Декоратор кэша

Писать «сначала get → если нет, посчитать → set» в каждом бизнес-методе шумно, а параллельные попадания на тот же ключ всё равно считают много раз. `createRemember` делает декоратор метода `@remember`: попадание сразу возвращает; промах запускает исходный метод и пишет. Параллельные вызовы на один ключ пускают одного; остальные ждут результат (заглушка около 30 секунд, продлевается, пока идёт выполнение).

Декоратор привязан к конкретному экземпляру `Caching` — `createRemember(cache)`. Нельзя передать адаптер или конструктор класса. `src/services/cache.service.ts` в начале этой страницы уже экспортирует `remember`; бизнес-Service просто импортируют.

### Повесь на бизнес-метод

Метод должен быть **async** (возвращает Promise). Одна длительность значит, сколько кэшировать (`DurationInput`):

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

Когда нужен свой ключ или значение по умолчанию, передай объект. `duration` по-прежнему истечение после записи:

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

| Вызов | Что делает |
| --- | --- |
| `@remember('1 minute')` / `@remember(60_000)` | задать только истечение; ключ по правилу по умолчанию |
| `duration` | обязателен в объектной форме; сколько кэшировать |
| `key: 'фиксированная-строка'` | весь метод делит один ключ (без аргументов, один результат на весь сайт); должна быть обычная строка, не экземпляр `CacheKey` |
| `key: (...args) => string` | собрать ключ из аргументов; `this` по-прежнему бизнес-экземпляр |
| `defaultValue` | когда исходный метод вернул `null`, снаружи видно это значение (по умолчанию всё ещё `null`) |

### Как собирается ключ по умолчанию

Когда `key` не задан, фреймворк использует:

`имя класса или displayName` + `-` + `имя метода` + `-` + `JSON.stringify(аргументы)`

Если класс наследует `Service` и имя заканчивается на `Service`, суффикс снимается (`ReportService` → `Report`), чтобы в ключах не торчал длинный суффикс. Аргументы идут в JSON; не клади значения, которые нельзя сериализовать или которые дрожат (`Date`, циклические ссылки, новый литерал объекта каждый раз), иначе ключ не совпадёт и кэш бесполезен. Когда аргументов много или структура грязная, пиши `key` сам.

### Параллельность и пустой результат

Когда бьют в тот же ключ, первый вызов занимает заглушку и гоняет исходный метод; остальные ждут, пока заглушка исчезнет, затем читают кэш (или получают `defaultValue`). Это защита от cache stampede; не используй как общий распределённый lock. Если нужно только разделить эту пачку, без долгого кэша, бери `singleFlight` выше.

Когда исходный метод возвращает `null`, `null` в кэш не пишется (чтобы «нет» не застряло надолго); вызывающая сторона видит `defaultValue`. Чтобы кэшировать явное «нет», спроектируй ключ сам или пиши `cache.set` руками.

Для общесайтового конфига, флагов функций и других результатов-синглтонов без аргументов фиксированный строковый ключ — самый прямой путь:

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

### Несколько кэшей

Локальный memory плюс общий Redis: `new Caching(adapter)` один раз на каждый, затем `createRemember` один раз на каждый. Область — по экземпляру. Какой `remember` повесишь на бизнес-метод, в то хранилище он и попадёт.

Вешай только на запросы, которые много читают, мало пишут и могут ненадолго истечь. Не вешай на запись, SMS, списание склада и другие побочные эффекты — кэш отдаст устаревший результат. Когда данные изменились и нужно инвалидировать, `cache.delete` соответствующий ключ или подними версию ключа (см. «Как собирать ключ» выше).
