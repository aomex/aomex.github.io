---
outline: deep
---

# Генерация AsyncAPI

[OpenAPI](https://spec.openapis.org/oas/latest.html) описывает HTTP-интерфейсы: какой путь, какой метод, как выглядит тело запроса. [AsyncAPI](https://www.asyncapi.com/docs) описывает realtime-каналы: какие есть события, какая входящая полезная нагрузка, какие сообщения сервер будет отправлять. Фронтенд и партнёры могут прочитать контракт из этого документа, не открывая сначала исходники ваших Channel.

На Channel входящее объявляют через `payload()`, исходящее — через `emit()`. Генератор собирает эти объявления в документ AsyncAPI 3.x. Объект можно получить в скрипте, либо записать `asyncapi.json` командой Console и открыть в браузере через [AsyncAPI UI](/ru/asyncapi/asyncapi-ui).

У событий без `payload()` / `emit()` соответствующие разделы документа пустые. Сервис работает, но контракт неполный: на стыковке собеседнику остаётся гадать.

Если WebSocket Channel ещё нет, сначала посмотрите [входящий payload](/ru/websocket/payload) и [исходящий emit](/ru/websocket/emit). Для записи из Console проект ещё должен уметь выполнять команды; вход — на странице [точка входа Console](/ru/console/). В `package.json` обычно уже есть скрипт `aomex`, который указывает на `@aomex/console/bin`.

`WebsocketApp` по-прежнему экспортируется из отдельного `src/ws.ts`. Генерация AsyncAPI читает объявления Channel, имя параметра — `channels`. Экземпляр `WebsocketApp` он **не принимает**, `attach` тоже не нужен. Не поднимайте HTTP только ради генерации документа. Процесс Console только читает файлы Channel. OpenAPI передаёт `app`, чтобы подтянуть глобальный mount HTTP и обёртку ответа. Realtime-контракт живёт на Channel, это другой параметр.

## Установка

В корне проекта:

```bash
pnpm add @aomex/asyncapi-generator
```

Он зависит от `@aomex/websocket`. Если проект ещё не может сделать `import { Channel } from '@aomex/websocket'`, сначала поставьте realtime-канал по странице [вход приложения](/ru/websocket/).

## Сначала полностью записать контракт на Channel

Вход — `payload()`, выход — `emit()`. Проверка в runtime, типы TypeScript и документация берутся из одного объявления. Меняя поле, правьте только Channel и снова сгенерируйте.

Если примера Channel ещё нет, создайте `src/channels/ping.channel.ts`:

```typescript
// src/channels/ping.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('ping', { // [!code focus:17]
  mount: [
    payload({
      at: rule.int().optional(),
    }),
    emit({
      event: 'pong',
      description: 'Ответ на heartbeat',
      data: {
        at: rule.int(),
      },
    }),
  ],
  action: async (ctx) => {
    await ctx.send('pong', { at: ctx.payload.at ?? Date.now() });
  },
});
```

Генератор сканирует каталог Channel и читает объявления на каждом событии. Глобальный `mount` у `WebsocketApp` он не читает, поэтому журнал доступа, лимит частоты и другие глобальные middleware сами не становятся полями документа. Контракт пишется на `mount` у Channel / события.

`src/ws.ts` по-прежнему только создаёт и экспортирует `ws`: для HTTP-входа нужен `attach`, для push из маршрутов. Если Console только записывает документ, `ws` импортировать не обязательно. Если какая-то команда ещё должна вызывать `ws.room().send`, импортировать можно, но не делайте `attach`.

## Сгенерировать прямо в скрипте

`generateAsyncapi` принимает каталог Channel (или массив экземпляров `Channel`) в поле `channels`. Версию `docs.asyncapi` нужно написать самим: только `'3.0.0'` или `'3.1.0'`, генератор не угадывает. Описание спецификации — [AsyncAPI 3.1](https://www.asyncapi.com/docs/reference/specification/v3.1.0).

`info.title` / `info.version` можно не писать. Если они пустые, берутся `name` / `version` из `package.json` в корне проекта. Для внешнего документа лучше всё же написать явно.

Создайте `scripts/generate-asyncapi.ts` (если каталога нет — сначала создайте):

```typescript
// scripts/generate-asyncapi.ts
import { writeFile } from 'node:fs/promises';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

const document = await generateAsyncapi({ // [!code focus:9]
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});

await writeFile('asyncapi.json', JSON.stringify(document, null, 2));
```

В корне проекта:

```bash
node --import tsx/esm scripts/generate-asyncapi.ts
```

Если получилось, в корне появится `asyncapi.json`. Откройте в редакторе: должны быть channels / operations, связанные с `ping` и `pong`. Если в файле почти пустой каркас, проверьте, что Channel пишет `export const channel = new Channel()` и что событие действительно зарегистрировано. События с `disabled: true` не попадут.

`channels` можно передать и массивом экземпляров — удобно для юнит-теста:

```typescript
import { generateAsyncapi } from '@aomex/asyncapi-generator';
import { channel } from '../src/channels/ping.channel';

const document = await generateAsyncapi({
  channels: [channel], // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

Не передавайте генератору `ws` или отдельно созданный `WebsocketApp`. В типах параметра `app` нет; даже если передать, сборка не пройдёт.

## Дописать servers и другие поля, которыми генератор не занимается

Генератор записывает `channels`, `operations`, `components`. `servers`, `id`, `defaultContentType` и остальные поля `info` можно писать в `docs` — при генерации они сохранятся. Если после генерации нужно править весь документ, используйте `fix`:

```typescript
await generateAsyncapi({
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
    servers: {
      local: {
        host: 'localhost:3000',
        pathname: '/ws',
        protocol: 'ws',
      },
    },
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

Локально используется `ws`; после HTTPS наружу обычно `wss`. `pathname` должен совпадать с `path` у `WebsocketApp`, по умолчанию `/ws`.

`fix` может быть асинхронной функцией. Она меняет тот объект документа, который сейчас будет возвращён (или записан на диск).

## Записать через Console для CI

Та же схема, что у записи OpenAPI: повесьте `asyncapi()` на `mount` у `ConsoleApp` и выполните команду в терминале. В терминале по шагам будет подсказка: инициализация, поиск файлов Channel, разбор, сохранение, проверка.

Откройте вход Console (часто `src/cli.ts`) и в `mount` добавьте `asyncapi(...)`. Прежний `commanders(...)` оставьте:

```typescript
// src/cli.ts
import { asyncapi } from '@aomex/asyncapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'ru-RU',
  mount: [
    asyncapi({ // [!code focus:9]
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

const code = await app.run();
await app.exit(code);
```

`commandName` по умолчанию и есть `asyncapi`. `saveToFile` по умолчанию `asyncapi.json`. В корне проекта:

```bash
pnpm aomex asyncapi
```

Если скрипт ещё не настроен, эквивалент такой:

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs asyncapi
```

Если получилось, терминал покажет путь сохранения, размер файла и результат проверки. В корне появится `asyncapi.json`. Если проверка выдала ошибку или предупреждение, терминал перечислит путь и причину. Сначала вернитесь к Channel и допишите `payload()` / `emit()`, затем запустите ещё раз.

При записи из Console не импортируйте HTTP-вход и не вызывайте `listen`, и не делайте `ws.attach`. Генератору нужны только Channel. Если процесс Console выполнит HTTP-вход, он может занять порт.

Если вы сами вызываете из скрипта, лучше использовать `generateAsyncapi` выше: нет пошаговой анимации, проще писать утверждения. Команда Console удобна людям и CI в терминале.

## Записать YAML или сменить права файла

Если контракт удобнее смотреть глазами в diff, или в репозитории хранят только YAML, запишите `saveToFile` как `.yaml` / `.yml`: генератор выберет формат по расширению:

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.yaml', // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

Если нужны системные права у записанного файла, передайте ещё `fileMode` — смысл тот же, что у `mode` при записи файла в Node. Без особых требований не пишите. Например разрешить чтение и запись только владельцу:

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.json',
  fileMode: 0o644, // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

После правки по-прежнему выполняйте `pnpm aomex asyncapi`. Если права заданы неверно, файл могут менять другие, или учётка CI не сможет записать.

## Несколько наборов Channel — несколько документов

Если публичный канал и админский канал нужно разнести в два документа, повесьте `asyncapi()` несколько раз и смените `commandName` и `saveToFile`, чтобы они не затирали друг друга:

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

Каталог должен реально существовать, и файлы внутри должны экспортировать `Channel`. Если путь неверный, получится документ почти без событий.

Когда файл есть, откройте его в браузере через [AsyncAPI UI](/ru/asyncapi/asyncapi-ui). Как объявлять события Channel, по-прежнему на страницах [входящий payload](/ru/websocket/payload) и [исходящий emit](/ru/websocket/emit).
