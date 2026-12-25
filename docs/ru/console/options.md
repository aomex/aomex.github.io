---
outline: deep
---

# Входные параметры

В терминале вы пишете переключатели вроде `--out ./a.csv` и `-d 2024-01-01`. `options()` собирает их в **`ctx.options`**. Правила те же, что у query / body в Web: общий набор [валидаторов](/ru/validators/). После успешной проверки `ctx.options.limit` уже number, вручную вызывать `Number(...)` не нужно. Если проверка не проходит, команда не входит в `action`, процесс завершается с ненулевым кодом.

Командная строка почти всегда передаёт плоские строки. Сложную структуру лучше разбить на несколько плоских полей. Если запихнуть JSON в одну строку и потом вручную сделать `JSON.parse`, типы и сообщения об ошибке пропадут.

Сначала убедитесь, что из [точки входа Console](/ru/console/) работает `pnpm aomex …` и что вы умеете зарегистрировать команду через `create` в `src/commanders/` по странице [маршрутизация команд](/ru/console/commander). Общие цепочки `optional()`, `default()`, `min()` — на странице [общие цепочки](/ru/validators/chain). Здесь только то, как они ведут себя в командной строке. После этого при успешном экспорте в терминале будет стартовый лог; если намеренно не передать или передать неверное значение, вы увидите текст ошибки проверки и код выхода `1`.

## Повесить options() на export

