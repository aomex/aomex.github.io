---
outline: deep
---

# Генерация OpenAPI

На маршрутах **объявите контракт**, затем соберите OpenAPI 3.2: в памяти — для скриптов и Swagger, или через Console **запишите в файл** для CI и SDK. Генерация в `@aomex/openapi-generator`; Swagger / Redoc — только способ прочитать этот JSON.

Маршруты без `query` / `body` / `response` дадут пустые соответствующие разделы — рантайм работает, контракт неполный. Сужение типов для `send` / `throw` — [ограничение ответов](/ru/web/response).

```bash
pnpm add @aomex/openapi-generator
```

**Передайте тот же экземпляр `WebApp`, что и в проде** (`app`): генератор читает глобальный `mount` и `envelope`, тогда security, тела ошибок и обёртка с меньшей вероятностью разойдутся с боевой средой.

## response и docs на маршрутах

Контракт с маршрута: `query` / `body` / `params` задают входные схемы, `response()` — выходы по кодам состояния, `docs` — summary и tags. Валидация в рантайме и сужение типов из одного источника; пропущенные части в `openapi.json` останутся пустыми.

Группировка и переопределение tag по умолчанию из имени файла — [теги](/ru/openapi/tags); Markdown в `info.description` и длинных описаниях на маршрутах — [Markdown-тексты](/ru/openapi/markdown).

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: 'Список пользователей' },
  mount: [query({ page: rule.int().min(1).default(1) })],
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  // [!code focus:14]
  docs: { summary: 'Данные пользователя' },
  mount: [
    response({
      // [!code highlight]
      statusCode: 200,
      description: 'Пользователь найден',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: 'Не найден' }),
  ],
  action: async (ctx) => {
    // …
  },
});
```

## Передайте app и сгенерируйте Document

`generateOpenapi` ожидает **экземпляр `WebApp`**: из `app` берутся глобальные middleware и [обёртка ответа](/ru/web/envelope) — единый источник для инъекции в OpenAPI.

CLI, тесты и скрипты делают `import { app }`. Оберните `app.listen()` в `if (import.meta.main) { … }`: сервер поднимается только при прямом запуске файла; import из Console и т.п. не займёт порт побочным эффектом.

```typescript
// src/web.ts
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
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

if (import.meta.main) {
  // [!code focus:6]
  app.on('exit', (code) => {
    process.exit(code);
  });
  app.listen(3000);
}
```

```typescript
import { writeFile } from 'node:fs/promises';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

