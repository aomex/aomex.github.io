---
outline: deep
---

# OTP challenge

При регистрации, сбросе пароля или перепривязке телефона обычно шлют SMS или почтовый код: сначала регистрируют challenge на сервере, генерируют код и отправляют, потом пользователь вводит его обратно. После успешной проверки этот код больше нельзя использовать.

`@aomex/otp-challenge` хранит только состояние challenge: регистрацию, охлаждение, число ошибок и материал проверки в кэше. Он не отправляет почту и SMS — каналы вы подключаете сами. Данные лежат на общем [`Caching`](/ru/core/cache). В кэше нет открытого кода; там значение проверки, посчитанное ключом сервера. Открытый код возвращается один раз, при успешной выдаче, чтобы вы его отправили.

Если в композиционном корне ещё нет `cache`, сначала соберите его по странице [кэш](/ru/core/cache). В проде обычно Redis, чтобы несколько машин делили охлаждение и «код можно использовать один раз». Подготовьте ключ на стороне сервера; эта страница называет его **pepper**. Положите в переменную окружения, например `OTP_PEPPER` в `.env`. Не коммитьте и не берите угадываемое значение вроде `123456`. IP клиента берётся из `ctx.request.ip`; сначала настройте [proxyIP](/ru/web/#proxyip). Длительность можно писать как `'10 minutes'`, `'90s'` или миллисекунды, см. [кэш: DurationInput](/ru/core/cache#durationinput). Если HTTP-сервер ещё не запущен, сначала [точка входа Web-приложения](/ru/web/).

## Установка

В корне проекта выполните:

```bash
pnpm add @aomex/otp-challenge
```

Если пакета кэша ещё нет:

```bash
pnpm add @aomex/cache
```

## Создайте один экземпляр в слое сервисов

Создайте его один раз в `src/services/otp.service.ts` и делите на весь сайт. Минимальная конфигурация — **`store` + `pepper`**. У остальных опций есть значения по умолчанию; потом меняйте их по одной.

`payload` обязан содержать поле `action`, чтобы отличить «регистрацию» от «сброса пароля». После успешной проверки вы получаете суженный тип по переданному `action`.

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

Перед локальным стартом убедитесь, что процесс может прочитать `OTP_PEPPER`. Скаффолды часто используют `--env-file-if-exists=.env`; если запускаете Node напрямую, сначала экспортируйте переменную в текущем shell. Пустой pepper или pepper из одних пробелов бросит ошибку при создании экземпляра, приложение не стартует.

По умолчанию: challenge живёт **10 минут**, тот же email / телефон должен ждать не меньше **90 секунд** между выдачами, один challenge допускает не больше **5** неверных попыток, код — **6** цифр.

## Три шага: create → issue → verify

`create` регистрирует challenge. Готового кода ещё нет; вы получаете `challengeId`. `issue` занимает охлаждение для этого адреса доставки и генерирует цифровой код. Только при успехе возвращается открытый `code` (получить его можно только в этот раз). `verify` сверяет код и сцену. После успеха challenge потреблён и второй раз не используется.

Сначала «отправить код регистрации». Создайте `src/routers/auth.router.ts`. Замените `sendMail` на свою функцию отправки:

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
      // cooling_down / challenge_not_found: клиенту одно «попробуйте позже»
      // отсчёт берёт issued.cooldown (миллисекунды)
      return ctx.throw(429, { code: 'OTP_COOLDOWN', message: 'Попробуйте позже' });
    }

    await sendMail(email, issued.code); // открытый код в логи не пишите
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

Потом «отправить код»:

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
        ip: ctx.request.ip, // при create привязали IP; здесь он должен совпасть
      },
    });

    if (!result.ok) {
      // reason — для логов и ветвления; наружу по случаям не возвращайте, иначе зонд узнает больше
      return ctx.throw(400, { code: 'OTP_INVALID', message: 'Неверный код' });
    }

    // здесь тип result.payload.action уже 'register'
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

