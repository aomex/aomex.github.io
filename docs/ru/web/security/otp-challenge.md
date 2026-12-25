---
outline: deep
---

# OTP-вызов

Регистрация, сброс пароля, смена телефона — нужны SMS- или email-коды: зарегистрируйте challenge, выпустите открытый код для отправки, затем проверьте и потребите. `@aomex/otp-challenge` ведёт только **состояние challenge** (запись в кэше, cooldown, счётчик ошибок, HMAC) и **не отправляет** письма/SMS — это ваша интеграция.

```bash
pnpm add @aomex/otp-challenge
```

Нужен общий [`Caching`](/ru/core/cache) (в проде чаще Redis) и серверный **pepper** (секрет HMAC): в кэше только хэши кода; открытый код возвращается один раз при успешном `issue`.

## Один экземпляр в корне композиции

Создайте его раз в сервисном слое (или `src/services`) и переиспользуйте по всему сайту. Минимальная рабочая конфигурация — только **`store` + `pepper`**; остальное имеет значения по умолчанию, ниже разберём каждый параметр.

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

В `payload` сценарии различаются полем `action`; при `verify` сужайте тип по переданному `expected.action`.

## Три шага: create → issue → verify

1. **`create`**: регистрация challenge (кода ещё нет, `status: 'pending'`), получаете `challengeId`
2. **`issue`**: занимает cooldown destination, генерирует цифровой код и пишет хэш; при успехе возвращает открытый `code` (только в этот момент)
3. **`verify`**: сверка кода и `expected`; при успехе challenge потребляется (ключ удаляется)

Отправка кода регистрации:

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
      // cooling_down / challenge_not_found: клиентам единое «попробуйте позже»; отсчёт — issued.cooldown
      ctx.throw(429, { code: 'OTP_COOLDOWN', message: 'Попробуйте позже' });
    }

    await sendMail(ctx.body.email, issued.code); // не логируйте открытый код
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

Проверка:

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
        ip: ctx.request.ip, // если при create привязали IP — здесь тот же
      },
    });

    if (!result.ok) {
      // reason для логов / ветвления; не отдавайте reason клиенту как есть (античисление)
      ctx.throw(400, {
        code: 'OTP_INVALID',
        message: 'Неверный код подтверждения',
      });
    }

    // result.payload.action сужен до 'register'
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

Без IP браузера (очередь, CLI) передайте `ip: null` в `create`; тогда в `expected` при `verify` **не** передавайте `ip`, иначе будет `ip_mismatch`.

Второй аргумент `verify`: `code` — ввод пользователя в открытом виде (строка); `expected.action` обязателен; `expected.destination` / `expected.ip` необязательны — если переданы, должны совпасть с регистрацией при `create` (та же нормализация destination). Без destination сравнение пропускается; при успехе в ответе всё равно есть `result.destination`.

## Ложный успех без отправки: touchCooldown

Когда лимиты риска исчерпаны или в тестах SMS не шлёте, всё равно пишите cooldown для destination против злоупотреблений. **`touchCooldown`**: как `issue`, через `setIfNotExists` для cooldown — **без** выпуска кода и **без** сброса счётчика ошибок. Если cooldown уже идёт, оставшееся время сохраняется (повторные вызовы не продлевают).

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

Проверка cooldown: `isCoolingDown(destination)` / `cooldownRemaining(destination)`; `otp.cooldown` / `otp.ttl` на экземпляре — значения по умолчанию в миллисекундах для ответов «как будто отправили».

`view(challengeId)` — только чтение представления challenge (без хэша; `null`, если нет или истёк) — не выдаёт, не проверяет и не потребляет код. `delete(challengeId)` удаляет challenge и счётчик ошибок, **не** cooldown destination.

## Параметры конструктора по одному

### store (обязательно)

**Зачем:** Challenge, счётчики ошибок и cooldown destination живут в этом общем [`Caching`](/ru/core/cache). Несколько процессов / реплик должны делить один бэкенд (часто Redis), иначе cooldown и «один код — одно использование» работают только на одной машине.

