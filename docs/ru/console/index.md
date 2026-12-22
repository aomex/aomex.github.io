---
outline: deep
---

# Точка входа Console-приложения

Соберите entry для команд в терминале: те же services, logger и валидаторы, что у Web, но сцена — CLI. Подходит для миграций, прогрева кэша, выгрузки OpenAPI, Cron — отработал и вышел, без занятого HTTP-порта.

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

Файл входа — в корне или в `src/` (`cli.ts` / `cli.js` и т.п.) с `new ConsoleApp` и `await app.run()`. `@aomex/console` **больше не** публикует глобальный bin `aomex` — используйте подпуть `@aomex/console/bin`: он находит cli-файл и ставит `AOMEX_RUNTIME=cli`.

Добавьте локальный script в `package.json`, после чего можно `pnpm aomex …`. `--config-file` читает корневой `node.config.json`; `.env` подхватится, если есть. Дочерние Cron сначала наследуют эти `execArgv`, затем добавляют свои Node-флаги из [`child`](/ru/plugins/cron#параметры-запуска-child-процесса-child) — CLI-флаги держите в этом одном script:

```json
{
  "scripts": {
    "aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"
  }
}
```

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const commander = new Commander();
commander.create('hello', {
  action: async () => {
    logger.info('hello from console');
  },
});

const app = new ConsoleApp({
  // [!code focus:6]
  logger, // [!code highlight]
  language: 'zh-CN',
  mount: [commanders([commander])], // [!code highlight]
});

const code = await app.run();
await app.exit(code);

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

```bash
pnpm aomex hello
# или: node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs hello
```

В бизнес-коде используйте импортированный `logger` (тот же объект, что `ctx.logger`; `ctx.logger` — для стороннего middleware и middleware внутри app). После `options({ ... })` `ctx.options` сойдётся с объявленной формой. `app.run()` только **выполняет команду и возвращает код выхода** (0 — успех); сервисы не уничтожает и `process.exit` не вызывает — удобно ассертить возврат в тестах. Для одноразового entry после `run` вызывайте `await app.exit(code)` (следующий раздел).

::: warning
При ошибке не делайте тихий return с кодом 0 — CI посчитает успехом. Бросайте исключение или добейтесь ненулевого кода от run.
:::

## run с явной подкомандой

`app.run()` разбирает и выполняет одну команду, возвращает код выхода. Без аргументов читает `process.argv` (как `pnpm aomex cache:warm` в терминале). В тестах и скриптах можно передать имя команды и флаги без подмены argv:

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

## exit: уничтожить сервисы после команды

После команды Logger, БД и кэш часто держат хендлы — event loop не пустеет, процесс висит. Вызовите **`await app.exit(code)`**: уничтожит зарегистрированные `combineServices` / `registerLifecycle`, запишет переданный `0 | 1` в `process.exitCode` и эмитит событие **`exit`**. Фреймворк **не** вызывает `process.exit` — без хендлов процесс **выйдет сам** с этим кодом; остатки хендлов оставляют процесс висеть, чтобы проще диагностировать жизненный цикл. При ошибке destroy будет `console.error`, код `1` и событие (без Logger, чтобы после destroy ленивое переподключение снова не заняло хендлы).

```typescript
const code = await app.run();
await app.exit(code);
```

Без `code` при успехе **не** перезаписывает уже установленный `process.exitCode` (всё равно `emit('exit', 0)`); при ошибке ставит `1`. `SIGINT` / `SIGTERM` / `beforeExit` идут этим путём без аргумента, чтобы не затереть ваш код ошибки. `exit()` идемпотентен: повторный вызов не гоняет `onDestroy` снова и завершает только один раз.

В тестах достаточно `await app.run(...)` и ассерта кода без `exit` (раннер сам уберёт процесс). Долгоживущий entry (например планировщик [Cron](/ru/plugins/cron)) **не** должен звать `exit` сразу после `run` — иначе сервисы разберут и расписание остановится.

::: warning
**По возможности не** слушайте `exit` только чтобы вызвать `process.exit` — это маскирует незакрытые соединения / таймеры и ломает диагностику зависания. Если процесс висит, сначала чините `onDestroy` / `registerLifecycle`. Грубый приём ниже — только когда нужно принудительно выйти с кодом:

```typescript
app.on('exit', (code) => {
  // code: при чистом завершении — переданное значение (или 0 без аргумента); при ошибке destroy — 1
  process.exit(code);
});
```

:::

## language

У CLI **нет** Accept-Language: `language` — только строка (`zh-CN`, `en-US` и т.д.), как fixed в Web: ошибки `options()` и системные подсказки на этом языке. Не передавайте объект `{ mode, header }` как в Web.

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'zh-CN', // [!code highlight]
  mount: [commanders('./src/commanders')],
});
```

Код языка с дефисом, не `zh_CN`. Согласование по заголовку в Web — [точка входа Web · language](/ru/web/#language). Свои фразы продукта — [продвинутое: i18n приложения](/ru/advanced/i18n).

## Сравнение с Web

|                | Web                               | Console                                                                             |
| -------------- | --------------------------------- | ----------------------------------------------------------------------------------- |
| Совпадение     | method + path                     | имя команды                                                                         |
| Ввод           | query / body / params             | `options()`                                                                         |
| Язык           | можно по запросу                  | только фиксированный                                                                |
| Жизненный цикл | listen + сигналы → событие `exit` | после `run` — `app.exit(code)` → событие `exit`; сигналы / `beforeExit` тот же путь |

Бизнес-сервисы и mixin-middleware работают в обоих сценах. Операционные задачи чаще в Console. Доступ к БД и внешним API — в services/, как в Web, без двух параллельных наборов.

## Дальше

- [маршрутизация команд](/ru/console/commander)
- [входные параметры](/ru/console/options)
- [генерация OpenAPI](/ru/openapi/)
- [Cron](/ru/plugins/cron)
