---
outline: deep
---

# Генерация OpenAPI

[OpenAPI](https://spec.openapis.org/oas/latest.html) — JSON- (или YAML-) контракт, который описывает HTTP API: какие есть пути, какие параметры они принимают, как выглядят успех и ошибка. Фронтенд, тесты, SDK и сайты документации читают этот файл. aomex не просит писать всю спецификацию руками — на маршрутах объявляешь `query` / `body` / `params` / `response` / `docs`, затем `@aomex/openapi-generator` сканирует их в OpenAPI.

Результат может остаться в памяти для скрипта или UI документации; либо Console `openapi()` может **записать на диск** как `openapi.json` для CI и SDK. UI документации только читает этот контракт. Как выбрать и как повесить: [как выбрать UI документации](/ru/openapi/choose-ui).

Сначала допиши контракты на маршрутах, затем экспортируй тот же `app`, что и в проде, и сгенерируй `openapi.json`. Открой этот файл: должны быть видны пути, которые ты только что объявил. Маршруты без повешенных `query` / `body` / `response` оставят соответствующие куски в документе пустыми — рантайм всё равно работает, просто контракт неполный. Сужение типов для `send` / `throw`: [ограничение ответа](/ru/web/response).

Если ещё нет запускаемого Web-проекта, сначала пройди [быструю установку](/ru/starting/installation). Нужен хотя бы один маршрут; как его писать: [маршруты API](/ru/web/router). В проекте должен быть `src/web.ts` (или свой Web-вход), и позже этот файл сделает `export` экземпляра `WebApp`. Запись Console ещё требует [вход Console-приложения](/ru/console/). В `package.json` обычно уже есть `"aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"`.

## Установи генератор

Выполни из **корня проекта**:

```bash
pnpm add @aomex/openapi-generator
```

Запись Console требует, чтобы в проекте уже был `@aomex/console`. Если `generateOpenapi` вызываешь только из скрипта, CLI пока можно не запускать.

## Сначала допиши контракт на маршрутах

Контракт берётся из объявлений на маршрутах; генератор не угадывает:

- `query` / `body` / `params`: вход
- `response()`: каждый выход по статус-коду
- `docs`: `summary`, `tags`, длинное описание

Как группировать: [теги](/ru/openapi/tags). Markdown в `info.description` и длинных описаниях маршрутов: [тексты Markdown](/ru/openapi/markdown).

Открой или создай `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, query, response, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: 'Список пользователей' },
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({
      statusCode: 200,
      content: rule.array(rule.object({ id: rule.int(), name: rule.string() })),
    }),
  ],
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', { // [!code focus:15]
  docs: { summary: 'Карточка пользователя' },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: 'Пользователь найден',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: 'Не найдено' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

Проверь, что в `mount` у `src/web.ts` есть `routers('./src/routers')`. После `pnpm start` открой [http://localhost:3000/users](http://localhost:3000/users) — увидишь `[]`. Рантайм уже работает; OpenAPI ещё нужно сгенерировать следующим шагом.

После того как на маршруте повешены `body` / `query` / `params`, `ctx.body` и `ctx.query` в action уже суженные типы, из того же источника, что schema документации. После `response({ statusCode, content })` тело `ctx.send` должно совпасть с `content`. Объявил 200, а вызвал `send(201)` — обычно ошибка типов.

## Экспортируй WebApp и оберни listen в import.meta.main

`generateOpenapi` хочет **экземпляр `WebApp`** (имя параметра `app`). Генератор читает глобальный `mount` и [обёртку ответа](/ru/web/envelope) этого экземпляра. **Не** передавай генератору второй массив `mount` — две копии конфига легко разъезжаются: в документации нет логина, настоящий вызов возвращает 401.

CLI, тесты и скрипты будут делать `import { app }`. Оберни `app.listen()` в `if (import.meta.main) { … }`: сервер поднимается только при прямом запуске этого файла; запись Console при import порт не займёт.

Открой `src/web.ts`, экспортируй `app` и оберни старт:

```typescript
// src/web.ts
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({ // [!code --]
export const app = new WebApp({ // [!code ++]
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});

app.on('exit', (code) => { // [!code --]
  process.exit(code); // [!code --]
}); // [!code --]
app.listen(3000); // [!code --]
if (import.meta.main) { // [!code ++]
  app.on('exit', (code) => { // [!code ++]
    process.exit(code); // [!code ++]
  }); // [!code ++]
  app.listen(3000); // [!code ++]
} // [!code ++]
```

Если нет `export const app`, `import { app }` в скрипте генерации упадёт. Если нет `import.meta.main`, запуск `pnpm aomex openapi` может ещё и поднять HTTP и занять порт.

Если проект скаффолда делает `listen` прямо в `src/web.ts`, перед записью на диск всё равно экспортируй `app` и ограничь listen случаем «этот файл запущен напрямую».

## Сгенерируй в памяти через generateOpenapi

Создай скрипт, например `scripts/generate-openapi.ts` (нет каталога `scripts` — сначала создай):

```typescript
// scripts/generate-openapi.ts
import { writeFile } from 'node:fs/promises';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '../src/web';

const document = await generateOpenapi({
  routers: './src/routers',
  app, // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: 'Публичный HTTP API. Аутентификация и пагинация — в пояснениях каждого tag.',
      termsOfService: 'https://example.com/terms',
      contact: { name: 'Поддержка API', email: 'api@example.com' },
      license: { name: 'MIT', url: 'https://opensource.org/licenses/MIT' },
    },
  },
  fix: (doc) => {
    doc.servers = [{ url: 'https://api.example.com' }];
    return;
  },
});

await writeFile('openapi.json', JSON.stringify(document, null, 2));
```

Запусти из корня проекта (алиас `@/` требует своего способа старта; скаффолд может использовать существующую конфигурацию Node):

```bash
node --import tsx/esm --config-file=node.config.json scripts/generate-openapi.ts
```

Если в проекте нет `tsx`, сначала `pnpm add -D tsx`. При успехе в корне появится `openapi.json`. Открой редактором: должны быть `"openapi": "3.2.1"`, а также `/users` и `/users/{id}`.

`generateOpenapi` **не поднимает HTTP** и не валидирует маршруты за тебя. Он только читает контракты, которые ты объявил.

### Опции generateOpenapi

Пользуйся так: сначала минимально работающее, потом частые дополнения:

**`routers`**: обязателен. Тот же путь, которым Web сканирует маршруты, обычно `'./src/routers'`. Неверный каталог оставляет `paths` пустым.

**`app`**: обязателен. Передай тот же экземпляр `WebApp`, что и в проде. Типы не пропустят отсутствие. Если передать другой mount / envelope, аутентификация, тела ошибок и обёртка в документации не совпадут с живым приложением.

**`docs`**: обязателен. **`docs.openapi` обязателен** и выбирает версию вывода. Предпочти `'3.2.1'`; если целевой инструмент несовместим, возьми `'3.2.0'`, `'3.1.2'`, `'3.1.1'`, `'3.1.0'`. Пропуск `docs.openapi` не пройдёт проверку типов. `docs.info` можно опустить; тогда заголовок и версия возьмутся из `name` / `version` в `package.json`.

**`fix`**: в конце переписать весь документ, например добавить `servers`, контакт, vendor extensions. Ответы отдельных API пиши на `response()` маршрута; в `fix` по одному их руками не правь.

В `docs` можно ещё писать `tags`, `servers` и другие верхнеуровневые поля OpenAPI. Как работают `tags`: [теги](/ru/openapi/tags).

::: warning
`app` у `generateOpenapi` должен быть **той же конфигурацией**, что и прод (проще всего тот же экземпляр). Не делай `new WebApp({ mount: [...] })` урезанного приложения только ради генерации документации.
:::

## Поля на response(), которые влияют на документацию

На каждый выход повесь `response()` один раз. Частые поля:

**`statusCode`**: статус этого выхода, например 200 / 201 / 204 / 404.

```typescript
response({ statusCode: 404, description: 'Не найдено' });
```

**`content`**: JSON успешного тела. Сужает `ctx.send` и попадает в OpenAPI.

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
});
```

**`contentType`**: CSV, HTML, binary и другой не-умолчальный JSON.

```typescript
response({
  statusCode: 200,
  contentType: 'text/csv', // [!code highlight]
  content: rule.string(),
  description: 'Экспорт CSV',
});
```

**`headers` / `example`**: только документация; на рантайм не влияют. Когда интеграторам нужен фиксированный пример или хочешь отметить `X-Request-Id`, пиши в том же `response()`:

```typescript
import { rule } from '@aomex/common';
import { response } from '@aomex/web';

response({
  statusCode: 200,
  description: 'Создано; Location указывает на карточку',
  content: { id: rule.int(), name: rule.string() },
  headers: { // [!code highlight]
    Location: rule.string(),
    'X-Request-Id': rule.string(),
  },
  example: { id: 42, name: 'Ada' }, // [!code highlight]
});
```

Статусы ошибок должны быть объявлены через `response({ statusCode: 4xx/5xx })`, чтобы попасть в документацию. Повесить только глобальный [формат ошибок](/ru/web/errors), не объявив 404 на маршруте, не заставит этот пункт появиться при генерации.

## Ответы, которые валидатор не выражает

Для бинарного потока и похожих ответов можно повесить на этот маршрут middleware с `openapi.onMethod`, **меняя только результат генерации**. Он обычно не сужает `ctx.send`; типы рантайма следи сам.

```typescript
import { middleware } from '@aomex/common';

export const openapiBinaryFile = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:13]
    onMethod(methodItem) {
      methodItem.responses ||= {};
      methodItem.responses['200'] = {
        description: 'Файловый поток',
        content: {
          'application/octet-stream': {
            schema: { type: 'string', format: 'binary' },
          },
        },
      };
    },
  },
});
```

Когда выход может повесить `response()`, предпочитай `response()`; не гоняй каждый случай через этот хук.

## Отдай спецификацию динамически в рантайме

Некоторые среды хотят `GET /openapi.json`. Можно вызвать тот же `generateOpenapi` из маршрута. Маршрут, который отдаёт JSON, обычно ставит `docs.showInOpenapi: false`, чтобы документация не описывала саму себя.

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { showInOpenapi: false },
  action: async (ctx) => {
    const document = await generateOpenapi({ // [!code focus:8]
      routers: './src/routers',
      app,
      docs: {
        openapi: '3.2.1',
        info: { title: 'My API', version: '1.0.0' },
      },
    });
    ctx.send(document);
  },
});
```

После `pnpm start` открой [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json) — должен быть JSON. Каждый запрос сканирует маршруты; при частом доступе добавь кэш или перейди на запись Console + статический файл ниже. Прод-сайты документации обычно пишут на диск.

## Запись Console в файл

Если не хочешь менять HTTP-процесс и нужно только записать контракт в файл, повесь `openapi({ routers, app, … })` на `mount` у `ConsoleApp`, затем выполни `pnpm aomex openapi`. Результат — тот же контракт, что генерация на HTTP; этот путь — пакетная запись на диск. Вход CLI: [вход Console-приложения](/ru/console/).

Открой `src/cli.ts` и добавь `openapi(...)` в `mount`. Импортируй `{ app }` из Web-входа и убедись, что Web-вход уже обернул `listen` в `import.meta.main`.

```typescript
// src/cli.ts
import { openapi } from '@aomex/openapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { app } from '@/web';
import { logger } from '@/services/logger.service';

