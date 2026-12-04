---
outline: deep
---

# Планировщик Cron

В процессе Console запускать уже существующие команды по расписанию: ручной `aomex report:daily` и cron — **один** action и тот же `options()`. `crons()` поднимает планировщик и HTTP-управление; `cron()` на mount команды задаёт расписание. Несколько реплик — общий store, иначе дубли срабатываний.

```bash
pnpm add @aomex/cron
```

## ConsoleApp: crons()

`crons()` в Console сканирует `commanders` с `cron()` и в срок запускает action тем же путём, что CLI. Локальный HTTP для статуса/остановки (`port` обязателен). **Только Console**, не WebApp.

::: warning
На `WebApp.mount` смешиваются HTTP и cron — держите раздельно.
:::

```typescript
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
  mount: [
    // [!code focus:7]
    crons({
      commanders: './src/commanders', // [!code highlight]
      port: 9786,
    }),
    commanders('./src/commanders'),
  ],
});
```

`commanders` — **тот же каталог**, что и `commanders()` ниже. `port` 1–65535 для локального управления.

Дочерние задачи **наследуют** `process.execArgv` планировщика (`--config-file`, `--env-file`, `--import` …); фреймворк не дописывает флаги по `node.config.json`. Укажите нужные Node-флаги в scripts/команде старта cron-процесса.

Расписание на команде (в файле [commander](/ru/console/commander)):

```typescript
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';

export const commander = new Commander();

commander.create('report:daily', {
  // [!code focus:6]
  mount: [cron('0 9 * * *')], // [!code highlight]
  action: async (ctx) => {
    await sendReport();
  },
});
```

Строка эквивалентна `{ time: '...' }` (пять полей с минуты или шесть с секундами). Поля вместо строки (неуказанное — `*` / секунды `0`):

```typescript
commander.create('heartbeat', {
  mount: [
    cron({
      // [!code focus:4]
      minute: '*/15',
      hour: '9-17',
      dayOfWeek: '1-5', // пн–пт, каждые 15 мин в рабочие часы
    }),
  ],
  action: async () => {
    await ping();
  },
});
```

Перекрывающиеся запуски одного плана — увеличьте `concurrent` или `'infinity'`:

```typescript
cron({
  time: '0 * * * *',
  concurrent: 'infinity', // [!code highlight]
});
```

Процесс часто как сервис; отладка — тот же `aomex` вручную. `crons()` регистрирует подкоманды управления (`cron:stats`, `cron:stop` — см. `--help` пакета).

## Долгие задачи: ctx.cron

У cron и ручного CLI общий Console-контекст. **ctx.cron** даёт время планирования и два разных «жив ли процесс» — **не смешивайте** в одном условии цикла.

- `scheduleTime` / `executionTime` / `nextScheduleTime` — логи, аудит
- `isAlive()` — останов по команде ops
- `isCurrentEpoch()` — ещё в окне текущего срабатывания

Каждый вызов `isAlive()` / `isCurrentEpoch()` **перезапускает** таймер stuck-таймаута (на возврат не влияет) — полупостоянный цикл с проверками не убьётся дефолтным stuck.

Аудит:

```typescript
import { logger } from '@/services/logger.service';

commander.create('report:daily', {
  mount: [cron('0 9 * * *')],
  action: async (ctx) => {
    logger.info({
      scheduleTime: ctx.cron.scheduleTime.toISOString(),
      executionTime: ctx.cron.executionTime.toISOString(),
      nextScheduleTime: ctx.cron.nextScheduleTime.toISOString(),
    });
    await sendReport();
  },
});
```

### isAlive(): цикл до остановки

