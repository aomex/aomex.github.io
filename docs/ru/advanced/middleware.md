---
outline: deep
---

# Пользовательский middleware

[Middleware](/ru/core/middleware) — слой функций: при входе запроса что-то сделать, после бизнеса ещё можно закрыть работу. Для повседневной сборки хватает `middleware.mixin`, `.skip()` и `dependsOn`. Иногда в рантайме нужно что-то сделать, а при генерации OpenAPI или справки Console ещё дописать строку в контракт. Если эти две вещи живут в одном middleware, правка в одном месте меняет обе стороны.

Когда закончите эту страницу, у каждого запроса будет `traceId`, его можно прочитать в action; в сгенерированном Swagger будет заголовок ответа `X-Trace-Id`. Сначала научитесь вешать middleware — [middleware](/ru/core/middleware). У Web-проекта уже должен быть `src/web.ts`.

## Сначала разделите mixin, web и console

| Нужный эффект | Что брать |
| --- | --- |
| Только менять `ctx` в рантайме, документацию не трогать | `middleware.mixin` (см. [middleware](/ru/core/middleware)) |
| Web: рантайм + правка OpenAPI | `middleware.web({ fn, openapi })` |
| Console: рантайм + правка `--help` | `middleware.console({ fn, help })` |

`middleware.web` можно повесить только на Web; `middleware.console` — только на Console. Если обеим сторонам нужна одна логика, сначала вынесите обычную функцию, затем оберните по разу.

В `middleware.web` можно передать и одну функцию: это то же, что написать только `fn` и не менять документацию.

## Сначала пусть у каждого запроса будет traceId

Цель: на каждый запрос сгенерировать `traceId`, чтобы последующий action мог его прочитать.

Обобщение в `middleware.web<{ readonly traceId: string }>` говорит TypeScript: «этот middleware повесит на ctx `traceId`». После этого поле появится в подсказках у следующих middleware и у action того же маршрута. Если только присвоить и не написать обобщение, в рантайме значение есть, а в типах его как будто нет.

Создайте `src/middleware/trace-id.md.ts` (файлы middleware принято называть с суффиксом `.md.ts`, как в скаффолде):

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID(); // [!code highlight]
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
});
```

Обязательно вызовите `next()`, иначе запрос не пойдёт дальше. Здесь `return next()` отдаёт последующий поток. Если забыть `next()`, запрос остановится на этом слое.

Повесьте на приложение. Откройте `src/web.ts` и положите `traceId` в `mount` перед `routers(...)`:

```typescript
import { routers, WebApp } from '@aomex/web';
import { traceId } from '@/middleware/trace-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    traceId,
    routers('./src/routers'),
  ],
});
```

Если глобальный middleware повесил поле на ctx, его ещё нужно объявить во входном файле, иначе action не получит подсказку. У скаффолда обычно уже есть похожий `declare module`. Если нет — допишите в конец `src/web.ts` (`app` замените на имя вашего экземпляра):

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

В action любого маршрута теперь можно читать `ctx.traceId`:

```typescript
action: async (ctx) => {
  ctx.send({ ok: true, traceId: ctx.traceId });
};
```

После старта сервиса:

```bash
curl -i http://localhost:3000/
```

В заголовках ответа должен быть `X-Trace-Id`. В Swagger описания этого заголовка ещё не будет: рантайм и документация пишутся отдельно.

Без обобщения в action у `ctx.traceId` нет подсказки. То же, если во входе нет `declare module`. Повесить `middleware.web` на Console — ошибка типов, нужен `middleware.console`. Если health-check всё ещё режет аутентификация, используйте `.skip()`, см. [middleware · skip](/ru/core/middleware#обход-через-skip).

## Добавить хуки OpenAPI

В тот же объект аргументов `middleware.web` добавьте `openapi`. При генерации документации, обходя маршруты, эти хуки вызываются, и вы можете изменить текущий operation или весь document.

Хуки выбирают по порядку обхода, все писать не обязательно:

| Хук | Когда использовать |
| --- | --- |
| `onDocument` | До обхода конкретных путей: записать схемы аутентификации, глобальные `components` |
| `onPath` | При входе в один path изменить объект path |
| `onMethod` | Добавить текущему operation параметры, ответы, security |
| `postMethod` | На том же operation, после остальных вставок, закрыть работу |
| `postPath` | Закрыть этот path |
| `postDocument` | Закрыть весь документ |

Если в хуке сломать структуру, сервис при старте может не упасть — проверяйте результат генерации. Шаги генерации — [генерация OpenAPI](/ru/openapi/).

Если в рантайме заголовок есть, а в Swagger нет, скорее всего написали `fn` и забыли `openapi`, или генерация не увидела маршрут с этим middleware.

### onMethod: изменить текущий интерфейс

Каждому интерфейсу, на котором висит `traceId`, добавьте описание заголовка ответа. Замените `src/middleware/trace-id.md.ts` на:

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID();
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
  openapi: { // [!code ++]
    onMethod(methodItem) { // [!code ++]
      methodItem.responses ||= {}; // [!code ++]
      const ok = methodItem.responses['200']; // [!code ++]
      if (ok && typeof ok === 'object' && 'description' in ok) { // [!code ++]
        ok.headers ||= {}; // [!code ++]
        ok.headers['X-Trace-Id'] = { // [!code ++]
          schema: { type: 'string', format: 'uuid' }, // [!code ++]
          description: 'ID трассировки запроса', // [!code ++]
        }; // [!code ++]
      } // [!code ++]
    }, // [!code ++]
  }, // [!code ++]
});
```