Замените `registerUser` на свою логику регистрации. Если почта локально ещё не подключена, можно писать код в dev-лог, который видите только вы; открытый код браузеру не возвращайте.

Проверяйте так:

1. `POST /auth/register/send-code` при успехе в JSON есть `challengeId` и `cooldown` (по умолчанию около `90000` миллисекунд)
2. Повторная отправка на тот же email в течение 90 секунд должна дать **429**
3. Отправка неверного кода должна дать **400**
4. Отправка верного кода должна пройти; тот же `challengeId` ещё раз должен не пройти (уже использован)
5. Отправка после умолчания в 10 минут тоже должна не пройти

Когда `issue` не удался: `reason` `'cooling_down'` значит ещё охлаждение; `'challenge_not_found'` значит challenge нет или истёк. Обе неудачи несут `cooldown` в миллисекундах, чтобы фронт мог вести отсчёт.

Сцены без IP браузера (очереди, CLI) на `create` явно передают `ip: null`. Тогда в `expected` у `verify` не должно быть `ip`, иначе проверка не пройдёт.

Второй аргумент `verify`:

| Поле | Обязательно | Что делает |
| --- | --- | --- |
| `code` | Да | Открытый код, который ввёл пользователь; строка |
| `expected.action` | Да | Должен совпасть с `payload.action` из `create` |
| `expected.destination` | Нет | Если передан, должен совпасть с зарегистрированным адресом (та же нормализация) |
| `expected.ip` | Нет | Если IP регистрировали, передайте то же значение; пропуск тоже не проходит |

Если `destination` опустить, адрес доставки не сравнивается, но в успешном результате всё равно есть `result.destination`.

## view

Только чтение challenge. Не выдаёт, не проверяет и не потребляет. В возврате нет кода и нет материала проверки из кэша. Нет challenge или истёк — возвращает `null`.

```typescript
router.get('/auth/otp/:challengeId', {
  action: async (ctx) => {
    const view = await otp.view(ctx.params.challengeId); // [!code highlight]
    if (!view) {
      return ctx.throw(404, 'Challenge нет или истёк');
    }
    ctx.send({
      status: view.status,
      destination: view.destination,
      action: view.payload.action,
    });
  },
});
```

`status` `'pending'` значит `create` прошёл, а `issue` ещё не удался; `'issued'` значит готовый код уже выдан. В проде не открывайте этот API только на чтение анонимам, иначе по `challengeId` можно зондировать адрес доставки. При отладке можно звать `view` на сервере, не делая из этого публичный маршрут.

## isCoolingDown и cooldownRemaining

Спросить, ещё ли адрес доставки в охлаждении отправки и сколько миллисекунд осталось. Если охлаждения нет, остаток `0`.

```typescript
const cooling = await otp.isCoolingDown(email);
const remainMs = await otp.cooldownRemaining(email);
ctx.send({ cooling, remainMs });
```

Сразу после успешной отправки: `cooling` должен быть `true`, `remainMs` должен быть близок к `otp.cooldown`.

## cooldown и ttl

На экземпляре `otp.cooldown` и `otp.ttl` — разобранные миллисекунды. Если передали `'90s'`, здесь читается `90000`. Ложная отправка и отсчёт на фронте могут брать эти два числа напрямую.

```typescript
ctx.send({
  cooldown: otp.cooldown,
  ttl: otp.ttl,
});
```

## touchCooldown

Код не выдаёт; только пишет охлаждение для этого адреса доставки. Берите, когда антифрод говорит «сегодня больше не слать», или когда тесты пропускают настоящую SMS, чтобы API отправки нельзя было забить. Вызов, когда охлаждение уже идёт, его не удлиняет; возвращается только оставшиеся миллисекунды.

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

Путь ложного успеха, который ни `issue`, ни `touchCooldown` не делает, позволяет атакующему бить API отправки без остановки. `touchCooldown` не сбрасывает уже накопленные ошибки.

