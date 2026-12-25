---
outline: deep
---

# Scalar UI

[Scalar](https://github.com/scalar/scalar) — страница документации API: интерфейс чтения новее, и на странице можно пробовать вызовы. Она читает контракт OpenAPI: с диска `openapi.json` / YAML или из `generateOpenapi` в рантайме.

Сначала посмотреть интерфейс: [официальное демо](https://galaxy.scalar.com/); описание продукта: [документация Scalar](https://docs.scalar.com/). Откуда контракт: [генерация OpenAPI](/ru/openapi/). Можно жить на одном сайте с [Swagger UI](/ru/openapi/swagger-ui) / [Redoc UI](/ru/openapi/redoc-ui); `uriPrefix` не должен пересекаться (по умолчанию `/scalar`).

После монтирования открой локально `/scalar` (или свой префикс): увидишь документацию API и убедишься, что страница может подтянуть контракт. Если ещё нет запускаемого проекта, сначала пройди [быструю установку](/ru/starting/installation). Если OpenAPI ещё не генерировал, сначала сделай [генерацию OpenAPI](/ru/openapi/). Для динамической генерации Web-вход должен `export` `app` и обернуть `app.listen()` в `import.meta.main`. Скаффолд по умолчанию вешает именно Scalar; путь часто содержит случайную строку.

## Установи Scalar

Выполни из **корня проекта**:

```bash
pnpm add @aomex/scalar-ui
```

Для динамической генерации ещё нужно:

```bash
pnpm add @aomex/openapi-generator
```

## Используй уже записанный контракт

Открой `src/web.ts` и повесь `scalarUI` в `mount`:

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

Пути `.yaml` / `.yml` тоже работают.

Запуск:

```bash
pnpm start
```

Открой [http://localhost:3000/scalar](http://localhost:3000/scalar). Должна появиться страница Scalar, и по подсказкам страницы можно пробовать вызовы. [http://localhost:3000/scalar/openapi.json](http://localhost:3000/scalar/openapi.json) под тем же префиксом — спецификация, которую страница подтягивает.

Если файла нет или путь неверный, страница документации не откроется. Если сменил только код и не записал файл снова, страница покажет старый контракт.

## generateOpenapi в рантайме

Скаффолд чаще обходится без файла и генерирует внутри функции `openapi`. Обязательно передай тот же `app`, что и в проде:

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code --]
    scalarUI({ // [!code ++]
      uriPrefix: '/api-docs', // [!code ++]
      openapi: () => { // [!code ++]
        return generateOpenapi({ // [!code ++]
          routers: './src/routers', // [!code ++]
          app, // [!code ++]
          docs: { // [!code ++]
            openapi: '3.2.1', // [!code ++]
            info: { title: 'My API', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

После `pnpm start` открой [http://localhost:3000/api-docs](http://localhost:3000/api-docs). `generateOpenapi` должен получить тот же `app`, что и в проде, иначе аутентификация и обёртка на странице не совпадут с живым приложением.

`scalarUI` — обычный Web middleware. Если на сайте включена [обёртка ответа](/ru/web/envelope), страница документации её пропускает.

## Смени адрес документации

Префикс по умолчанию `/scalar` легко угадать. Лучше путь со случайной строкой. Случайная строка — не аутентификация.

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
});
```

После смены открывай новый адрес. Если одновременно включены Swagger / Redoc, все три префикса должны отличаться.

## Открывать ли страницу документации

`enable` должен быть функцией; `enable: false` писать нельзя. `false` — страница документации не рисуется.

Открывать только когда выставлен флаг разработки:

```typescript
scalarUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.ENABLE_API_DOCS === '1';
  },
});
```

Порог на каждый запрос:

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

## Добавь иконку на страницу документации

```typescript
scalarUI({
  openapi: './openapi.json',
  headTags: [
    {
      tag: 'link',
      props: {
        rel: 'shortcut icon',
        type: 'image/x-icon',
        href: '/favicon.ico',
      },
    },
  ],
});
```

`selfClosing` по умолчанию `true`.

::: warning
Голый UI документации в публичном интернете отдаёт и карту API, и вход для проб. Используй трудноугадываемый префикс плюс `enable` или сетевую изоляцию.
:::

Как выбрать и сверка трёх UI: [как выбрать UI документации](/ru/openapi/choose-ui).
