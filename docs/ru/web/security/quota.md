---
outline: deep
---

# Квота в окне времени

«Каждый пользователь может отправить не больше 10 SMS в сутки», «пробный аккаунт может вызвать бизнес-API 100 раз за час» — списывайте квоту по бизнес-ключу в окне; когда она кончилась, ждите конца этого окна или дня. Лимит частоты по IP — на странице [ограничение частоты](/ru/web/security/rate-limit); охлаждение после неудачного входа — в [ограничении попыток](/ru/web/security/attempt-limit).

`@aomex/quota` только считает; данные лежат на общем [`Caching`](/ru/core/cache). Он не отправляет SMS и не вызывает нижележащие сервисы. Порядок такой: сначала `consume` списывает квоту → потом работа; если работа не удалась, вызовите `refund()` на возврате, чтобы вернуть это списание. Чтобы показать на странице «сколько осталось сегодня», берите только для чтения `usage`; не используйте его как ворота.

Если в композиционном корне ещё нет `cache`, сначала соберите `src/services/cache.service.ts` по странице [кэш](/ru/core/cache). Длительность можно писать как `'1h'`, `'1 hour'` или миллисекунды, см. [кэш: DurationInput](/ru/core/cache#durationinput). Если SMS можно слать только после входа, сначала подключите [аутентификацию](/ru/web/auth/). Demo на этой странице берут сам номер телефона как бизнес-ключ, чтобы сначала запуститься. Если HTTP-сервер ещё не запущен, сначала [точка входа Web-приложения](/ru/web/).

## Установка

В корне проекта выполните:

```bash
pnpm add @aomex/quota
```

Если пакета кэша ещё нет:

```bash
pnpm add @aomex/cache
```

## Создайте один экземпляр в слое сервисов

`store`, `limit` и `window` все обязательны. Создайте `sms-quota.service.ts` в `src/services/`.

Сначала относительное окно: оно начинается с первого `consume` этого ключа; дальнейшие списания внутри окна его не продлевают; по истечении всё окно обнуляется. Подходит для «N минут / часов с первого вызова»:

```typescript
// src/services/sms-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

export const smsQuota = new Quota({ // [!code focus:5]
  store: cache,
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

`limit: 10` значит, что в этом окне можно списать не больше 10. Отправка SMS на весь сайт может делить этот один экземпляр.

## Отправка SMS: сначала consume, при ошибке refund

Ключ нормализуйте до передачи (id пользователя, номер телефона и похожее). Пустая строка бросит ошибку. По умолчанию каждый вызов списывает 1; если квоты не хватает, весь вызов отвергается, частичного списания нет.

Создайте `src/routers/sms.router.ts`. `sendSms` обозначает ваш SMS-канал; замените на настоящую реализацию:

```typescript
// src/routers/sms.router.ts
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { smsQuota } from '@/services/sms-quota.service';
import { sendSms } from '@/services/sms.service';

export const router = new Router();

router.post('/sms/send', {
  mount: [
    body({
      phone: rule.string(),
      text: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const phone = ctx.body.phone.trim();
    const gate = await smsQuota.consume(phone); // [!code focus:17]
    if (!gate.allowed) {
      // retryAfter: сколько ещё ждать до конца текущего окна, в миллисекундах
      return ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: 'Квота отправки исчерпана',
      });
    }

    try {
      await sendSms(phone, ctx.body.text);
    } catch (err) {
      await gate.refund();
      throw err;
    }

    ctx.send({ remaining: gate.remaining });
  },
});
```

После запуска несколько раз подряд вызовите `/sms/send` с тем же номером:

1. Первые 10 должны пройти; `remaining` в ответе падает с 9 до 0
2. Одиннадцатый должен вернуть **429**
3. Если какой-то `sendSms` бросил ошибку, это списание должно вернуться; следующая отправка не должна зря потерять попытку

При успехе `consume` возвращает:

| Поле | Смысл |
| --- | --- |
| `allowed: true` | Квота уже списана, работу можно делать |
| `remaining` | Сколько осталось после этого списания |
| `count` | Сколько уже потрачено (включая этот вызов) |
| `refund` | Функция, которая возвращает это списание |

При неудаче возвращается `{ allowed: false, retryAfter }`. Тогда нижележащий сервис не вызывайте.

`refund()` возвращает только эту квитанцию: весь ключ не удаляет и окно заново не запускает. Возврат после того, как окно уже сменилось, текущий счёт не путает. Повторный `refund()` по той же квитанции ничего не делает. Успешный путь `refund` не нужен.

Не вызывайте сначала `usage`, чтобы посмотреть, сколько осталось, а потом решать, звать ли `consume`. Два параллельных запроса оба увидят «остался 1» и оба пойдут делать работу. Ворота — только возврат `consume`.

## Списать несколько сразу

По умолчанию `consume(key)` списывает 1. Когда одному API нужно списать 3 балла, передайте вторым аргументом `amount`. Это должно быть положительное целое и не больше `limit`, иначе ошибка. Если оставшейся квоты не хватает на такое количество, весь вызов отвергается и ничего не списывается.

```typescript
const gate = await smsQuota.consume(userId, 3);
if (!gate.allowed) {
  return ctx.throw(429, {
    code: 'POINTS_QUOTA',
    message: 'Недостаточно баллов',
  });
}
```

Если `limit` равен 10 и уже использовано 8, `consume(userId, 3)` вернёт `allowed: false`, использованное число останется 8.

## Календарный день или час по часам: calendar

Когда нужно совпасть с календарём часового пояса (например «новая квота в полночь по Шанхаю»), поставьте `window.mode` в `'calendar'`.

| Поле | Что делает |
| --- | --- |
| `unit: 'day'` | Корзина по календарному дню 0:00 в этом поясе; новая квота в следующие 0:00 |
| `unit: 'hour'` | Корзина по текущему часу по часам в этом поясе; новая квота в следующий час |
| `timeZone` | Имя часового пояса IANA, например `'Asia/Shanghai'`. Если опустить, фиксируется пояс процесса в момент создания этой Quota |

```typescript
// src/services/daily-api-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

export const dailyApiQuota = new Quota({
  store: cache,
  limit: 1000,
  window: { // [!code focus:5]
    mode: 'calendar',
    unit: 'day',
    timeZone: 'Asia/Shanghai',
  },
});
```

При выкладке на разные машины явно пишите `timeZone`; не опирайтесь на системный пояс сервера. Неверное имя пояса (например `'Shanghai'`) бросит ошибку при создании экземпляра.

Для часового потолка смените `unit` на `'hour'`. Календарный режим сам переходит на новую квоту по часу; плановый сброс писать не нужно.

## Показать остаток: usage

Только чтение: сколько текущее окно (или текущий календарный день / час) уже потратило, сколько осталось и через сколько обнулится. Квоту не списывает. Берите на странице настроек («сегодня ещё N SMS») или в админском просмотре расхода. `consume` заменить не может.

GET берёт телефон из query. Как бы вы его ни читали, вызов такой: `await smsQuota.usage(phone)`. Добавьте этот маршрут в `src/routers/sms.router.ts`:

```typescript
// src/routers/sms.router.ts
import { query, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { smsQuota } from '@/services/sms-quota.service';

export const router = new Router();

router.get('/sms/quota', {
  mount: [
    query({
      phone: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const view = await smsQuota.usage(ctx.query.phone.trim()); // [!code focus:6]
    ctx.send({
      count: view.count,
      remaining: view.remaining,
      resetAfter: view.resetAfter,
    });
  },
});
```

Поля возврата:

| Поле | Смысл |
| --- | --- |
| `count` | Сколько уже потрачено в текущем окне / календарной корзине |
| `remaining` | Сколько ещё можно потратить (`limit - count`, не ниже 0) |
| `resetAfter` | Миллисекунды до ожидаемого сброса. Относительное окно, которое ещё никто не consume, даёт `0`; календарное — сколько ещё держится текущая корзина |

В возврате нет `allowed`. Пускать работу или нет — только `consume`.

Сначала один `consume`, потом `usage`: `count` должен быть хотя бы 1, `remaining` должен равняться `limit - count`. Относительное окно, которое никогда не открывалось, даёт `count` 0 и `resetAfter` 0.

Можно и целиком отдать возврат `usage` через `ctx.send(view)`:

```typescript
router.get('/sms/quota', {
  mount: [
    query({
      phone: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const view = await smsQuota.usage(ctx.query.phone.trim()); // [!code highlight]
    ctx.send(view);
  },
});
```

## Сброс админом: reset

Сбрасывает счёт этого ключа в текущем окне (или текущей календарной корзине). Для разблокировки поддержкой и пополнения квоты операциями.

```typescript
await dailyApiQuota.reset(userId);
```

Сразу после `reset` вызовите `usage`: `count` должен быть 0, `remaining` должен вернуться к `limit`. Прошедшие окна не трогает. Пустой ключ бросит ошибку.

Пример админского маршрута:

```typescript
router.post('/admin/quota/reset', {
  mount: [
    body({
      userId: rule.string(),
    }),
  ],
  action: async (ctx) => {
    await dailyApiQuota.reset(ctx.body.userId); // [!code highlight]
    const view = await dailyApiQuota.usage(ctx.body.userId);
    ctx.send(view);
  },
});
```

После сброса `view.remaining` должен равняться настроенному `limit`. В проде повесьте на этот маршрут проверку администратора, см. [аутентификацию](/ru/web/auth/).

## store

Где хранится счёт квоты. Должен быть [`Caching`](/ru/core/cache).

```typescript
export const smsQuota = new Quota({
  store: cache, // [!code highlight]
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

Несколько процессов или реплик должны делить один бэкенд (часто Redis), иначе у каждого процесса свои «10 в сутки», и общая квота умножается. Делите тот же экземпляр с лимитом частоты и OTP.

## limit

Сколько всего можно потратить в окне. `consume` прибавляет `amount`, по умолчанию каждый раз 1. Должно быть положительное целое.

```typescript
export const smsQuota = new Quota({
  store: cache,
  limit: 20, // [!code highlight]
  window: { mode: 'relative', duration: '1h' },
});
```

`0`, дробь или отрицательное бросят ошибку при создании экземпляра. Если `limit` меньше `amount`, который бизнес-вызов должен списать, `consume` с `amount` бросит ошибку, а не вернёт `allowed: false`.

## window

В каком интервале копится квота и когда она обнуляется.

| `mode` | Когда брать |
| --- | --- |
| `relative` | Фиксированная длительность с первого списания этого ключа; окно не продлевается |
| `calendar` | Совпасть с календарным днём или часом по часам в часовом поясе |

Относительному окну обязателен `duration`:

```typescript
export const trialQuota = new Quota({
  store: cache,
  limit: 100,
  window: { mode: 'relative', duration: '1 hour' }, // [!code highlight]
});
```

Календарному окну обязателен `unit`; `timeZone` лучше писать явно, как в calendar demo выше.

Неверный `mode`, относительная длительность не положительная или календарный `unit` не `'hour'` / `'day'` падают при создании. Продукт говорит «10 в сутки», а вы настроили `relative` + `'1h'`: через час пользователь снова может отправить 10, и это не календарный день.

## keyPrefix

Префикс, который в кэше разделяет квоты разных бизнесов. По умолчанию `quota`.

Когда на одном `Caching` одновременно живут «суточная квота SMS» и «пробная квота API», дайте каждому свой префикс:

```typescript
export const trialApiQuota = new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

Смена префикса — это другой набор данных: ещё не обнулённый расход под старым префиксом новый экземпляр не видит. Переименование в проде — это миграция, либо дождитесь конца старого окна.

## Как это делится с лимитом частоты и ограничением попыток

| Сценарий | Чем пользоваться |
| --- | --- |
| API засыпают запросами, лимит по IP / API Key | [Ограничение частоты](/ru/web/security/rate-limit) |
| Попытки пароля одного аккаунта, потом охлаждение | [Ограничение попыток](/ru/web/security/attempt-limit) |
| Бизнес-квота в окне времени (SMS в сутки, пробные баллы) | `Quota` на этой странице |

Все три опираются на общий `Caching` и могут делить один экземпляр. На API SMS часто так: HTTP-лимит останавливает наплыв, Quota останавливает «этот номер сегодня отправил слишком много», а OTP challenge — на странице [OTP challenge](/ru/web/security/otp-challenge).
