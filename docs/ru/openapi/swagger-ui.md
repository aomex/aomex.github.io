---
outline: deep
---

# Swagger UI

Повесьте на локалку или внутреннюю сеть документацию, которую **можно сразу дернуть**. Нужен OpenAPI Document (файл `openapi.json` или `generateOpenapi` в рантайме). Для длинных текстов — [Redoc UI](/ru/openapi/redoc-ui); современный try-out — [Scalar UI](/ru/openapi/scalar-ui). Несколько UI рядом — **разные префиксы**.

Демо: [официальный Petstore](https://petstore.swagger.io/). Откуда контракт: [генерация OpenAPI](/ru/openapi/).

```bash
pnpm add @aomex/swagger-ui
```

В `WebApp.mount` добавьте `swaggerUI` — разработчики открывают `/swagger` (или ваш prefix) и жмут Try it out.

## Файл с диска или динамический `generateOpenapi`

**Уже на диске из CI** (частый случай):

```typescript
import { swaggerUI } from '@aomex/swagger-ui';

mount: [
  swaggerUI({ openapi: './openapi.json' }), // [!code highlight]
  routers('./src/routers'),
],
```

В браузере: `/swagger` (или `/swagger/index.html`), JSON спецификации обычно на том же префиксе — `openapi.json`.

**В ногу с прод-маршрутами** (без статического файла в репо):

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

mount: [ // [!code focus:12]
  swaggerUI({
    uriPrefix: '/docs',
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

`swaggerUI` в `mount` — обычный Web-middleware, вывод типов по бизнес-маршрутам не ломает. `openapi` — строка-путь или функция с `Promise<Document>`; в функции передавайте **тот же** `WebApp` (`app`), иначе security / envelope в документе разойдутся с продом.

`enable` как функция получает контекст запроса для внутреннего порога — boolean ловит проверка типов.

## `uriPrefix` и `enable` в проде

| Опция / запись | Когда |
| --- | --- |
| `openapi: './openapi.json'` | После `pnpm aomex openapi` в CI |
| `openapi: () => generateOpenapi(...)` | Не коммитить контракт; тот же `app` |
| `uriPrefix` | Вместо `/swagger`; лучше со **случайной строкой** |
| `enable` | Закрыть доку в публичной сети, token / IP |

`/swagger`, `/redoc`, `/scalar` слишком предсказуемы. В шаблоне часто `/swagger-7c3e9a1f02b48d6e` — сканеры типовых путей не найдут страницу. Случайный префикс **не заменяет auth** — в проде добавьте `enable`, внутреннюю сеть или шлюз.

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
});
```

Полностью выключить Swagger (тип требует функцию, не `enable: false`):

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => {
    return false;
  },
});
```

Порог в проде:

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

Место в `mount`: до или после `routers` — обычно без разницы, но **не пересекайте префикс с API**; с `redocUI` / `scalarUI` у каждого свой `uriPrefix` (желательно со случайной строкой).

::: warning
Открытый Swagger в интернете = карта API и Try it out даром; случайный префикс + `enable` / изоляция сети.
:::

Если в `openapi: () => generateOpenapi(...)` передан не тот `app`, на странице «без auth» и без envelope, а в бою 401. В статическом режиме правите код, но не файл — UI показывает старый контракт.

Сравнение с Redoc / Scalar: [как выбрать UI документации](/ru/openapi/choose-ui).

## См. также

- [Как выбрать UI документации](/ru/openapi/choose-ui)
- [Scalar UI](/ru/openapi/scalar-ui) · [Redoc UI](/ru/openapi/redoc-ui)
- [Генерация OpenAPI](/ru/openapi/)