Создайте `export.cmd.ts` в `src/commanders/` (если каталога ещё нет — сначала создайте его). Вставьте блок ниже целиком. Проверьте, что в `mount` у `src/cli.ts` уже есть `commanders('./src/commanders')`.

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  docs: { summary: 'Экспорт CSV' },
  mount: [
    options( // [!code focus:13]
      {
        out: rule.string().docs({ description: 'Путь вывода' }),
        date: rule.date('yyyy-MM-dd').optional(),
        limit: rule.int().min(1).default(100),
        verbose: rule.boolean().default(false),
      },
      {
        out: ['o'],
        date: ['d'],
        verbose: ['v'],
      },
    ),
  ],
  action: async (ctx) => {
    const { out, date, limit, verbose } = ctx.options;
    if (verbose) {
      logger.info(`export start out=${out} date=${date} limit=${limit}`);
    }
    logger.info(`would write ${limit} rows to ${out}`);
  },
});
```

У `options()` два аргумента:

1. **Таблица полей**: ключ — длинное имя опции в командной строке. `out` соответствует `--out`, `limit` — `--limit`.
2. **Таблица псевдонимов (необязательно)**: `out: ['o']` значит, что `-o` и `--out` пишут в одно поле. Псевдонимы раскрываются до проверки, короткая и длинная формы не становятся двумя полями.

После этого форма `ctx.options` совпадает с таблицей полей:

- `out` — обязательный string. Если `--out` не передан, проверка не проходит.
- У `limit` есть `default(100)`. Даже если вы его не передали, значение — number `100`, в типах поле не пропадает.
- `verbose` по умолчанию `false`. Если в командной строке написали `--verbose` или `-v`, значение `true`.
- `date` необязателен. Если передали `2024-01-01` и формат верный, после проверки это `Date`; если не передали — `undefined`.

`rule.int().min(1)` значит, что limit должен быть целым ≥ 1. Для номера страницы и количества записей, которые начинаются с 1, надёжнее написать `min(1)` в правиле, чем проверять уже внутри `action`.

Описание поля задаётся через `docs({ description: '…' })` и появляется в `pnpm aomex export --help`. Сами цепочки правил — на странице [общие цепочки](/ru/validators/chain); формат даты — на странице [rule.date()](/ru/validators/rules/date).

Не разбирайте `process.argv` внутри `action`. Типов не будет, ошибка проверки тоже не свернётся в единый ненулевой код выхода.

## Сначала успешный запуск, потом намеренная ошибка

В **корне проекта**:

```bash
pnpm aomex export --out ./a.csv -d 2024-01-01 --limit 50 -v
pnpm aomex export --help
```

Первая команда передала `-v`. При успехе терминал примерно сначала печатает info-лог (точный вид зависит от транспортов Logger), затем снова появляется приглашение, код выхода `0`:

```text
export start out=./a.csv date=... limit=50
would write 50 rows to ./a.csv
```

Если не передать `--limit`, `ctx.options.limit` равен `100`. Если не передать `-v`, `verbose` равен `false`, первая строка стартового лога не печатается.

`pnpm aomex export --help` перечисляет `out` / `date` / `limit` / `verbose`, ваши псевдонимы `-o`, `-d`, `-v` и значение по умолчанию `100` у `limit`.

Намеренно не передавайте обязательный `--out`:

```bash
pnpm aomex export --limit 50
echo $?
```

Тогда **`action` не выполняется**, строки `would write …` вы не увидите. При `language: 'ru-RU'` в терминале появится лог уровня error с текстом вроде:

```text
out обязателен
```

`echo $?` печатает `1`. В CI проверяйте код выхода, а не только наличие какой-то строки.

Теперь ошибка типа: задайте limit равным `0` (правило требует минимум 1):

```bash
pnpm aomex export --out ./a.csv --limit 0
```

В терминале будет ошибка вроде `limit выходит за допустимый диапазон значений`, код выхода снова `1`. Поставьте `--limit` равным `50` или опустите его (сработает значение по умолчанию 100) — команда снова пройдёт.

Код языка выбирает язык этих сообщений, см. [точка входа Console · language](/ru/console/#language).

## Как передавать булев переключатель

`rule.boolean()` в командной строке обычно работает так:

- Написали `--verbose` или `-v`: получается `true`
- Не написали: если задан `default(false)`, получается `false`
- Нужно явно выключить: можно написать `--no-verbose` (получится `false`)

Добавьте `verbose` в уже существующую таблицу полей в вашем файле. Ниже самая короткая команда, чтобы проверить переключатель:

```typescript
commander.create('export', {
  mount: [
    options({
      verbose: rule.boolean().default(false), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    logger.info(`verbose=${ctx.options.verbose}`);
  },
});
```

Блок длиннее четырёх строк, highlight отмечает строку со значением по умолчанию. Если не задать `default(false)` и не написать `optional()`, отсутствие `--verbose` считается ошибкой обязательного поля.

## Скрипт миграции: направление, шаги, только прогон

Миграции базы и пакетная обработка часто требуют три переключателя: куда мигрировать, сколько шагов, и нужен ли только сухой прогон без записи. Объявите их в `options()` через `rule.enum()` и `rule.boolean()`. Ручной запуск и CI передают один и тот же `--dry-run`. Ошибка проверки сразу даёт ненулевой выход — надёжнее, чем разбирать строку внутри `action`.

Создайте `src/commanders/migrate.cmd.ts`:

```typescript
// src/commanders/migrate.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('migrate', {
  docs: { summary: 'Выполнить миграцию базы' },
  mount: [
    options({ // [!code focus:5]
      direction: rule.enum(['up', 'down'] as const).default('up'),
      steps: rule.int().min(1).optional(),
      dryRun: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => {
    const { direction, steps, dryRun } = ctx.options;
    if (dryRun) {
      logger.info(`dry-run direction=${direction} steps=${steps ?? ''}`);
      return;
    }
    logger.info(`migrate direction=${direction} steps=${steps ?? 'all'}`);
  },
});
```

```bash
pnpm aomex migrate --dry-run
pnpm aomex migrate --direction down --steps 1
```

С `--dry-run` печатается только лог прогона, до настоящей миграции дело не доходит. `--direction` может быть только `up` или `down`; значение `sideways` не проходит проверку, код выхода `1`.

Настоящую работу с базой положите в [слой сервисов](/ru/core/service). `logger.info('migrate …')` выше — заглушка, чтобы сначала убедиться, что параметры уже собраны.

## Общие параметры с задачами по расписанию

Когда [Cron](/ru/console/cron) срабатывает по времени, он собирает `args` в ту же командную строку, которую вы набрали бы руками, и снова прогоняет **тот же** `options()`. Имена полей и типы должны совпадать с `pnpm aomex export --out …`. Иначе расписание сработает, но проверка на этом шаге упадёт.

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { cron } from '@aomex/cron';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  mount: [
    cron({
      time: '0 2 * * *',
      args: ['--out', '/data/nightly.csv', '--limit', '1000'], // [!code highlight]
    }),
    options({
      out: rule.string(),
      limit: rule.int().min(1).default(100),
    }),
  ],
  action: async (ctx) => {
    logger.info(`export out=${ctx.options.out} limit=${ctx.options.limit}`);
  },
});
```

Чтобы `cron()` заработал, в Console ещё нужно повесить планировщик, см. [Cron](/ru/console/cron). Имена в `args` должны быть `out` и `limit`. Если написать `--output`, это не совпадёт с `out` в `options()`. Каталог `/data` в проде должен заранее существовать, у процесса должны быть права на запись.

`args` у задачи по расписанию используют те же имена опций, что и ручной запуск. Сложную структуру разбивайте на плоские поля. Локально чаще сверяйте поля через `--help`; при ошибке смотрите код выхода и текст проверки.

Как разнести команды по файлам и добавить префикс — на странице [маршрутизация команд](/ru/console/commander). Цепочки правил — на страницах [общие цепочки](/ru/validators/chain) и [валидаторы](/ru/validators/).
