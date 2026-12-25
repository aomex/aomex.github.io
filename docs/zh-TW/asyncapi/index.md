---
outline: deep
---

# 生成 AsyncAPI

[OpenAPI](https://spec.openapis.org/oas/latest.html) 描述的是 HTTP 介面：哪個路徑、什麼方法、請求體長什麼樣。[AsyncAPI](https://www.asyncapi.com/docs) 描述的是即時通道：有哪些事件、入站載荷是什麼、服務端會推出哪些訊息。前端、對接方可以拿這份文件看契約，而不必先讀你的 Channel 原始碼。

你在 Channel 上用 `payload()` 宣告入站、用 `emit()` 宣告出站。生成器把這些宣告掃成一份 AsyncAPI 3.x 文件。既可以在腳本里拿到物件，也可以用 Console 指令落盤成 `asyncapi.json`，再交給 [AsyncAPI UI](/zh-TW/asyncapi/asyncapi-ui) 在瀏覽器裡翻。

沒掛 `payload()` / `emit()` 的事件，文件裡對應段落會是空的。服務照樣能跑，只是契約不完整，聯調時對方只能猜。

還沒有 WebSocket Channel 的話，先看 [入站 payload](/zh-TW/websocket/payload) 和 [出站 emit](/zh-TW/websocket/emit)。Console 落盤還需要專案能跑指令，入口見 [Console 應用入口](/zh-TW/console/)。`package.json` 裡通常已有 `aomex` 指令碼，指向 `@aomex/console/bin`。

`WebsocketApp` 仍然放在獨立的 `src/ws.ts` 裡匯出。生成 AsyncAPI 讀的是 Channel 宣告，引數名是 `channels`。它**不接收** `WebsocketApp` 例項，也不需要 `attach`。不要為了生成文件去啟動 HTTP。Console 程序只讀 Channel 檔案。OpenAPI 要傳 `app`，是為了帶出 HTTP 全域性 mount 和套殼。即時契約寫在 Channel 上，和那一套不是同一個引數。

## 安裝

在專案根目錄：

```bash
pnpm add @aomex/asyncapi-generator
```

它依賴 `@aomex/websocket`。若專案還不能 `import { Channel } from '@aomex/websocket'`，先按 [應用入口](/zh-TW/websocket/) 把即時通道裝好。

## 先在 Channel 上把契約寫全

入站靠 `payload()`，出站靠 `emit()`。執行時校驗、TypeScript 型別和文件來自同一份宣告。改欄位時只改 Channel，再重新生成即可。

若還沒有示例 Channel，新建 `src/channels/ping.channel.ts`：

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
      description: '心跳響應',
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

生成器會掃描 Channel 目錄，讀取每個事件上的宣告。它不會去讀 `WebsocketApp` 的全域性 `mount`，所以訪問日誌、限速這些全域性中介軟體不會自動變成文件裡的欄位。契約寫在 Channel / 事件的 `mount` 上。

`src/ws.ts` 繼續只負責建立並匯出 `ws`，給 HTTP 入口 `attach`、給路由推送用。Console 若只是落盤文件，不必 import `ws`。若某條指令還要 `ws.room().send`，可以 import，但不要 `attach`。

## 腳本里直接生成

`generateAsyncapi` 接受 Channel 目錄（或 `Channel` 例項陣列），寫在 `channels` 裡。`docs.asyncapi` 版本必須你自己寫，只能是 `'3.0.0'` 或 `'3.1.0'`，生成器不會猜。規範說明見 [AsyncAPI 3.1](https://www.asyncapi.com/docs/reference/specification/v3.1.0)。

`info.title` / `info.version` 可以不寫。空著時會回退到專案根目錄 `package.json` 裡的 `name` / `version`。對外文件建議仍手寫清楚。

新建 `scripts/generate-asyncapi.ts`（目錄沒有就先建）：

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

在專案根目錄執行：

```bash
node --import tsx/esm scripts/generate-asyncapi.ts
```

做成了，根目錄會出現 `asyncapi.json`。用編輯器開啟，應能看到與 `ping`、`pong` 相關的 channels / operations。若檔案裡幾乎是空骨架，回頭檢查 Channel 是否 `export const channel = new Channel()`，以及事件是否真的註冊上了。`disabled: true` 的事件不會出現。

`channels` 也可以直接傳例項陣列，適合單測：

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

不要把 `ws` 或另建的 `WebsocketApp` 傳給生成器。型別上沒有 `app` 這個引數，傳了也編不過。

## 補上 servers 等生成器不管的欄位

生成器會寫入 `channels`、`operations`、`components`。`servers`、`id`、`defaultContentType`，以及 `info` 裡的其它欄位，你可以寫在 `docs` 裡，生成時會保留。若要在生成之後再改整份文件，用 `fix`：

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

本地用 `ws`，上了 HTTPS 之後對外一般是 `wss`。`pathname` 要和 `WebsocketApp` 的 `path` 一致，預設 `/ws`。

`fix` 可以是非同步函式。它改的是即將返回（或即將落盤）的那份文件物件。

## 用 Console 落盤，給 CI 用

和 OpenAPI 落盤同一套路：把 `asyncapi()` 掛到 `ConsoleApp` 的 `mount` 上，終端跑一條命令。它會在終端裡逐步提示：初始化、查詢 Channel 檔案、解析、儲存、校驗。

開啟 Console 入口（常見是 `src/cli.ts`），在 `mount` 里加上 `asyncapi(...)`。原來的 `commanders(...)` 保留：

```typescript
// src/cli.ts
import { asyncapi } from '@aomex/asyncapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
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

`commandName` 預設就是 `asyncapi`。`saveToFile` 預設 `asyncapi.json`。在專案根目錄執行：

```bash
pnpm aomex asyncapi
```

若還沒配指令碼，等價於：

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs asyncapi
```

做成了，終端會顯示儲存路徑和檔案大小，並給出校驗結果。根目錄出現 `asyncapi.json`。校驗若報錯或警告，終端會列出路徑和原因。先回到 Channel 把 `payload()` / `emit()` 補全，再跑一次。

Console 落盤時不要 import HTTP 入口並 `listen`，也不要 `ws.attach`。生成器只需要 Channel。HTTP 入口一旦被 Console 程序執行，可能會去搶埠。

自己在腳本里呼叫時，優先用前面的 `generateAsyncapi`：沒有逐步動畫，更好寫斷言。Console 指令適合人和 CI 在終端執行。

## 落成 YAML，或改檔案許可權

契約想交給人眼 diff、或倉庫裡只存 YAML 時，把 `saveToFile` 寫成 `.yaml` / `.yml`，生成器會按副檔名選擇格式：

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

需要指定落盤檔案的系統許可權時，再傳 `fileMode`，含義與 Node 寫檔案的 `mode` 相同。沒有特殊許可權要求就不要寫。例如只允許屬主讀寫：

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

改完後仍執行 `pnpm aomex asyncapi`。許可權寫錯時，檔案可能別人也能改，或 CI 賬號寫不進去。

## 多套 Channel 各出一份文件

公開通道和管理通道要分成兩份文件時，掛多次 `asyncapi()`，並改掉 `commandName` 和 `saveToFile`，避免互相覆蓋：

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

目錄要真實存在，並且裡面的檔案匯出了 `Channel`。路徑寫錯時，生成結果會是一份幾乎沒有事件的文件。

檔案有了之後，用 [AsyncAPI UI](/zh-TW/asyncapi/asyncapi-ui) 在瀏覽器裡翻。Channel 事件怎麼宣告，仍回到 [入站 payload](/zh-TW/websocket/payload) 和 [出站 emit](/zh-TW/websocket/emit)。