const cli = new ConsoleApp({
  logger,
  language: 'ru-RU',
  mount: [
    openapi({ // [!code focus:16]
      routers: './src/routers',
      app,
      saveToFile: 'openapi.json',
      docs: {
        openapi: '3.2.1',
        info: {
          title: 'My API',
          version: '1.0.0',
        },
      },
      fix: (doc) => {
        doc.servers = [{ url: 'https://api.example.com' }];
        return;
      },
    }),
    commanders('./src/commanders'),
  ],
});

const code = await cli.run();
await cli.exit(code);
```

Из корня проекта:

```bash
pnpm aomex openapi
```

Или:

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs openapi
```

При успехе файл контракта появится в текущем рабочем каталоге (или по настроенному пути). Терминал напечатает ход генерации и проверки. Открой `openapi.json` и убедись, что твои пути на месте.

`routers` / `app` / `docs` / `fix` те же, что у `generateOpenapi`. Дополнительные опции:

**`saveToFile`**: в какой файл писать. По умолчанию `openapi.json`. Путь, заканчивающийся на `.yaml` / `.yml`, сохраняется как YAML. Каталог артефактов CI должен совпасть, иначе пайплайн файл не найдёт, и нижестоящие SDK останутся на старом контракте.

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'artifacts/openapi.json', // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
  },
});
```

**`commandName`**: имя команды, по умолчанию `openapi`. Меняй, когда оно сталкивается с существующей командой.

```typescript
openapi({
  commandName: 'docs:openapi', // [!code highlight]
  routers: './src/routers',
  app,
  docs: { openapi: '3.2.1' },
});
```

После смены выполни `pnpm aomex docs:openapi`.

**`fileMode`**: права файловой системы у записанного файла. Обычно не трогают; задавай, когда среда деплоя требует конкретные права.

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'openapi.json',
  fileMode: 0o644, // [!code highlight]
  docs: { openapi: '3.2.1' },
});
```

