---
outline: deep
---

# AsyncAPI UI

После генерации контракта [AsyncAPI](https://www.asyncapi.com/docs) нужна ещё страница для людей: список событий, входящая полезная нагрузка, какие сообщения сервер будет отправлять. `@aomex/asyncapi-ui` опирается на официальный [`@asyncapi/react-component`](https://github.com/asyncapi/asyncapi-react) и рисует этот контракт как страницу документации в браузере.

Если хотите сначала увидеть, как выглядит интерфейс, откройте [официальное демо](https://asyncapi.github.io/asyncapi-react/). Откуда берётся контракт — на странице [генерация AsyncAPI](/ru/asyncapi/). Как выбрать UI для HTTP-документации — на странице [какой docs UI выбрать](/ru/openapi/choose-ui).

Страница документации идёт по обычному HTTP. Middleware вешается на **WebApp**, не на `WebsocketApp`. Realtime-соединение по-прежнему экспортируется из `src/ws.ts`, HTTP-вход делает `attach`. Console только импортирует `ws`, чтобы слать сообщения, и не делает attach.

В проекте уже должно быть Web-приложение, которое запускается, и в `src/web.ts` есть `new WebApp`. Если нет — сначала пройдите [вход Web-приложения](/ru/web/). Ещё нужна копия AsyncAPI: `asyncapi.json` / YAML на диске, либо возможность в runtime вызвать `generateAsyncapi`. Если ещё не генерировали, сначала закончите [генерацию AsyncAPI](/ru/asyncapi/).

## Установка

В корне проекта:

```bash
pnpm add @aomex/asyncapi-ui
```

Если при каждом открытии страницы контракт нужно генерировать заново, поставьте ещё генератор:

```bash
pnpm add @aomex/asyncapi-generator
```

## Читать уже записанный файл

Частая схема: CI сначала делает `pnpm aomex asyncapi`, затем страница документации читает файл. Сначала убедитесь, что в корне проекта уже есть `asyncapi.json`. Если нет, выполните запись по странице [генерация AsyncAPI](/ru/asyncapi/).

Откройте `src/web.ts` и в `mount` повесьте `asyncapiUI`. Префикс не должен пересекаться с бизнес-интерфейсами. Прежний `routers(...)` оставьте:

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

`asyncapi` может указывать и на `.yaml` / `.yml`. Путь относительно **рабочего каталога процесса**, обычно это корень проекта. Если файла нет, открытие страницы документации не удастся.

В корне проекта запустите:

```bash
node --import tsx/esm --watch src/web.ts
```

Если скаффолд уже настроил `pnpm start`, можно использовать свою команду запуска.

В браузере откройте [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi) или [http://localhost:3000/asyncapi/index.html](http://localhost:3000/asyncapi/index.html). Должна появиться страница документации AsyncAPI, заголовок берётся из `info.title` контракта. [http://localhost:3000/asyncapi/asyncapi.json](http://localhost:3000/asyncapi/asyncapi.json) с тем же префиксом — спецификация, которую страница тянет сама.

Если Channel изменили, а файл заново не записали, страница по-прежнему показывает старый контракт. При первом открытии страницы документации middleware читает контракт в память. Если потом поменять `asyncapi.json` на диске, нужно **перезапустить HTTP-процесс**: после обновления страницы появится новое содержимое.

`import.meta.main` не даёт другому скрипту при import `src/web.ts` поднять сервер побочным эффектом. WebSocket по-прежнему `attach` только один раз в этом HTTP-входе.

## Не коммитить файл контракта: генерировать на каждый запрос

Если не хотите коммитить `asyncapi.json` в репозиторий, запишите `asyncapi` как функцию и внутри вызовите `generateAsyncapi`. Генератору нужен каталог Channel, имя параметра — `channels`, как при записи на диск. Не передавайте `WebsocketApp`.

`uriPrefix` по умолчанию `/asyncapi`; пишите, только если путь нужно сменить.

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { generateAsyncapi } from '@aomex/asyncapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code --]
    asyncapiUI({ // [!code ++]
      uriPrefix: '/asyncapi', // [!code ++]
      asyncapi: async () => { // [!code ++]
        return generateAsyncapi({ // [!code ++]
          channels: './src/channels', // [!code ++]
          docs: { // [!code ++]
            asyncapi: '3.1.0', // [!code ++]
            info: { title: 'Realtime', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

После запуска откройте [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi). Страница должна перечислить события, объявленные на Channel. Если она почти пустая, проверьте, что Channel пишет `export const channel` и что на событиях повешены `payload()` / `emit()`.

Функция тоже выполняется только при первом открытии страницы документации. После правки Channel перезапустите HTTP и обновите страницу. Если путь `channels` неверный, получится документ почти без событий: страница откроется, список будет пустым.

Скаффолд выносит эту логику в `src/middleware/asyncapi.md.ts` и добавляет к пути случайную строку. Можно сначала целиком написать блок выше в `src/web.ts` и довести до запуска, затем разнести файлы по привычке проекта.

## Сменить адрес документации: uriPrefix

Префикс по умолчанию — `/asyncapi`. Этот адрес легко угадать. Скаффолд пишет префикс вроде `/asyncapi-7c3e9a1f02b48d6e`: постороннему сложнее наткнуться на страницу, перебирая частые пути. Случайная строка — не авторизация, она только повышает стоимость попадания. В публичной сети всё равно нужны `enable` ниже, интранет или шлюз.

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
});
```

После смены в браузере нужно открывать новый адрес, например [http://localhost:3000/asyncapi-7c3e9a1f02b48d6e](http://localhost:3000/asyncapi-7c3e9a1f02b48d6e). Если по-прежнему зайти на `/asyncapi`, запрос попадёт в другой маршрут, часто это 404.

Если одновременно повешены Swagger / Redoc / Scalar, префиксы у всех наборов должны быть разными.

## Открывать ли страницу документации: enable

`enable` — функция, её спрашивают при каждом GET страницы документации. Страница рисуется только если вернули `true`. Если вернули `false`, запрос идёт дальше и обычно становится бизнес-404. По типам это обязательно функция, нельзя писать `enable: false`.

Выключить на всём сайте:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return false;
  },
});
```

Открывать только вне продакшена:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return process.env.NODE_ENV !== 'production';
  },
});
```

В проде добавить порог по этой машине или заголовку запроса:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

Если `enable` вернул false, браузер не откроет страницу документации — это ожидаемо. Страница документации, открытая в интернет без порога, отдаёт вместе с ней карту событий realtime-канала.

Настоящий IP зависит от `proxyIP` на Web-приложении. Если за обратным прокси все адреса стали адресом шлюза, сначала настройте IP прокси во [входе Web-приложения](/ru/web/), иначе `enable` будет отсекать не тех.

## Добавить иконку на страницу документации: headTags

Вставить теги в `<head>` HTML документации, например иконку сайта. `selfClosing` по умолчанию `true`.

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  headTags: [ // [!code highlight]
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

Обновите страницу документации: иконка вкладки должна смениться на ваш `/favicon.ico`. Если `href` неверный, иконка сломается, сама документация всё равно откроется.

## Как вешать в продакшене

Путь по умолчанию `/asyncapi` слишком легко угадать. Частая схема — добавить случайную строку и в публичной сети через `enable` поставить порог по IP или логину:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => {
    return ctx?.request.ip === '127.0.0.1';
  },
});
```

Скаффолд в продакшене ещё пропускает middleware документации целиком через `.skip(...)`. Одна смена префикса не остановит того, кто специально сканирует.

Как генерировать контракт и как записывать его из Console — по-прежнему на странице [генерация AsyncAPI](/ru/asyncapi/). Как повесить realtime-канал на HTTP — на странице [вход WebSocket-приложения](/ru/websocket/).
