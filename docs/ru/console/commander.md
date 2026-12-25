---
outline: deep
---

# Маршрутизация команд

Console выбирает работу по **имени команды**, например `hello` или `cache:warm`. Вы регистрируете эти команды через `Commander` в файле, затем в `mount` [точки входа Console](/ru/console/) вешаете их через `commanders(...)`. Только тогда терминал сможет их запустить.

В Web на каждый файл свой Router, затем `routers('./src/routers')` вешает их все. Console устроен так же: файлы делятся по предметной области, вход только вешает.

Сначала убедитесь, что `pnpm aomex hello` из [точки входа Console](/ru/console/) уже запускается и что скрипт `aomex` в `package.json` указывает на `@aomex/console/bin`. Параметры вроде `--key` — на странице [входные параметры](/ru/console/options). Эта страница закрывает регистрацию команды и её подключение. Когда закончите, из корня проекта можно запустить `pnpm aomex cache:warm`, и `pnpm aomex -h` покажет эту команду.

## Создать команду и повесить каталог

Создайте `cache.cmd.ts` в `src/commanders/` (соглашение скаффолда — имя `xxx.cmd.ts`). Вставьте блок ниже целиком.

- **Commander**: контейнер связанных команд. Можно задать префикс, например `cache:`.
- **prefix (префикс)**: ставится перед именем команды. `prefix: 'cache:'` плюс `create('warm')` снаружи даёт `cache:warm`.

```typescript
// src/commanders/cache.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'cache:',
});

commander.create('warm', { // [!code focus:11]
  docs: { summary: 'Прогреть кэш' },
  mount: [
    options({
      key: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    logger.info(`warming ${ctx.options.key ?? 'all'}`);
  },
});

commander.create(['flush', 'clear'], {
  docs: { summary: 'Очистить кэш' },
  action: async () => {
    logger.info('cache cleared');
  },
});
```

Обязательно **`export` этот экземпляр Commander**. `commanders('./src/commanders')` сканирует каталог и собирает экспортированные Commander. Имя экспорта можно оставить `commander`, как в скаффолде. Если забыть `export`, файл есть, а команда не повесится.

Первый аргумент `create` — имя команды. Если передать массив строк, несколько имён указывают на одну команду: `flush` и `clear` выше выполняют один и тот же `action`, чтобы старое имя скрипта и новое могли сосуществовать.

Во втором аргументе `create` на этом шаге запомните:

- `docs.summary`: заголовок в списке `pnpm aomex -h`.
- `mount`: middleware самой этой команды. Выше повешен `options({ … })`, поэтому в `action` можно читать `ctx.options.key`.
- `action`: функция, которая делает работу. Запросы к базе и сторонним API по-прежнему живут в [слое сервисов](/ru/core/service), здесь только оркестрация.

Если `action` бросает исключение (в том числе если падает `await`), команда завершается с ошибкой, код выхода процесса `1`. Если при ошибке просто сделать `return`, снаружи это выглядит как успех, и CI решит, что всё отработало.

Файл команды готов, его ещё нужно повесить во входе. Откройте `src/cli.ts` и переключитесь на сканирование каталога. Прежний рукописный `hello` во входе можно убрать. Если скаффолд уже положил `hello` в `src/commanders/hello.cmd.ts`, после сканирования каталога команда по-прежнему запустится.

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console'; // [!code --]
import { commanders, ConsoleApp } from '@aomex/console'; // [!code ++]
import { logger } from '@/services/logger.service';

const commander = new Commander(); // [!code --]
commander.create('hello', { // [!code --]
  action: async () => { // [!code --]
    logger.info('hello from console'); // [!code --]
  }, // [!code --]
}); // [!code --]

const app = new ConsoleApp({
  logger,
  language: 'ru-RU',
  mount: [commanders([commander])], // [!code --]
  mount: [commanders('./src/commanders')], // [!code ++]
});

if (import.meta.main) {
  const code = await app.run();
  await app.exit(code);
}

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

`commanders('./src/commanders')` значит: найти в этом каталоге все экспортированные Commander и повесить их на приложение. Позже, если добавить в каталог `user.cmd.ts`, править `cli.ts` не нужно.

Можно передать массив экземпляров — так удобно в тестах или если нужно повесить только часть команд:

```typescript
import { commander as cacheCommander } from '@/commanders/cache.cmd';

mount: [commanders([cacheCommander])],
```

Если в каталоге есть файлы, которые не нужно сканировать, передайте объект. `pattern` — путь для сканирования, `ignore` — исключения:

```typescript
mount: [
  commanders({
    pattern: ['./src/commanders/*.cmd.ts'],
    ignore: ['./src/commanders/*.spec.ts'],
  }),
],
```

Если забыть написать `commanders(...)` в `mount` у `ConsoleApp`, даже правильный `cache.cmd.ts` не даст терминалу найти `cache:warm`.

## Запустить и посмотреть терминал

В **корне проекта**:

```bash
pnpm aomex cache:warm --key users
pnpm aomex cache:clear
pnpm aomex -h
```

При успехе:

- Первая команда печатает лог вроде `warming users`. Если `--key` не передан, поле необязательное, поэтому будет `warming all`.
- Вторая печатает `cache cleared`. У `cache:flush` тот же эффект.
- В списке `pnpm aomex -h` видны `cache:warm`, `cache:flush`, `cache:clear`, заголовки — те `summary`, которые вы написали.

