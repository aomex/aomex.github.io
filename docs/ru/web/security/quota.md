---
outline: deep
---

# Квота за период

«10 SMS на пользователя в день» или «триал — не больше 100 вызовов API за час» — списание квоты по **бизнес-ключу** в окне времени; когда лимит исчерпан, ждут смены окна или календарного бакета. Это не тот же слой, что QPS по IP ([ограничение запросов](/ru/web/security/rate-limit)) или охлаждение после перебора пароля ([лимит попыток](/ru/web/security/attempt-limit)).

`@aomex/quota` только ведёт счёт (в общем [`Caching`](/ru/core/cache)); **не** отправляет сообщения и не зовёт downstream. Порядок: сначала `consume` → бизнес-логика; при сбое — `refund()` из результата, чтобы вернуть эту одну операцию. Для UI остатка — только чтение `usage`, не как шлюз.

```bash
pnpm add @aomex/quota
```

## Один экземпляр в корне композиции

Создайте раз в слое сервисов. `store`, `limit` и `window` обязательны.

Относительное окно: отсчёт с первого `consume`, внутри окна **без** продления, по истечении — обнуление всего окна — для сценария «N минут с первого вызова»:

```typescript
// src/services/sms-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

// [!code focus:5]
export const smsQuota = new Quota({
  store: cache,
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

`limit` — суммарно допустимое потребление в окне (целое > 0). `window.duration` принимает [`DurationInput`](/ru/core/cache#длительность-durationinput); дробные миллисекунды **округляются вверх**.

## SMS: consume → бизнес → refund при ошибке

Ключи **нормализуете вы** (id пользователя, телефон и т.д.); пустая строка — исключение. По умолчанию списание 1; если не хватает — отказ целиком, **без** частичного списания.

```typescript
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
    // [!code focus:18]
    const gate = await smsQuota.consume(ctx.body.phone);
    if (!gate.allowed) {
      // retryAfter: оставшиеся мс текущего окна / бакета
      ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: 'Дневной лимит отправок исчерпан',
      });
    }

    try {
      await sendSms(ctx.body.phone, ctx.body.text);
    } catch (err) {
      await gate.refund(); // повторный вызов для той же операции — no-op
      throw err;
    }

    ctx.send({ remaining: gate.remaining });
  },
});
```

Семантика:

- при `allowed: false` есть `retryAfter` — не бить downstream.
- при `allowed: true` списание уже сделано; `remaining` / `count` включают этот вызов.
- `refund()` откатывает только **этот** ваучер: не удаляет ключ и не продлевает окно; если окно / календарный бакет уже сменился, текущий счёт не трогается. На успехе `refund` не нужен.

Списать несколько единиц (например, «этот API стоит 3 балла») — второй аргумент; целое > 0 и `<= limit`, иначе исключение:

```typescript
const gate = await smsQuota.consume(userId, 3);
```

## Календарный день / час: `calendar`

Выровнять по календарю часового пояса («бакет в полночь по Asia/Shanghai») — `mode: 'calendar'`:

| `unit` | Поведение                                                    |
| ------ | ------------------------------------------------------------ |
| `day`  | Естественные сутки с 00:00 в зоне; смена в следующую полночь |
| `hour` | Текущий час по часам в зоне; смена на следующей границе часа |

```typescript
export const dailyApiQuota = new Quota({
  store: cache,
  limit: 1000,
  window: {
    // [!code focus:4]
    mode: 'calendar',
    unit: 'day',
    timeZone: 'Asia/Shanghai',
  },
});
```

Без `timeZone` фиксируется зона окружения в момент **создания** (`Temporal.Now.timeZoneId()` / `TZ`). При деплое в других средах надёжнее явное IANA-имя. Неверная зона — исключение при создании.

В calendar-режиме ключ кэша стабилен по субъекту + unit + timeZone; текущий бакет — в поле хэша; при смене дня ключ не меняется, квота переключает бакет по расписанию.

## Показать остаток: `usage` (только чтение)

Сколько уже израсходовано в текущем окне / календарном бакете, сколько осталось и когда сброс — **без списания**. Для дашборда («ещё N SMS сегодня»); **не** замена `consume` как шлюз и не схема «сначала `usage`, потом решить, вызывать ли `consume`» (гонка пройдёт).

```typescript
router.get('/sms/quota', {
  action: async (ctx) => {
    // [!code focus:6]
    const view = await smsQuota.usage(ctx.auth.user.phone);
    ctx.send({
      count: view.count,
      remaining: view.remaining,
      resetAfter: view.resetAfter,
    });
  },
});
```

Поля:

| Поле         | Смысл                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `count`      | Израсходовано в текущем окне / календарном бакете                                                                        |
| `remaining`  | Осталось (`limit - count`, не ниже 0)                                                                                    |
| `resetAfter` | Миллисекунды до ожидаемого сброса; **0**, если относительное окно ещё не открыто; для calendar — остаток текущего бакета |

Без `allowed` — пропускать или нет решает только `consume`.

## Сброс для админки: `reset`

Обнулить счётчик текущего окна / календарного бакета для ключа (разблокировка, доначисление):

```typescript
await dailyApiQuota.reset(userId);
```

`reset` не трогает прошлые окна — только бакет «сейчас».

## Параметры конструктора

### store

Счётчик на этом [`Caching`](/ru/core/cache). Несколько процессов / реплик — один общий бэкенд (часто Redis), иначе квота только на одной машине.

### limit

Потолок потребления в окне (сумма по `amount`). Целое > 0.

### window

| `mode`     | Когда                                                                   |
| ---------- | ----------------------------------------------------------------------- |
| `relative` | Фиксированная длительность с первого consume; без продления внутри окна |
| `calendar` | Естественные сутки / час по часовому поясу                              |

### keyPrefix

Фрагмент префикса ключа; по умолчанию **`quota`**. Свой префикс, если на одном `Caching` несколько несвязанных квот.

```typescript
new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

## rate limit, attempt limit и разделение ролей

| Сценарий                                         | Инструмент                                     |
| ------------------------------------------------ | ---------------------------------------------- |
| Залив интерфейса, QPS по IP / API Key            | [Ограничение запросов](/ru/web/security/rate-limit) |
| Перебор пароля по аккаунту + охлаждение          | [Лимит попыток](/ru/web/security/attempt-limit)     |
| Бизнес-квота за период (SMS в день, триал-баллы) | **эта страница** `Quota`                       |

Все три требуют общий `Caching`; пространства ключей разные — один экземпляр подходит.

## Дальше

- [Лимит попыток](/ru/web/security/attempt-limit)
- [Ограничение запросов](/ru/web/security/rate-limit)
- [Кэш](/ru/core/cache) (поля хэша в `atomic`)
- [Auth](/ru/web/auth/)
