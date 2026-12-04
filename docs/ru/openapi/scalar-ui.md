---
outline: deep
---

# Scalar UI

Страница документации на [Scalar](https://github.com/scalar/scalar): современная вёрстка и try-out в браузере. Контракт — из `openapi.json` / yaml на диске или `generateOpenapi` в рантайме. Рядом с [Swagger UI](/ru/openapi/swagger-ui) / [Redoc UI](/ru/openapi/redoc-ui) — **разные `uriPrefix`** (по умолчанию `/scalar`).

Демо: [galaxy.scalar.com](https://galaxy.scalar.com/). Источник контракта: [генерация OpenAPI](/ru/openapi/).

```bash
pnpm add @aomex/scalar-ui
```

В `WebApp.mount` — `scalarUI`, открываете `/scalar` (или свой prefix).

## Файл или динамический `generateOpenapi`

**CI уже пишет файл** (часто):

```typescript
import { scalarUI } from '@aomex/scalar-ui';

mount: [
  scalarUI({ openapi: './openapi.json' }), // [!code highlight]
  routers('./src/routers'),
],
```

Поддерживаются yaml / yml. В браузере: `/scalar`; на том же префиксе обычно лежит `openapi.json` для загрузки.

**Синхронно с прод-маршрутами**:

```typescript
import { scalarUI } from '@aomex/scalar-ui';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

mount: [ // [!code focus:12]
  scalarUI({
    uriPrefix: '/api-docs',
    openapi: () => { // [!code highlight]
      return generateOpenapi({
        routers: './src/routers',
        app,
        docs: { openapi: '3.2.1' },
      });
    },
  }),
  routers('./src/routers'),
],
```

`scalarUI` — обычный Web-middleware. `openapi` — путь или функция (sync/async) с Document; в функции передавайте **тот же** `app`, иначе security / envelope разъедутся. При глобальном [envelope](/ru/web/envelope) страница документации получает `skipEnvelope` и не оборачивается.

## `uriPrefix`, `enable`, `headTags`

| Опция / запись | Когда |
| --- | --- |
| `openapi: './openapi.json'` / `.yaml` | После `pnpm aomex openapi` |
| `openapi: () => generateOpenapi(...)` | Без файла в git; тот же `app` |
| `uriPrefix` | По умолчанию `/scalar`; лучше **со случайной строкой** |
| `enable` | Закрыть в публичной сети, token / IP |
| `headTags` | Favicon, meta / link в `<head>` |

`/scalar`, `/swagger` легко сканируют. Суффикс вроде `/scalar-7c3e9a1f02b48d6e` лишь усложняет перебор — **не заменяет** `enable` / внутреннюю сеть; та же логика, что в [Swagger UI](/ru/openapi/swagger-ui).

Только в dev:

```typescript
scalarUI({
  openapi: './openapi.json',
  enable: () => {
    return process.env.ENABLE_API_DOCS === '1';
  },
});
```

Порог на запрос:

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e', // [!code highlight]
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

Иконка сайта:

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

Не пересекайте prefix с API; при трёх UI разведите все `uriPrefix` (желательно со случайными строками).

::: warning
Публичный docs UI = карта API и try-out; случайный prefix + `enable` / изоляция.
:::

Без верного `app` в динамическом `openapi` auth и envelope на странице не совпадут с интеграцией. В статическом режиме после правок маршрутов снова [генерируйте OpenAPI](/ru/openapi/).

Сравнение и выбор: [как выбрать UI документации](/ru/openapi/choose-ui).

## См. также

- [Как выбрать UI документации](/ru/openapi/choose-ui)
- [Swagger UI](/ru/openapi/swagger-ui) · [Redoc UI](/ru/openapi/redoc-ui)
- [Генерация OpenAPI](/ru/openapi/)