Очередь, опрос — `while (ctx.cron.isAlive())`. После `cron:stop` — `false`; без проверки процесс крутится до kill или stuck.

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    // [!code highlight]
    await drainQueue();
  }
};
```

### isCurrentEpoch(): уложиться в окно

Пакетная работа до следующего cron — перед шагом `isCurrentEpoch()`: `false` — выход, остаток следующему запуску.

```typescript
action: async (ctx) => {
  for (const chunk of chunks) {
    if (!ctx.cron.isCurrentEpoch()) {
      // [!code highlight]
      break;
    }
    await processChunk(chunk);
  }
};
```

## Перекрытия: concurrent и waitingTimeout

По умолчанию **`concurrent: 1`**: предыдущий ещё идёт — новый ждёт слот до **`waitingTimeout`**, потом отбрасывается. Нужны параллельные срабатывания — поднимите `concurrent` или `'infinity'`.

`waitingTimeout` по умолчанию **`10s`**, мс или `'30s'` / `'1m'`; **`0`** — не ждать. Это очередь на **слот**, не длительность работы — см. [stuckTimeout](#зависание-stucktimeout).

Если предыдущий чуть задерживает точку срабатывания:

```typescript
commander.create('reconcile', {
  mount: [
    cron({
      // [!code focus:5]
      time: '*/5 * * * *',
      concurrent: 1,
      waitingTimeout: '30s', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    await reconcile();
  },
});
```

Без очереди:

```typescript
cron({
  time: '0 * * * *',
  concurrent: 1,
  waitingTimeout: 0, // [!code highlight]
});
```

## Параметры CLI: args

С расписанием нужны аргументы CLI — **`args`**, проходят тот же [options()](/ru/console/options):

```typescript
import { cron } from '@aomex/cron';
import { options } from '@aomex/console';
import { rule } from '@aomex/common';

commander.create('export', {
  mount: [
    cron({
      // [!code focus:6]
      time: '0 2 * * *',
      args: ['--out', '/data/nightly.csv', '--limit', '1000'], // [!code highlight]
    }),
    options({
      out: rule.string(),
      limit: rule.int().min(1).default(100),
    }),
  ],
  action: async (ctx) => {
    await exportCsv(ctx.options);
  },
});
```

## Зависание: stuckTimeout

Долгий или зависший child: по **stuckTimeout** — `SIGTERM`, затем `SIGKILL`. Отсчёт с **старта** child; > 0; мс или `'10m'`, `'1 hour'`.

```typescript
commander.create('report:hourly', {
  mount: [
    cron({
      // [!code focus:5]
      time: '0 * * * *',
      stuckTimeout: '45m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    await heavyReport();
  },
});
```

В цикле каждый `isAlive()` / `isCurrentEpoch()` продлевает stuck (без явного `stuckTimeout` тоже пересчёт с «сейчас» + 30 мин). Зависание внутри `await` без вызовов — таймер дойдёт до конца:

```typescript
commander.create('queue:drain', {
  mount: [
    cron({
      minute: '*',
      stuckTimeout: '10m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    while (ctx.cron.isAlive()) {
      // [!code highlight]
      // каждый isAlive продлевает; зависший drainQueue >10m всё равно убьют
      await drainQueue();
    }
  },
});
```

**Без** `stuckTimeout` — автоматические правила:

| Ситуация                                                                     | Поведение                                                                                           |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Интервал **<** 30 мин                                                | Убить, если завис > **30 мин** с запуска                                                            |
| Интервал **≥** 30 мин                                                   | Выход за **10 с** до следующего trigger; если уже в этом окне — слот сразу, child **не** стартует |
| После `isAlive()` / `isCurrentEpoch()` без своего `stuckTimeout` | Новый отсчёт **30 мин** с момента вызова                                                            |

Процесс не завершается после action — отдельная принудительная остановка (предупреждение, затем kill), не путать со stuck. Нормально: action завершился, процесс вышел.

## Несколько реплик: общий store

Дефолтный `store` — `Caching` (memory): один Console. Несколько Pod — каждый сработает сам → дубли писем/сверок.

Один глобальный запуск на `concurrent` — **общий `Caching`** (часто Redis) в `crons()`:

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

crons({
  commanders: './src/commanders',
  port: 9786,
  store: new Caching(
    // [!code highlight]
    new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }),
  ),
});
```

::: warning
Память по умолчанию на каждой реплике — cron на **каждой**. Один процесс локально — Redis не обязателен.
:::

| Способ                        | Когда                          |
| --------------------------- | ----------------------------------- |
| `@aomex/cron` в процессе        | С `options()`, mutex, HTTP-управление |
| Системный crontab → `aomex xxx` | Минимализм, без mutex в процессе        |

## Дальше

- Команды: [Commander](/ru/console/commander)
- CLI-опции: [Options](/ru/console/options)
- Console: [Console-приложение](/ru/console/)