## delete

Удаляет этот challenge и его счёт ошибок. Охлаждение этого адреса доставки не снимает. Зовите, когда пользователь отменил процесс или вы подтвердили, что challenge аннулирован.

```typescript
await otp.delete(challengeId);
const view = await otp.view(challengeId);
// view должен быть null; тот же email, если код только что отправили, всё ещё может быть в охлаждении
```

## store

Challenge, счёт ошибок и охлаждение отправки живут на этом [`Caching`](/ru/core/cache). Передайте `cache` из композиционного корня. Несколько процессов должны делить один бэкенд, иначе код, выданный на машине A, не проверится на машине B, а охлаждение действует только на одной машине.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

Локальные юнит-тесты могут взять memory. Прод всё ещё на memory, а вы разбираете так, будто охлаждение общее на кластер, — кажется, что сломался лимит.

## pepper

Ключ на стороне сервера. Если кэш утёк, а pepper нет, атакующему трудно офлайн перебрать короткий код. Подставляйте из переменной окружения или менеджера секретов. `issue` всегда пишет новый материал проверки текущим pepper.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

Не зашивайте pepper в репозиторий. При ротации ключа не меняйте только этот, без `previousPeppers` ниже, иначе все ещё не истёкшие коды, которые пользователь не ввёл, не пройдут.

## previousPeppers

Список старых ключей на время ротации pepper. Только `verify` пробует «текущий pepper → старые ключи»; `issue` по-прежнему берёт только текущий. Если не передать, проверять можно только текущим pepper.

Вы уже заменили `OTP_PEPPER`, но в проде ещё есть не истёкшие challenge, выданные старым ключом: положите старый ключ в список. После перехода уберите его.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

Каждый элемент списка не должен быть пустой строкой или одними пробелами. Элементы, равные текущему `pepper`, игнорируются. Сменить ключ без старых — старые challenge сразу все не пройдут.

## ttl

Сколько challenge живёт в кэше. После истечения `view` равен `null`, `verify` не проходит. По умолчанию `'10 minutes'` (`otp.ttl` на экземпляре — `600000`). Должна быть положительная длительность.

Если SMS медленная или пользователи вводят медленно, можно чуть поднять до `'15 minutes'`; если код должен умирать скорее — чуть уменьшить.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

Один `create` может передать свой `ttl`, он влияет только на этот challenge; см. ниже.

## cooldown

Минимальный промежуток между двумя выдачами на один адрес доставки. И `issue`, и `touchCooldown` занимают это охлаждение; после занятия повторный вызов его не продлевает. По умолчанию `'90s'` (`otp.cooldown` равен `90000`). Должна быть положительная длительность.

Если оператор строгий и боитесь наплыва, поднимите до `'2 minutes'`; если продукт хочет повтор через 60 секунд, напишите `'60s'` и держите отсчёт на фронте в согласии с `issued.cooldown`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

Охлаждение считается по адресу доставки. Пользователь, который подряд жмёт «отправить снова», получит отказ по охлаждению.

## maxAttempts

Сколько неверных попыток допускает этот challenge. Счёт по `challengeId`. По умолчанию `5`; должно быть положительное целое.

6-значный код с 5 попытками обычно хватает. Если длину снизить до 4, ужесточите и число попыток или сократите `ttl`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

После исчерпания попыток дальнейшие отправки только не проходят. Пользователю нужно снова `create` + `issue`, и охлаждение всё ещё действует. Успешный `issue` сбрасывает уже накопленные ошибки этого challenge, чтобы повтор после охлаждения начинался с нуля. Не читайте `maxAttempts` как «сколько раз в сутки на телефон» — суточная квота на странице [квота](/ru/web/security/quota).

## codeLength

Сколько цифр в числовом коде. По умолчанию `6`. Допустимый диапазон — целое **4～12**; вне диапазона создание бросит ошибку.