Снова запустите генерацию или откройте Swagger. На operation, где висит этот middleware и объявлен ответ 200, должен появиться `X-Trace-Id`. Если маршрут не писал `response()`, слота 200 может ещё не быть — хук сначала должен убедиться, что структура на месте.

Во втором аргументе `onMethod` есть `document`, `pathName`, `pathItem`, `methodName` — используйте, когда нужно ветвиться по пути.

### onDocument: тронуть всю спецификацию

Схемы аутентификации, глобальные `components` и другие блоки, общие для всех operation, пишите через `onDocument` до обхода маршрутов:

```typescript
import { middleware } from '@aomex/common';

export const bearerOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    onDocument(document) { // [!code highlight]
      document.components ||= {};
      document.components.securitySchemes = {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      };
    },
  },
});
```

Повесьте его на `WebApp.mount`. После генерации в документе должен появиться `bearerAuth`. Саму проверку токена по-прежнему делает middleware аутентификации, см. [аутентификацию](/ru/web/auth/).

### onPath: изменить один путь

Когда целому path (всем методам под ним) нужно пояснение, используйте `onPath`:

```typescript
import { middleware } from '@aomex/common';

export const markAdminPath = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:7]
    onPath(pathItem, opts) {
      if (opts.pathName.startsWith('/admin')) {
        pathItem.summary = 'Интерфейсы админки';
      }
    },
  },
});
```

### postMethod: дождаться, пока другие допишут

`postMethod` выполняется на том же operation после остальных вставок (`response()` на маршруте, формат ошибок и т.д.) и удобен, чтобы единообразно дописать поля. Например, интерфейсам без `security` проставить схему по умолчанию:

```typescript
import { middleware } from '@aomex/common';

export const defaultBearerSecurity = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postMethod(methodItem) { // [!code highlight]
      if (!methodItem.security) {
        methodItem.security = [{ bearerAuth: [] }];
      }
    },
  },
});
```

Если повесить на глобальный `mount`, хук пробежит каждый найденный operation. Если нужно только часть маршрутов — повесьте на `mount` этих маршрутов.

### postPath / postDocument

`postPath` вызывается после того, как методы этого path уже обработаны; сигнатура как у `onPath`. `postDocument` вызывается в конце всего документа; сигнатура как у `onDocument`. Нужны, когда сначала должны отработать предыдущие хуки, а потом всё правится разом.

```typescript
import { middleware } from '@aomex/common';

export const finishOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postDocument(document) {
      document.info.description = 'Пример API';
    },
  },
});
```

Если middleware в рантайме ничего не делает и существует только ради документации, сначала посмотрите, нельзя ли это написать в `docs` маршрута или в конфигурации генератора. Пустой слой делает `mount` труднее читать.

## Console: дописать пояснение в справку

Когда терминальной команде нужно дописать кусок в `--help`, используйте `middleware.console` и `help`. `fn` по-прежнему рантайм-логика; `help` вызывается при сборе дерева справки.

Хуки справки:

| Хук | Когда использовать |
| --- | --- |
| `onDocument` | Когда начинается сбор всей справки |
| `onCommandItem` | Изменить summary и параметры одной команды |
| `postCommandItem` | После остальных вставок этой команды |
| `postDocument` | Закрыть всю справку |

На `commandItem` у `onCommandItem` можно менять поля: `showInHelp`, `summary`, `description`, `parameters`. У элемента параметра частые поля: `name`, `alias`, `description`, `required`, `deprecated`, `type` (`'array' | 'count' | 'boolean' | 'number' | 'string'`), `defaultValue`.

Создайте `src/middleware/dry-run.md.ts`:

```typescript
// src/middleware/dry-run.md.ts
import { middleware } from '@aomex/common';

export const withDryRunFlag = middleware.console({
  fn: async (_ctx, next) => {
    return next();
  },
  help: { // [!code focus:14]
    onCommandItem(commandItem, opts) {
      if (opts.commandName !== 'migrate') {
        return;
      }
      commandItem.parameters ||= [];
      commandItem.parameters.push({
        name: 'dry-run',
        type: 'boolean',
        description: 'Только печатать шаги, которые выполнились бы, базу не менять',
      });
    },
  },
});
```

Повесьте `withDryRunFlag` на соответствующую команду или на `mount` у `ConsoleApp`. Вход — [точка входа Console-приложения](/ru/console/). Затем в корне проекта выполните:

```bash
pnpm aomex migrate -h
```

В справке должно появиться описание `dry-run`. Распознаёт ли рантайм этот параметр, ещё нужно объявить в options команды; хук справки меняет только дерево документации. Если `help` не повесили или `commandName` не совпал с настоящим именем команды, в `-h` нового параметра не будет.

`onDocument` может менять весь объект справки (ключи — имена команд). `opts.children` / `opts.collectCommand` нужны, чтобы продолжить сбор дочернего middleware; вызывайте по подсказкам типов редактора.

## Одна логика на обе стороны

Если и Web, и Console должны генерировать `traceId`, не копируйте два раза. Вынесите функцию, затем оберните:

```typescript
import { middleware } from '@aomex/common';

const assignTraceId = (ctx: { traceId: string }) => { // [!code focus:3]
  ctx.traceId = crypto.randomUUID();
};

export const webTraceId = middleware.web<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
  openapi: {
    onMethod(methodItem) {
      methodItem.responses ||= {};
    },
  },
});

export const consoleTraceId = middleware.console<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
});
```

`onMethod` выше только показывает место; настоящий заголовок ответа дописывайте полной записью из предыдущего раздела. Порядок, `.skip()`, `dependsOn`, слияние ctx — [middleware](/ru/core/middleware). Готовые плагины — [журнал доступа](/ru/web/middleware/access-log), [единый вход Auth](/ru/web/auth/).