Справка по опциям одной команды:

```bash
pnpm aomex cache:warm --help
```

Если настроено неверно:

- В имени нет префикса, например набрали `pnpm aomex warm`: терминал пишет, что команда не существует, код выхода `1`. Если имя близко, может появиться `Команды «warm» не существует. Вы имеете в виду "aomex cache:warm"?`.
- В префиксе забыли двоеточие: написали `prefix: 'cache'` и `create('warm')` — снаружи получится `cachewarm`, это не совпадёт с `cache:warm` в документации и скриптах.

## Собрать группу команд префиксом

`prefix` — необязательная строка при создании Commander, по умолчанию пустая. Разбиение по области (`cache:`, `user:`, `report:`) снижает риск совпадения имён в разных файлах и помогает в списке справки сразу увидеть одну группу.

```typescript
// src/commanders/user.cmd.ts
import { Commander } from '@aomex/console';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'user:', // [!code highlight]
});

commander.create('sync', {
  docs: { summary: 'Синхронизировать профили пользователей' },
  action: async () => {
    logger.info('user sync done');
  },
});
```

Затем:

```bash
pnpm aomex user:sync
```

Один файл — один Commander и один префикс: так проще всего делить команды. Под одним префиксом не регистрируйте одно и то же итоговое имя дважды.

## Повесить одно middleware на всю группу

`mount` в `new Commander({ mount: […] })` действует на каждую команду этого Commander. Подходит, когда «вся группа сначала делает одно и то же» — например, печатает строку старта.

```typescript
// src/commanders/cache.cmd.ts
import { Commander } from '@aomex/console';
import { middleware } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'cache:',
  mount: [
    middleware.console(async (ctx, next) => { // [!code focus:4]
      logger.info(`start ${ctx.input.command}`);
      await next();
    }),
  ],
});

commander.create('warm', {
  action: async () => {
    logger.info('warming');
  },
});
```

`middleware.console` значит, что это middleware для Console. `await next()` продолжает цепочку и в итоге входит в `action`. Здесь `ctx.input.command` — текущее имя команды (уже с префиксом).

Свой `mount` у одной команды (например `options()`, нужный только ей) пишется во втором аргументе `create`. Понятие middleware — на странице [middleware](/ru/core/middleware).

## Текст справки docs

Заголовок в списке `--help` берётся из `docs.summary`. Более длинное описание пишите в `docs.description`, можно с переносами строк; при `pnpm aomex имя-команды --help` этот текст появится. Описание полей пишется в [правилах options()](/ru/console/options), эти два места дополняют друг друга.

Сначала вставьте блок ниже в соответствующий файл Commander и проверьте, что `--help` показывает описание. В начале файла уже должен быть `import { logger } from '@/services/logger.service'`. Настоящую сборку отчёта положите в [слой сервисов](/ru/core/service).

```typescript
commander.create('report:monthly', {
  docs: { // [!code focus:8]
    summary: 'Сформировать отчёт за прошлый месяц',
    description: `
Забрать сводку за прошлый месяц из хранилища и записать в exports/.

Без дополнительных параметров обрабатываются все арендаторы.
`,
  },
  action: async () => {
    logger.info('monthly report');
  },
});
```

Если команда не должна появляться в списке справки, поставьте `docs.showInHelp` в `false`. Команда по-прежнему выполняется, просто `pnpm aomex -h` её не показывает. Подходит для внутренних команд диагностики. Тогда `pnpm aomex debug:dump --help` скажет, что использование этой команды не найдено. Фрагмент ниже тоже требует, чтобы в начале файла уже был импорт `logger`.

```typescript
commander.create('debug:dump', {
  docs: {
    summary: 'Выгрузить отладочную информацию',
    showInHelp: false, // [!code highlight]
  },
  action: async () => {
    logger.info('debug dump');
  },
});
```

`showInHelp` по умолчанию `true`. Обычным бизнес-командам этот пункт писать не нужно.

## Выключить команду в зависимости от окружения

При `disabled: true` команда не регистрируется: её нет в списке справки, терминал тоже скажет, что команда не существует. По умолчанию `false`. Удобно делать переключатель фичи через переменную окружения: если что-то сломалось, можно сначала выключить, потом выкатывать.

```typescript
commander.create('sync', {
  disabled: process.env['FEATURE_SYNC'] !== '1', // [!code highlight]
  docs: { summary: 'Синхронизировать внешние данные' },
  action: async () => {
    logger.info('sync done');
  },
});
```

Чтобы локально запустить эту команду, сначала задайте переменную окружения в текущем терминале, например `FEATURE_SYNC=1 pnpm aomex sync` (точная запись зависит от оболочки). Если переменная не равна `1`, вы увидите, что команда не существует.

## Общий вход с Cron и OpenAPI

Задача по расписанию и ручной запуск используют одну команду: во втором аргументе `create` в `mount` дополнительно повесьте `cron({ … })`, см. [Cron](/ru/console/cron). Параметры, которые передаёт расписание, тоже должны идти через тот же `options()`.

Чтобы записать OpenAPI в файл, в `mount` у `ConsoleApp` одновременно повесьте `openapi({ … })` и `commanders('./src/commanders')`, см. [генерация OpenAPI](/ru/openapi/).

Как объявлять параметры — на странице [входные параметры](/ru/console/options). Вход и код выхода — на странице [точка входа Console](/ru/console/).