По умолчанию нет ведущего нуля (первая цифра 1–9), чтобы тот, кто обрабатывает код как число, не превратил `000042` в `42`. Если продукту нужны фиксированные n цифр и ведущие нули разрешены, включите `leadingZero` ниже.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

Чем короче код, тем жёстче должны быть `maxAttempts`, `cooldown` и `ttl`.

## leadingZero

Может ли код начинаться с `0`. По умолчанию `false`. Тогда 6-значный код никогда не выглядит как `000042`.

При `true` возможны коды с ведущими нулями. На маршруте принимайте через `rule.string()`; не берите number и не вызывайте `Number(code)`.

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

Большинство сцен SMS / почты могут оставить умолчание.

## keyPrefix

Префикс, который в кэше разделяет разные OTP-бизнесы. По умолчанию `otp-challenge`.

Когда на одном `Caching` должны жить два независимых OTP-бизнеса (например коды входа и платёжные коды), дайте каждому свой префикс:

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

Смена префикса — это другой набор данных: не истёкшие challenge под старым префиксом новый экземпляр не видит. Переименование в проде — это миграция, либо дождитесь, пока старые challenge сами истекут.

## Аргументы create

`create` регистрирует ещё не выданный challenge и возвращает `{ challengeId }`.

### destination

Адрес доставки (email, телефон и похожее). Сначала нормализуйте: email в нижний регистр и без пробелов, у телефона единый код страны. Пустая строка или одни пробелы бросят ошибку. Охлаждение считается по адресу доставки — один и тот же логический адрес всегда должен передавать одну и ту же нормализованную строку, иначе охлаждение ничего не делает.

### payload

Бизнес-нагрузка; обязателен различимый `action`. Не кладите в payload пароли и другие секреты: он попадает в кэш. После успешной проверки `result.payload` возвращает то, что вы записали при create.

### ip

Когда есть запрос браузера, передайте `ctx.request.ip`. Очереди, CLI и другие сцены без IP явно передают `null`. После регистрации IP `verify` обязан передать тот же `expected.ip`.

### ttl

Необязательно. Меняет срок жизни только этого challenge; умолчание экземпляра и охлаждение не трогает.

```typescript
const { challengeId } = await otp.create({
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // [!code highlight]
});
```

Если `ttl` опустить, берётся умолчание экземпляра с момента создания.

## Причины неудачи verify (только для сервера)

При неудаче возвращается `{ ok: false, reason }`. Не отдавайте `reason` как есть конечному пользователю; скажите «неверный код».

| reason | Смысл |
| --- | --- |
| `challenge_not_found` | Нет, истёк или уже потреблён после успеха |
| `code_not_issued` | Ещё ждёт выдачи: был только `create`, или только ложный успех `touchCooldown` |
| `invalid` | Код неверный, и `maxAttempts` ещё не достигнут |
| `action_mismatch` | Сцена не совпадает с зарегистрированной |
| `destination_mismatch` | Передали `expected.destination`, и он не совпал с регистрацией |
| `ip_mismatch` | Привязка IP не прошла |
| `too_many_attempts` | Этот challenge исчерпал неверные попытки |

Если challenge ещё не выдан, даже неверный `action` или IP сначала вернёт `code_not_issued`, чтобы по разным причинам неудачи нельзя было зондировать содержимое challenge.

Серверные логи могут писать `reason`, чтобы отличить «пользователь ввёл неверно» от «challenge истёк»:

```typescript
if (!result.ok) {
  logger.info({ reason: result.reason }, 'otp verify failed');
  return ctx.throw(400, { code: 'OTP_INVALID', message: 'Неверный код' });
}
```

Суточные потолки отправки — на странице [квота](/ru/web/security/quota). Сессии входа — в [стратегии Session](/ru/web/auth/auth-session-strategy). Настоящий IP клиента — в [proxyIP](/ru/web/#proxyip).