const document = await generateOpenapi({
  // [!code focus:11]
  routers: './src/routers',
  app, // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: 'Внешний HTTP API; auth и пагинация — в описаниях по тегам.',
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

- После `body` / `query` / `params` на маршруте `ctx.body`, `ctx.query` и т.д. в action уже сужены — как в схеме документа.
- С `response({ statusCode, content })` второй аргумент `ctx.send(200, …)` должен совпадать с `content`; объявили 200, а вызвали `send(201)` — обычно ошибка типов.
- Если вручную дополняете один ответ через `openapi.onMethod`, **чаще меняется только сгенерированный JSON**, `ctx.send` автоматически не сужается — типы контролируете сами.

Частые поля `response()`:

| Поле | Когда |
| --- | --- |
| `statusCode` | По одному mount на каждый код (200 / 201 / 204 / 404…) |
| `content` | Успешное JSON-тело; сужает `ctx.send` |
| `contentType` | Не JSON по умолчанию: CSV, HTML, бинарник |
| `headers` | Документировать `X-Request-Id` и т.п. |
| `example` | Примеры для док-сайта, на рантайм не влияет |

Пример не-JSON:

```typescript
response({
  statusCode: 200,
  contentType: 'text/csv', // [!code highlight]
  content: rule.string(),
  description: 'Экспорт CSV',
});
```

Фиксированные примеры для партнёров или заголовки ответа в том же `response()` — `example` / `headers` (только OpenAPI, рантайм не меняют):

```typescript
import { rule } from '@aomex/common';
import { response } from '@aomex/web';

response({
  statusCode: 200,
  description: 'Создано, Location указывает на детали',
  content: { id: rule.int(), name: rule.string() },
  headers: {
    Location: rule.string(),
    'X-Request-Id': rule.string(),
  },
  example: { id: 42, name: 'Ada' },
});
```

Когда валидатор не покрывает ответ (бинарный поток и т.д.), на маршрут повесьте middleware с `openapi.onMethod` — правится только результат генерации:

```typescript
import { middleware } from '@aomex/common';

export const openapiBinaryFile = middleware.web({
  // [!code focus:18]
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    onMethod(methodItem) {
      // [!code highlight]
      methodItem.responses ||= {};
      methodItem.responses['200'] = {
        description: 'Поток файла',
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

## Опции generateOpenapi и рантайм

`generateOpenapi` сканирует каталог маршрутов, из `app` подтягивает глобальный `mount` / `envelope` и собирает OpenAPI Document в памяти — файл, Swagger/ReDoc или diff в CI. **HTTP не поднимает** и рантайм `ctx` сам не сужает — сужение по-прежнему через `mount` на маршрутах.

| Опция `generateOpenapi` | Когда |
| --- | --- |
| `routers` | Обязательно; тот же glob, что у Web |
| `app` | Тот же `WebApp`, что в проде (несёт `mount`, `envelope`) |
| `docs` | Обязательно; `openapi` — версия экспорта, `info` — заголовок, версия, описание |
| `fix` | Дополнить `servers`, контакты, vendor extensions; один ответ лучше через `response()` на маршруте |

Версию экспорта задаёт `docs.openapi`. Рекомендуется `3.2.1` или по совместимости инструментов `3.2.0`, `3.1.2`, `3.1.1`, `3.1.0`; генератор сохраняет структуру и при необходимости понижает до целевой 3.1. Пропустить `docs.openapi` типы уже не позволят.

Динамическая отдача спеки (свой `/openapi.json`):

```typescript
import { app } from '@/web';

router.get('/openapi.json', {
  docs: { showInOpenapi: false },
  action: async (ctx) => {
    const document = await generateOpenapi({
      // [!code highlight]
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

Скан на каждый запрос дорог при частых обращениях — кэшируйте или переходите на запись из Console и статический файл ниже.

::: warning
`app` в `generateOpenapi` **обязателен** (и в типах), конфигурация должна совпадать с продом (**тот же экземпляр** проще всего). Без `app` не соберётся; другой `mount` / `envelope` — в доке разъедутся auth, `formatError` и обёртка с боевой средой.
:::

## Запись в файл из Console: `openapi()` + `pnpm aomex openapi`

Чтобы **записать контракт в файл**, не трогая HTTP-процесс, повесьте в `mount` у `ConsoleApp` `openapi({ routers, app, saveToFile, … })` и выполните `pnpm aomex openapi` (локальный скрипт на [`@aomex/console/bin`](/ru/console/), см. вход Console). Внутри та же генерация, только пакетная запись на диск.

```typescript
// src/cli.ts
import { openapi } from '@aomex/openapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { app } from '@/web';
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'ru-RU',
  mount: [
    openapi({
      // [!code focus:18]
      routers: './src/routers',
      app, // [!code highlight]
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
```

```bash
pnpm aomex openapi
# или: node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs openapi
```

После успеха в текущей рабочей директории (или по заданному пути) появится файл контракта. `routers` / `app` / `docs` / `fix` означают то же, что у `generateOpenapi`; дополнительно — `saveToFile` (по умолчанию `openapi.json`).

::: tip
Запись из Console и скрипты генерации импортируют Web-модуль: оберните `app.listen()` в `import.meta.main`, чтобы CLI при запуске не поднимал HTTP.
:::

::: warning
Путь `saveToFile` должен совпадать с каталогом артефактов CI, иначе пайплайн не найдёт файл и downstream SDK останется на старом контракте. После смены маршрутов или `mount` / `envelope` у `app` снова запустите `pnpm aomex openapi`, чтобы файл в репозитории не отставал.
:::

Пример архивации в CI:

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

| Сценарий | Подход |
| --- | --- |
| Архивировать контракт на каждой сборке CI | `openapi()` + `pnpm aomex openapi` |
| Обновить файл локально после правок маршрутов | то же, запустить вручную |
| Отдавать свежий JSON по запросу в рантайме | Web-маршрут с `generateOpenapi({ routers, app, docs: { openapi, info } })` (`docs.openapi` обязателен) |
| Пробовать вызовы в разработке | см. [Какой docs UI выбрать](/ru/openapi/choose-ui), затем [Swagger](/ru/openapi/swagger-ui) / [Redoc](/ru/openapi/redoc-ui) / [Scalar](/ru/openapi/scalar-ui) — читать файл с диска или динамический `generateOpenapi` |

Запись в файл и динамический `/openapi.json` в рантайме — разные вещи: частое онлайн-сканирование грузит CPU; на проде для док-сайта чаще берут запись на диск и статику или UI-плагин поверх файла.

Где можно — ведите ответы через `response()` на маршрутах, а не только правки в `fix` по одному. Без `docs.summary` и осмысленных tags JSON соберётся, но интеграторам будет тяжело читать документ — группировку и тексты см. [теги](/ru/openapi/tags) · [Markdown-тексты](/ru/openapi/markdown). Маршрут, который отдаёт JSON спеки, обычно помечают `docs.showInOpenapi: false`, чтобы не описывать себя рекурсивно.

## Связанное

- [Теги](/ru/openapi/tags)
- [Markdown-тексты](/ru/openapi/markdown)
- [Ограничение ответов](/ru/web/response)
- [Обёртка ответа](/ru/web/envelope) (с `app` успех и ошибка сводятся в 200; коды с `skipEnvelope` остаются как в рантайме)
- [Формат ошибок](/ru/web/errors)
- [Какой docs UI выбрать](/ru/openapi/choose-ui) · [Swagger UI](/ru/openapi/swagger-ui) · [Redoc UI](/ru/openapi/redoc-ui) · [Scalar UI](/ru/openapi/scalar-ui)