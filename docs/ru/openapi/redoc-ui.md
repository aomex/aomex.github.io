---
outline: deep
---

# Redoc UI

Дайте продукту и интеграторам API-описание **для длинного чтения**: навигация слева, сворачиваемые schema, спокойнее, чем Swagger. Redoc **не умеет пробовать запросы внутри страницы** — для отладки берите [Swagger UI](/ru/openapi/swagger-ui), [Scalar UI](/ru/openapi/scalar-ui) или свой клиент. Несколько UI могут жить на одном сайте — **не дублируйте префиксы маршрутов**.

Посмотреть интерфейс заранее: [официальная демо](https://redocly.github.io/redoc/). Откуда взять контракт: [генерация OpenAPI](/ru/openapi/).

```bash
pnpm add @aomex/redoc-ui
```

Повесьте `redocUI` в `mount` — команда открывает `/redoc` (по умолчанию) и читает тот же OpenAPI (путь к JSON или YAML).

## Рядом со Swagger — разные префиксы

```typescript
import { redocUI } from '@aomex/redoc-ui';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

mount: [ // [!code focus:13]
  redocUI({
    openapi: './openapi.yaml', // [!code highlight]
    // Как у Swagger — функция:
    // openapi: () => {
    //   return generateOpenapi({
    //     routers: './src/routers',
    //     app,
    //     docs: { openapi: '3.2.1' },
    //   });
    // },
  }),
  routers('./src/routers'),
],
```

Если нужен и Swagger:

```typescript
mount: [
  swaggerUI({ openapi: './openapi.json', uriPrefix: '/swagger' }),
  redocUI({ openapi: './openapi.json', uriPrefix: '/redoc' }), // [!code highlight]
  routers('./src/routers'),
],
```

::: warning
Redoc **не пробует запросы на странице** — не подменяйте им Swagger в QA. При нескольких UI разделите `uriPrefix` и лучше добавьте **случайный суффикс** (например `/redoc-7c3e9a1f02b48d6e`), чтобы снизить риск массового сканирования — подробнее в [Swagger UI](/ru/openapi/swagger-ui).
:::

Как у Swagger UI: `redocUI` — middleware Web, типы `ctx` на бизнес-маршрутах не меняет. `openapi` — строка-путь или функция, асинхронно возвращающая Document; для функции опции `generateOpenapi` те же, что на странице [генерация OpenAPI](/ru/openapi/).

Контроль доступа, `uriPrefix` (включая случайную строку), `enable` и т.д. — **та же идея**, что у Swagger / Scalar; точные поля смотрите в подсказках типов пакета.

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
});
```

Если в продакшене нельзя светить документацию: `enable` — **функция** (вызывается на каждый GET), `false` отдаёт управление бизнес-маршрутам без Redoc (нельзя писать `enable: false`):

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: () => {
    return process.env.NODE_ENV !== 'production';
  },
});
```

Favicon и дополнительные теги в `<head>` — через `headTags` (та же структура, что у [Scalar UI](/ru/openapi/scalar-ui)):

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

Сравнение Swagger / Scalar, совместная установка и выбор сценария — [как выбрать UI документации](/ru/openapi/choose-ui). Неверный путь к статическому `openapi.yaml` или файл не скопирован при сборке дадут 404; после записи контракта на диск после правок маршрутов снова запустите [генерацию OpenAPI](/ru/openapi/).

## См. также

- [Как выбрать UI документации](/ru/openapi/choose-ui)
- [Swagger UI](/ru/openapi/swagger-ui) · [Scalar UI](/ru/openapi/scalar-ui)
- [Генерация OpenAPI](/ru/openapi/)