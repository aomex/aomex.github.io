---
outline: deep
---

# AsyncAPI UI

Страница «по-человечески» для realtime-каналов на `@asyncapi/react-component`. Нужен AsyncAPI: файл из CI (`asyncapi.json`) или генерация на лету.

Демо: [официальный react-component](https://asyncapi.github.io/asyncapi-react/). Как получить контракт: [генерация AsyncAPI](/ru/asyncapi/).

Это обычный middleware на **WebApp** (не на WebsocketApp) — сама документация идёт по HTTP.

```bash
pnpm add @aomex/asyncapi-ui
```

## Читать файл с диска (чаще всего)

После `pnpm aomex asyncapi` в CI достаточно повесить middleware. В браузере `/asyncapi` (или `/asyncapi/index.html`); на том же префиксе обычно доступен исходный `asyncapi.json`:

```typescript
import { asyncapiUI } from '@aomex/asyncapi-ui';

mount: [
  asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code highlight]
  routers('./src/routers'),
],
```

`asyncapi` может быть и `.yaml` / `.yml`.

## Генерация на каждый запрос

Если не хотите коммитить контракт — передайте функцию с `generateAsyncapi`. `uriPrefix` по умолчанию `/asyncapi`, меняйте при необходимости:

```typescript
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

mount: [ // [!code focus:14]
  asyncapiUI({
    uriPrefix: '/asyncapi',
    asyncapi: async () => { // [!code highlight]
      return generateAsyncapi({
        channels: './src/channels',
        docs: {
          asyncapi: '3.1.0',
          info: { title: 'Realtime', version: '1.0.0' },
        },
      });
    },
  }),
  routers('./src/routers'),
],
```

## Не открывайте в проде без защиты

Путь `/asyncapi` легко угадать. В шаблоне — случайный суффикс и `enable` по IP / логину в публичной сети. Случайная строка **не auth**, только усложняет сканирование. Swagger / Redoc можно рядом, префиксы не должны совпадать. Favicon — через `headTags`.

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e', // [!code highlight]
  enable: (ctx) => {
    return ctx?.request.ip === '127.0.0.1';
  },
});
```

Свой favicon и прочие теги в `<head>` — как у OpenAPI UI:

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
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

## Дальше

- [Генерация AsyncAPI](/ru/asyncapi/)
- [Вход WebSocket-приложения](/ru/websocket/)
- HTTP-документация: [как выбрать UI](/ru/openapi/choose-ui)