**Как задать:** в корне композиции `new Caching(adapter)`, затем передать в `store` — **тот же экземпляр**, что у Session / Abuse, не отдельный memory.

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

Для локальных тестов подойдёт memory; если в проде оставить memory, а ждать cooldown по всему кластеру, покажется, что лимиты сломаны.

### pepper (обязательно)

**Зачем:** серверный секрет HMAC. В кэше хранятся хэши, не открытый код. Даже при утечке Redis, пока pepper в секрете, офлайн-перебор коротких кодов затруднён.

**Как задать:** из env или менеджера секретов (доступ к `process.env` через скобки). Пустая строка или только пробелы — исключение при создании. `issue` **всегда** пишет новые хэши текущим `pepper`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!, // [!code highlight]
});
```

::: warning
Не храните pepper в репозитории и не используйте слабые угадываемые значения. При ротации не меняйте единственный ключ без `previousPeppers`, иначе все уже выданные, но ещё не проверенные коды сразу станут невалидными.
:::

### previousPeppers

**Зачем:** **список старых ключей** на переходный период ротации pepper. Только `verify` пробует текущий pepper, затем старые; `issue` пишет только текущим. Пустые и пробельные записи запрещены; совпадающие с текущим `pepper` игнорируются. Сверка проходит все ключи до ответа, чтобы снизить утечки по времени «какой ключ сработал».

**Когда:** вы сменили `OTP_PEPPER`, но на линии ещё есть неистёкшие challenge, выпущенные старым ключом. После перехода уберите старые ключи из списка.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

Без этого проверяется только текущий ключ — после смены все старые challenge сразу проваливаются.

### ttl

**Зачем:** сколько challenge живёт в кэше (от регистрации до исчезновения). По умолчанию **`10 minutes`**; миллисекунды или строки [`DurationInput`](/ru/core/cache#длительность-durationinput) вроде `'10m'` / `'15 minutes'`. Должно быть больше 0, иначе исключение при создании.

**Когда менять:** медленные SMS или долгий ввод → чуть больше (напр. `'15 minutes'`); жёстче безопасность → меньше. `otp.ttl` на экземпляре — разрешённые миллисекунды.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

Один вызов `create` может передать свой `ttl` только для этого challenge — см. [аргументы create](#аргументы-create) ниже.

### cooldown

**Зачем:** минимальный интервал между **отправками** на один `destination` (email / телефон). И `issue`, и `touchCooldown` берут cooldown через `setIfNotExists` — **после захвата продлить нельзя**; повторный вызов в cooldown только читает остаток. По умолчанию **`90s`**, больше 0.

**Когда менять:** лимиты оператора или злоупотребления → увеличить (напр. `'2 minutes'`); продукт «повтор через 60 с» → `'60s'`, синхронизируйте UI с `issued.cooldown` / `otp.cooldown`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

Cooldown на destination, **не** на `challengeId`. Частые «отправить снова» дают `cooling_down`; на пути ложной отправки обязательно `touchCooldown`, иначе при исчерпании квоты можно долбить реальный SMS-канал.

### maxAttempts

**Зачем:** лимит неудачных **verify** на один challenge (по `challengeId`, не по destination). По умолчанию **`5`**, положительное целое. Проверка **до** сравнения хэша: сверх лимита сразу `too_many_attempts` без лишней работы. Успешный `issue` сбрасывает счётчик ошибок для этого challenge (удобно после cooldown).

**Когда менять:** для 6 цифр пространство велико, 5 обычно достаточно. При `codeLength` 4 **ужесточите** попытки и/или `ttl`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

После исчерпания дальнейший verify того же challenge — только `too_many_attempts`; пользователю нужны новые `create` + `issue` (с учётом cooldown). Не путайте `maxAttempts` с «сколько раз в день на номер» — дневные квоты делаете вы в бизнес-слое.

### codeLength

**Зачем:** число цифр в коде. По умолчанию **`6`**, допустимо **4–12** (целое). По умолчанию **без ведущих нулей** (первая цифра 1–9, равномерно `10^(n-1) … 10^n - 1`) — чтобы JSON / числовая валидация не превращала `000042` в `42`. Если нужна фиксированная n-значная строка с ведущими нулями, включите `leadingZero` ниже.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

Короче код — строже `maxAttempts` / `cooldown` / `ttl`. Вне 4–12 — исключение при создании.

### leadingZero

**Зачем:** разрешать ли ведущие нули. По умолчанию **`false`**: код всегда из n цифр, первая не 0. При **`true`** — равномерно `0 … 10^n - 1` с дополнением слева (напр. `000042`). В маршрутах принимайте код через `rule.string()`, не как number, и не используйте `Number(code)`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

Для большинства SMS / email оставьте по умолчанию; включайте только если продукт требует «всегда n цифр, включая ведущие нули».

### keyPrefix

**Зачем:** префикс сегмента ключей кэша, по умолчанию **`otp-challenge`**. Внутри добавляются `challenge` / `attempts` / `cooldown` и т.д. На одном `Caching`, если параллельно разные OTP-потоки или страшно пересечься с другими модулями — свой префикс.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

Смена префикса — новое пространство ключей: challenge под старым префиксом новый экземпляр не увидит. Переименование — как миграция или ждите истечения старого TTL.

## Аргументы create

`create` регистрирует ещё не выпущенный challenge (`pending`) и возвращает `{ challengeId }`.

### destination

Цель доставки (email, телефон и т.д.) — **вы** нормализуете до передачи (регистр, код страны, пробелы). Пустая строка — исключение. Ключи cooldown хэшируют destination — для одной логической цели всегда одна и та же нормализованная строка, иначе cooldown бесполезен. При `verify` можно передать `expected.destination` для повторной проверки; несовпадение — `destination_mismatch`, без destination сравнение пропускается.

### payload

Бизнес-данные; **обязателен** различимый `action` (лучше литеральное объединение). При `verify` передайте `expected.action`; в успехе `payload` сузится до этого action. Не кладите пароли и прочие секреты в payload — они попадут в кэш.

### ip

Привязка IP клиента. В браузере — `ctx.request.ip` (сначала настройте [`proxyIP`](/ru/web/#proxyip)); в очереди / CLI без IP явно **`null`**. Если при create привязали IP, `expected.ip` при verify должен совпасть (пропуск тоже ошибка); при `null` на create передача `expected.ip` даёт `ip_mismatch`.

### ttl (необязательно, поверх значения экземпляра)

Удлиняет или укорачивает **только этот** challenge; не меняет default экземпляра и не cooldown.

```typescript
const { challengeId } = await otp.create({
  // [!code focus:8]
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // дольше в этот раз; опустите — ttl из конструктора
});
```

## Причины `verify` (внутренние)

При ошибке `{ ok: false, reason }`. **Не возвращайте `reason` клиенту дословно** (при защите от перечисления — общее «код неверен»):

| reason                                                     | Смысл                                                                      |
| ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| `challenge_not_found`                                      | Нет, истёк или уже потреблён после успеха                                  |
| `code_not_issued`                                          | Ещё `pending` (нет успешного issue после create; или только touchCooldown) |
| `invalid`                                                  | Неверный код, лимит `maxAttempts` не исчерпан                              |
| `action_mismatch` / `destination_mismatch` / `ip_mismatch` | Не совпадает с регистрацией                                                |
| `too_many_attempts`                                        | Исчерпан лимит ошибок (проверка до сравнения хэша)                         |

До выпуска кода несовпадение action/IP даёт `code_not_issued`, чтобы reason не раскрывал содержимое challenge.

## Дальше

- Общий кэш: [Кэш](/ru/core/cache) (`setIfNotExists` / `setIfExists`)
- Сессии входа: [Стратегия Session](/ru/web/auth/auth-session-strategy)
- Точка входа auth: [Auth](/ru/web/auth/)
- Конверт ошибок: [Формат ошибок](/ru/web/errors)
