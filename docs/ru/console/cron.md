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
  // [!code focus:7]
  mount: [
    crons({
      commanders: './src/commanders', // [!code highlight]
      port: 9786,
    }),
    commanders('./src/commanders'),
  ],
});
```

`commanders` — **тот же каталог**, что и `commanders()` ниже. `port` 1–65535 для локального управления.

Дочерние задачи **наследуют** `process.execArgv` планировщика (`--config-file`, `--env-file`, `--import` …); фреймворк не дописывает флаги по `node.config.json`. Укажите нужные Node-флаги в scripts/команде старта cron-процесса. Лимит кучи и пулы потоков самого child задаются через `child` ниже — флаги планировщика не изолируют одну команду.

Расписание на команде (в файле [commander](/ru/console/commander)):

```typescript
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';

export const commander = new Commander();

// [!code focus:6]
commander.create('report:daily', {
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

## Перекрытия: concurrent

По умолчанию **`concurrent: 1`**: если предыдущий ещё идёт, новый tick пытается взять слот. Ждёт не больше **1 минуты** и **не дольше следующего trigger** — если слот так и не освободился, tick отбрасывается. Когда прогон закончился, слот сразу освобождается; следующий tick не ждёт хвост аренды. Нужны параллельные срабатывания в разные моменты — поднимите `concurrent` или `'infinity'`.

В один момент расписания кластер запускает не больше `concurrent` раз; квота, которую уже взяли, не возвращается. Время ожидания слота не настраивается; длительность работы по-прежнему смотрите в [stuckTimeout](#зависание-stucktimeout).

Если предыдущий часто чуть опаздывает, оставьте значение по умолчанию — новый tick сможет повторить попытку в течение этой минуты:

```typescript
commander.create('reconcile', {
  mount: [
    cron({
      time: '*/5 * * * *',
      concurrent: 1,
    }),
  ],
  action: async (ctx) => {
    await reconcile();
  },
});
```

Если полупостоянный цикл может перейти следующий trigger, следующий tick возьмёт уже свободный слот, а не пропустит весь раунд из‑за «занятой квоты». Цикл по-прежнему должен укладываться в окно через `isCurrentEpoch()` — планировщик не обрежет бизнес-работу за вас.

## Параметры запуска child-процесса: `child`

Каждый запуск по расписанию делает `spawn` отдельного Node-child для action. `child` действует только на эти child, не на планировщик `cron:start`. Даже без `child` библиотека всё равно ставит более экономный по памяти набор по умолчанию — когда много задач идут параллельно, чуть меньший RSS на процесс позволяет машине держать больше запусков.

| Опция              | Значение библиотеки, если не задано | Соответствует                                                                                                                 |
| ------------------ | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `optimizeForSize`  | `true`                              | `--optimize-for-size`                                                                                                         |
| `maxOldSpaceSize`  | не внедряется                       | Лимит кучи оставляет Node; унаследованные `--max-old-space-size` / `--max-old-space-size-percentage` планировщика сохраняются |
| `uvThreadpoolSize` | `2`                                 | env `UV_THREADPOOL_SIZE` (у libuv по умолчанию 4)                                                                             |
| `v8PoolSize`       | `1`                                 | `--v8-pool-size=1` (у Node без настройки часто 4)                                                                             |
| `mallocArenaMax`   | `2`                                 | env `MALLOC_ARENA_MAX` (имеет смысл на Linux glibc)                                                                           |

Если значений по умолчанию достаточно, `child` можно не писать. Чтобы ограничить кучу, когда много child на одной машине, задайте общий default на `crons()`:

```typescript
crons({
  commanders: './src/commanders',
  port: 9786,
  child: {
    // [!code focus:3]
    maxOldSpaceSize: 512, // MiB; контейнер 1 GiB может так оставить запас вне кучи
  },
});
```

Число — MiB, целое больше 0. Можно передать строку процента вроде `'15%'` (больше 0 и не больше 100); тогда внедряется `--max-old-space-size-percentage`. `0`, дробь, `'20 %'` или `'120%'` бросают ошибку при монтировании `crons()` / `cron()`, процесс не стартует.

Если одной команде нужны другие значения, пишите `child` на этом `cron()`. Поля **перекрывают** те же имена на `crons()`; не указанные поля остаются общими:

```typescript
commander.create('report:heavy', {
  mount: [
    cron({
      time: '0 3 * * *',
      child: {
        // [!code focus:5]
        optimizeForSize: false, // CPU-нагрузка, нужна скорость
        maxOldSpaceSize: '50%',
        uvThreadpoolSize: 4,
      },
    }),
  ],
  action: async () => {
    await heavyReport();
  },
});
```

`optimizeForSize: true` (по умолчанию) снижает RSS процесса и замедляет выполнение. При тяжёлых regex или чувствительности к времени одного прогона поставьте `false` — внедрится `--no-optimize-for-size`.

`uvThreadpoolSize` — целое от 1 до 1024. Поднимите до 4, если задача часто параллельно читает файлы, сжимает, делает async crypto или `dns.lookup()`; при большей параллельности — 8 и выше. HTTP / TCP этот пул не используют.

`v8PoolSize` — целое от 1 до 16. Берите 2 или 4, если на старте компилируется много модулей или batch явно упирается в фоновую компиляцию / GC.

`mallocArenaMax` — целое больше 0. На Linux glibc значение 2 сдерживает рост RSS из‑за многих arena; поднимите до 4, если много `worker_threads` и нативные аллокации заметно медленнее. На Alpine, macOS и других не-glibc смена обычно ничего полезного не даёт.

Чтобы отказаться от default библиотеки и снова следовать планировщику, поставьте поле в `'system'`: флаг не внедряется / env не перезаписывается. Если у планировщика уже есть тот же флаг или env, child всё равно его унаследует.

```typescript
cron({
  time: '0 * * * *',
  child: {
    optimizeForSize: 'system',
    uvThreadpoolSize: 'system',
    v8PoolSize: 'system',
    mallocArenaMax: 'system',
  },
});
```

Флаги `child` добавляются **после** унаследованного `execArgv`, поэтому при том же имени Node-флага побеждает копия child. `UV_THREADPOOL_SIZE` / `MALLOC_ARENA_MAX` тоже перекрывают значения, унаследованные от планировщика.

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

В цикле каждый `isAlive()` / `isCurrentEpoch()` продлевает stuck (без явного `stuckTimeout` тоже пересчёт с «сейчас» + 20 мин). Зависание внутри `await` без вызовов — таймер дойдёт до конца:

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

| Ситуация                                                         | Поведение                                                         |
| ---------------------------------------------------------------- | ----------------------------------------------------------------- |
| Интервал **<** 20 мин                                            | Убить, если завис > **20 мин** с запуска                          |
| Интервал **≥** 20 мин                                            | Перед следующим trigger — `SIGTERM`; если всё ещё жив — `SIGKILL` |
| Следующий trigger уже наступил                                   | Этот раунд больше не берёт слот и не стартует child               |
| После `isAlive()` / `isCurrentEpoch()` без своего `stuckTimeout` | Новый отсчёт **20 мин** с момента вызова                          |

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

| Способ                          | Когда                                 |
| ------------------------------- | ------------------------------------- |
| `@aomex/cron` в процессе        | С `options()`, mutex, HTTP-управление |
| Системный crontab → `aomex xxx` | Минимализм, без mutex в процессе      |

## Дальше

- Команды: [Commander](/ru/console/commander)
- CLI-опции: [Options](/ru/console/options)
- Console: [Console-приложение](/ru/console/)