Запись Console и генерация из скрипта оба `import`ят твой Web-модуль. Оберни `app.listen()` в `import.meta.main`, чтобы CLI не поднимал HTTP. После смены маршрутов или mount / envelope у `app` снова запусти `pnpm aomex openapi`. Файл контракта в репозитории сам не обновится.

## После генерации как смотреть

| Что нужно сейчас | Как |
| --- | --- |
| CI архивирует контракт на каждой сборке | `openapi()` + `pnpm aomex openapi` |
| обновить файл локально после смены маршрутов | то же, запусти руками |
| отдавать свежий JSON на каждый запрос в рантайме | в Web-маршруте вызови `generateOpenapi({ routers, app, docs })` |
| покликать в разработке | сначала [как выбрать UI документации](/ru/openapi/choose-ui), затем повесь [Swagger](/ru/openapi/swagger-ui) / [Redoc](/ru/openapi/redoc-ui) / [Scalar](/ru/openapi/scalar-ui) |

Запись на диск и динамическая отдача `/openapi.json` — разные задачи. Сканировать весь сайт на каждый запрос стоит CPU.

Где можно, поддерживай `response()` на маршруте. Без `docs.summary` / tags генерация всё равно работает, но интеграторам сложнее читать документацию.

Если на сайте включена [обёртка ответа](/ru/web/envelope), передай тот же `app`; генерация включит обёрнутую форму; статус-коды с `skipEnvelope` остаются как есть.

Группировка и длинные тексты: [теги](/ru/openapi/tags) · [тексты Markdown](/ru/openapi/markdown).
