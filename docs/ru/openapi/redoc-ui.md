---
outline: deep
---

# Redoc UI

[Redoc](https://redocly.com/docs/redoc) рендерит контракт OpenAPI как страницу длинной справки: левая навигация, сворачиваемые описания полей, похоже на справочник API. **Пробовать вызовы на странице нельзя**. Чтобы слать запросы из браузера, используй [Swagger UI](/ru/openapi/swagger-ui), [Scalar UI](/ru/openapi/scalar-ui) или свой клиент.

Сначала посмотреть интерфейс: [официальное демо](https://redocly.github.io/redoc/). Откуда контракт: [генерация OpenAPI](/ru/openapi/). Несколько UI могут жить на одном сайте; префиксы путей не должны повторяться.

После того как повесил `redocUI` в `src/web.ts`, открой `/redoc` (или свой префикс): слева должны быть API, сгруппированные. Если ещё нет запускаемого проекта, сначала пройди [быструю установку](/ru/starting/installation). Если OpenAPI ещё не генерировал, сначала сделай [генерацию OpenAPI](/ru/openapi/). Для динамической генерации Web-вход должен `export` `app` и обернуть `app.listen()` в `import.meta.main`.

## Установи Redoc

Выполни из **корня проекта**:

```bash
pnpm add @aomex/redoc-ui
```

Для динамической генерации ещё нужно:

```bash
pnpm add @aomex/openapi-generator
```

## Повесь Redoc и читай файл с диска

Открой `src/web.ts` и повесь `redocUI` в `mount`. `openapi` может быть путём к JSON или YAML. Сначала проверь, что этот файл уже лежит в корне проекта.

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

Запуск:

```bash
pnpm start
```

Открой [http://localhost:3000/redoc](http://localhost:3000/redoc). Должна появиться страница Redoc: слева группы API, справа пояснения. **Try it out на странице нет**. Под тем же префиксом можно открыть [http://localhost:3000/redoc/openapi.json](http://localhost:3000/redoc/openapi.json) и сверить спецификацию.

Неверный путь `openapi.yaml` или сборка, которая не скопировала файл в каталог запуска, — на проде страница не откроется. Если контракт пишется на диск, после смены маршрутов снова запусти [генерацию OpenAPI](/ru/openapi/).

## Сгенерируй контракт в рантайме

Если не хочешь поддерживать статический файл, сделай `openapi` функцией. `generateOpenapi` должен получить тот же `app`, что и в проде.

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code --]
    redocUI({ // [!code ++]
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

После `pnpm start` открой [http://localhost:3000/redoc](http://localhost:3000/redoc). Если забыл передать `app`, аутентификация и обёртка в документации не совпадут с живым приложением.

`redocUI` — обычный Web middleware; типы `ctx` на бизнес-маршрутах он не меняет. Если на сайте включена [обёртка ответа](/ru/web/envelope), страница документации её пропускает.

## Вместе со Swagger, префиксы разные

Когда продукт читает Redoc, а инженеры пробуют вызовы в Swagger, оба можно повесить на одно приложение и читать один файл:

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { redocUI } from '@aomex/redoc-ui';

mount: [
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718', // [!code highlight]
  }),
  routers('./src/routers'),
],
```

Если два префикса одинаковые, позже повешенный плагин перехватит маршрут: первая страница не откроется или покажет не то содержимое.

::: warning
Redoc не умеет пробовать вызовы на странице. Если отправишь ссылку на Redoc коллеге, которому нужно отлаживать, он сможет только читать, а не кликать и слать запрос, и может решить, что API сломан. Для проб дай адрес Swagger / Scalar.
:::

## Смени адрес документации

Префикс по умолчанию — `/redoc`. Лучше путь со случайной строкой, чтобы снизить шанс сканирования. Случайная строка — не аутентификация.

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
});
```

После смены открывай новый адрес. Заход на `/redoc` эту документацию не откроет.

## Открывать ли страницу документации

`enable` — функция; каждый GET её спрашивает. `false` — Redoc не рисуется. `enable: false` писать нельзя.

Выключить страницу документации в проде:

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

Порог на каждый запрос:

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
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
redocUI({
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

`selfClosing` по умолчанию `true`. Форма та же, что у [Scalar UI](/ru/openapi/scalar-ui).

Как выбрать и сверка трёх UI: [как выбрать UI документации](/ru/openapi/choose-ui).
