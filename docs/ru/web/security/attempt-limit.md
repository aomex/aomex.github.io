---
outline: deep
---

# Лимит попыток

Неверный пароль при входе, проверка старого PIN перед сменой привязки — нужно разрешить несколько попыток в окне, затем охладить на время, считая по **бизнес-ключу** (email, id пользователя, `user:1:ip:…`). Это не HTTP QPS — см. [ограничение запросов](/ru/web/security/rate-limit).

`@aomex/attempt-limit` ведёт только квоту и lockout на общем [`Caching`](/ru/core/cache) и **не проверяет** учётные данные. Порядок обязателен: **`consume` → сравнение в бизнес-слое → при успехе `clear`**; нельзя сначала проверить пароль и только потом вызывать `consume` по исходу.

```bash
pnpm add @aomex/attempt-limit
```

## Один экземпляр в корне композиции

Создайте раз в слое сервисов. `store`, `limit`, `window`, `lockout` обязательны — «минимальной квоты по умолчанию» нет.

```typescript
// src/services/login-attempts.service.ts
import { AttemptLimit } from '@aomex/attempt-limit';
import { cache } from '@/services/cache.service';

// [!code focus:6]
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

`limit` — сколько разрешено **`consume` в окне** (целое > 0). `window.duration` / `lockout` принимают [`DurationInput`](/ru/core/cache#длительность-durationinput); дробные миллисекунды **округляются вверх** (атомарный TTL нужен в целых мс).

## Вход: consume → проверка → clear

Ключ **нормализуете вы** (регистр email, код страны телефона и т.д.); пустая строка — исключение. Сначала `consume`: только при разрешении сравниваете пароль; при успехе обязательно `clear`, иначе lockout с последнего consume останется.

```typescript
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { loginAttempts } from '@/services/login-attempts.service';
import { verifyPassword } from '@/services/user.service';

export const router = new Router();

router.post('/auth/login', {
  mount: [
    body({
      email: rule.email(),
      password: rule.string(),
    }),
  ],
  action: async (ctx) => {
    // [!code focus:18]
    const gate = await loginAttempts.consume(ctx.body.email);
    if (!gate.allowed) {
      // retryAfter: рекомендуемое ожидание в мс (остаток lockout)
      ctx.throw(429, {
        code: 'LOGIN_LOCKED',
        message: 'Слишком много попыток, попробуйте позже',
      });
    }

    const ok = await verifyPassword(ctx.body.email, ctx.body.password);
    if (!ok) {
      // Квота уже списана в consume; не отдавайте remaining наружу (антиперебор)
      ctx.throw(401, { code: 'BAD_CREDENTIALS', message: 'Неверный аккаунт или пароль' });
    }

    await loginAttempts.clear(ctx.body.email);
    ctx.send({ ok: true });
  },
});
```

Смысл:

- Уже в lockout или параллельно исчерпали квоту: `allowed: false` с `retryAfter` — **пароль не сравнивайте**.
- `consume`, при котором `count === limit`, всё ещё `allowed: true` (раунд сравнения возможен) и пишет lockout; успех — `clear`, иначе охлаждение действует.
- При ошибке **не нужен** отдельный «записать провал» — квота уже снята в `consume`.
- Кроме успешного входа, `clear` подходит для смены пароля, разблокировки админом, OAuth и других активных сбросов через разные каналы.

## Параметры конструктора

### store

Счётчики и lockout на этом [`Caching`](/ru/core/cache). Несколько процессов / реплик должны делить один бэкенд (часто Redis), иначе квота только на одной машине. Тот же экземпляр, что Session / Abuse / rate limit.

### limit

Верхняя граница consume в окне; после неё — `lockout`. Целое > 0.

### window

Окно подсчёта consume:

| `mode` | Поведение |
| --- | --- |
| `fixed` | Первый `consume` открывает окно; накопление внутри; по истечении окно целиком сбрасывается (середина окна **не** продлевает TTL) |
| `sliding` | Каждый `consume` сбрасывает срок на `duration` |

```typescript
new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'sliding', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

Пароль при входе обычно `fixed` (5 попыток / 15 мин); `sliding` — когда «пока пробуют, окно тянется».

### lockout

Длительность бана после лимита, **отдельно** от окна счёта. Пока lockout активен, отклоняется `consume`.

### keyPrefix

Фрагмент префикса ключа кэша, по умолчанию **`attempt-limit`**. Меняйте, если на одном `Caching` несколько несвязанных сценариев (вход vs PIN оплаты).

```typescript
new AttemptLimit({
  store: cache,
  limit: 3,
  window: { mode: 'fixed', duration: '10m' },
  lockout: '1h',
  keyPrefix: 'pay-pin-attempts', // [!code highlight]
});
```

### onLock

Срабатывает при **первой** записи lockout (при гонке — только победитель). Счёт и бан уже зафиксированы; throw в колбэке **не меняет** результат `consume`. Аудит / алерты — не дублируйте логику шлюза здесь.

```typescript
new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
  onLock: async (key, detail) => { // [!code focus:4]
    logger.warn({ key, count: detail.count, lockoutMs: detail.lockoutMs }, 'account locked');
  },
});
```

## rate limit, OTP и разделение ролей

| Сценарий | Инструмент |
| --- | --- |
| Залив интерфейса, QPS по IP / API Key | [Ограничение запросов](/ru/web/security/rate-limit) |
| Перебор пароля по аккаунту + охлаждение | **эта страница** `AttemptLimit` |
| Бизнес-квота за период (SMS в день, триал-баллы) | [Квота за период](/ru/web/security/quota) |
| SMS / email OTP | [OTP challenge](/ru/web/security/otp-challenge) |

Все требуют общий `Caching`; пространства ключей разные — один экземпляр подходит.

## Дальше

- [Ограничение запросов](/ru/web/security/rate-limit)
- [Квота за период](/ru/web/security/quota)
- [OTP challenge](/ru/web/security/otp-challenge)
- [Кэш](/ru/core/cache)
- [Auth](/ru/web/auth/)