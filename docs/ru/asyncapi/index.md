---
outline: deep
---

# Генерация AsyncAPI

OpenAPI описывает HTTP; для каналов в реальном времени — **AsyncAPI**. На Channel вы уже объявили вход и выход через `payload()` / `emit()` — генератор собирает из этого документ AsyncAPI 3.x для фронта, партнёров или просмотра в [AsyncAPI UI](/ru/asyncapi/asyncapi-ui).

События без `payload` / `emit` дадут пустые секции в документе. Сервис работает, но контракт неполный — собеседнику остаётся угадывать.

```bash
pnpm add @aomex/asyncapi-generator
```

## Сначала полный контракт на Channel

Вход — `payload()`, выход — `emit()`. Проверка в рантайме и сужение типов из того же источника, что и документация — правите один раз, меняются оба.

```typescript
// src/channels/chat.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:18]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().max(2000),
    }),
    emit({
      event: 'chat.message',
      description: 'Сообщение чата в комнате',
      data: {
        from: rule.string(),
        text: rule.string(),
      },
    }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
  },
});
```

## Прямая генерация в скрипте

`generateAsyncapi` принимает каталог Channel (или массив экземпляров). Версию `docs.asyncapi` задаёте сами (`3.0.0` или `3.1.0`) — генератор не угадывает:

```typescript
import { writeFile } from 'node:fs/promises';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

const document = await generateAsyncapi({ // [!code focus:8]
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});

await writeFile('asyncapi.json', JSON.stringify(document, null, 2));
```

Поля вроде `servers`, которые генератор не заполняет, правьте в `fix` на Document:

```typescript
await generateAsyncapi({
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
  fix: (data) => { // [!code focus:9]
    data.servers = {
      production: {
        host: 'api.example.com',
        pathname: '/ws',
        protocol: 'wss',
      },
    };
  },
});
```

## Вывод через Console (для CI)

Тот же приём, что с OpenAPI: повесьте на `ConsoleApp`, одна команда в терминале. `commandName` по умолчанию `asyncapi`; `saveToFile` по умолчанию `asyncapi.json`, также `.yaml` / `.yml` (формат по расширению).

```typescript
import { asyncapi } from '@aomex/asyncapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'ru-RU',
  mount: [ // [!code focus:12]
    asyncapi({
      commandName: 'asyncapi',
      channels: './src/channels',
      docs: {
        asyncapi: '3.1.0',
        info: { title: 'Realtime', version: '1.0.0' },
      },
      saveToFile: 'asyncapi.json',
    }),
    commanders('./src/commanders'),
  ],
});
```

```bash
pnpm aomex asyncapi
# или: node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs asyncapi
```

Когда контракт нужно смотреть глазами в diff или в репозитории хранить только YAML, укажите `saveToFile` с `.yaml` / `.yml` — генератор выберет формат по расширению (как при записи OpenAPI):

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.yaml',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

Несколько деревьев Channel — несколько вызовов `asyncapi()` с разными `commandName` (и разными `saveToFile`):

```typescript
mount: [
  asyncapi({
    commandName: 'asyncapi:public',
    channels: './src/channels/public',
    saveToFile: 'asyncapi-public.json',
    docs: { asyncapi: '3.1.0', info: { title: 'Public WS', version: '1.0.0' } },
  }),
  asyncapi({
    commandName: 'asyncapi:admin',
    channels: './src/channels/admin',
    saveToFile: 'asyncapi-admin.json',
    docs: { asyncapi: '3.1.0', info: { title: 'Admin WS', version: '1.0.0' } },
  }),
  commanders('./src/commanders'),
],
```

```bash
pnpm aomex asyncapi:public
pnpm aomex asyncapi:admin
```

В терминале пойдут шаги (поиск файлов → разбор → сохранение → проверка). В своих скриптах удобнее `generateAsyncapi` выше — без спиннера, проще assert.

## Дальше

- [AsyncAPI UI](/ru/asyncapi/asyncapi-ui) — просмотр документа в браузере
- [исходящий emit](/ru/websocket/emit) / [входящий payload](/ru/websocket/payload)
- [маршрутизация событий](/ru/websocket/channel)