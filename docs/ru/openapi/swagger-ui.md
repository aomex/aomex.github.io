---
outline: deep
---

# Swagger UI

[Swagger UI](https://swagger.io/tools/swagger-ui/) — страница документации API, которую можно открыть в браузере. Она читает контракт OpenAPI: список API, параметры, ответы, и можно нажать **Try it out**, чтобы отправить настоящий запрос прямо со страницы. Удобно для отладки на localhost или в интранете.

Сначала посмотреть, как выглядит интерфейс: [официальное демо](https://petstore.swagger.io/). Откуда контракт: [генерация OpenAPI](/ru/openapi/). Длинное чтение: [Redoc UI](/ru/openapi/redoc-ui); другой UI с пробными вызовами: [Scalar UI](/ru/openapi/scalar-ui). Несколько UI можно повесить сразу; префиксы путей не должны повторяться.

После монтирования открой в браузере `/swagger` (или свой префикс): увидишь список API и убедишься, что страница подтянула контракт. Если ещё нет запускаемого Web-проекта aomex, сначала пройди [быструю установку](/ru/starting/installation). Если контракт ещё не генерировал, сначала сделай [генерацию OpenAPI](/ru/openapi/): либо на диске есть `openapi.json`, либо в рантайме можно вызвать `generateOpenapi`. Для динамической генерации Web-вход должен `export` `app` и обернуть `app.listen()` в `import.meta.main`, чтобы другой скрипт при import не поднял сервер побочным эффектом.

## Установи Swagger UI

Выполни из **корня проекта**:

```bash
pnpm add @aomex/swagger-ui
```

Для динамической генерации ещё нужно:

```bash
pnpm add @aomex/openapi-generator
```

## Используй уже записанный openapi.json

Обычный путь: CI сначала запускает `pnpm aomex openapi`, затем страница документации читает файл. Проверь, что в корне проекта уже есть `openapi.json`. Если нет — запиши файл по [генерации OpenAPI](/ru/openapi/).

Открой `src/web.ts` и повесь `swaggerUI` в `mount` до или после `routers(...)`. Префикс не должен пересекаться с бизнес-API.

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code highlight]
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

Открой [http://localhost:3000/swagger](http://localhost:3000/swagger). Должна появиться страница Swagger UI; заголовок берётся из `info.title` в контракте, ниже — список API. [http://localhost:3000/swagger/openapi.json](http://localhost:3000/swagger/openapi.json) под тем же префиксом — спецификация, которую страница сама подтягивает.

Неверный путь или ещё не сгенерированный файл — страница документации не откроется. Если сменил только маршруты и не записал файл снова, страница покажет старый контракт.

`openapi` может указывать и на `.yaml` / `.yml`.

## Без файла: generateOpenapi в рантайме

Если не хочешь поддерживать статический файл, сделай `openapi` функцией, которая вызывает `generateOpenapi`. Обязательно передай **тот же** `app`, что и в проде, чтобы аутентификация и обёртка совпали с живым приложением.

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code --]
    swaggerUI({ // [!code ++]
      uriPrefix: '/docs', // [!code ++]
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

После `pnpm start` открой [http://localhost:3000/docs](http://localhost:3000/docs). Смени `summary` у маршрута и обнови страницу — заголовок должен поменяться. Если забыл передать `app` или сделал `new` урезанный `WebApp`, страница может написать «аутентификация не нужна», а настоящий вызов вернёт 401.

Если на сайте включена [обёртка ответа](/ru/web/envelope), страница документации её пропускает и не пакуется в бизнес-JSON.

`swaggerUI` — обычный Web middleware; типы `ctx` на бизнес-маршрутах он не меняет.

## Смени адрес документации

Префикс по умолчанию — `/swagger`. Этот адрес легко угадать. Скаффолд пишет префикс вроде `/swagger-7c3e9a1f02b48d6e`, чтобы сканирование привычных путей реже попадало на страницу. Случайная строка — **не аутентификация**; она лишь поднимает цену обнаружения. В публичном интернете всё равно нужны `enable` ниже, интранет или шлюз.

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
});
```

После смены открывай новый адрес, например [http://localhost:3000/swagger-7c3e9a1f02b48d6e](http://localhost:3000/swagger-7c3e9a1f02b48d6e). Заход на `/swagger` даст 404 или попадёт на другой маршрут.

Если одновременно включены Redoc / Scalar, все три префикса должны отличаться.

## Открывать ли страницу документации

`enable` — функция; на каждый GET страницы документации её спрашивают один раз. `true` — страница рисуется; `false` — запрос идёт дальше, обычно как бизнес-404. По типам нужна функция; `enable: false` писать нельзя.

Выключить на всём сайте:

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return false;
  },
});
```

Открывать только вне продакшена:

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

В проде добавь порог по localhost или заголовку запроса:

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

Когда `enable` возвращает false, браузер не откроет страницу документации. Это ожидаемо. Голый Swagger в публичном интернете отдаёт и карту API, и Try it out.

## Добавь иконку на страницу документации

Вставь теги в `<head>` HTML документации, например favicon. `selfClosing` по умолчанию `true`.

```typescript
swaggerUI({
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

Обнови страницу документации: иконка вкладки должна смениться на твой `/favicon.ico`. Неверный `href` ломает иконку; сама документация всё равно открывается.

## Вместе с двумя другими UI

Как выбрать и как держать несколько сразу: [как выбрать UI документации](/ru/openapi/choose-ui).

::: warning
В публичном интернете используй и трудноугадываемый `uriPrefix`, и `enable` (или сетевую изоляцию). Одна смена префикса не остановит того, кто сканирует специально.
:::
