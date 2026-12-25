---
outline: deep
---

# 傳輸層

傳輸層只回答一件事：客戶端用什麼協議連上來、每一幀長什麼樣。誰在哪個房間、怎麼跨機器廣播，不歸它管，那是 [Hub](/zh-TW/websocket/hub) 的事。

`WebsocketApp` 的 `transport` 必填。業務 Channel 寫好之後，換傳輸通常只改 `new WebsocketApp({ transport: ... })` 這一處。`path`、單幀大小、握手 `verify` 都在應用上配，不要在傳輸構造引數裡再寫一遍。

現在有兩條現成實現。入門先用標準 WebSocket。

| 你更在意 | 選哪個包 | 瀏覽器怎麼連 |
| --- | --- | --- |
| 原生 `WebSocket`、協議儘量簡單、閘道器只轉發升級 | `@aomex/websocket-ws-transport` | `new WebSocket('ws://localhost:3000/ws')` |
| 前端已經是 Socket.IO，或需要自動重連、長輪詢降級 | `@aomex/websocket-socket-io-transport` | `io('http://localhost:3000', { path: '/ws' })` |

還沒有 `src/ws.ts`、也還沒有回 `pong` 的 Channel 時，先做完 [WebSocket 應用入口](/zh-TW/websocket/)。HTTP 入口也要已經 `attach`。

## 標準 WebSocket：先跑通這一套

標準 WebSocket 是瀏覽器自帶的能力，說明見 [MDN](https://developer.mozilla.org/zh-CN/docs/Web/API/WebSocket)。aomex 這一側的傳輸包內部使用 [ws](https://github.com/websockets/ws)。你配置的是 `WsTransport`，日常不必直接 `new WebSocketServer`。

若還沒安裝：

```bash
pnpm add @aomex/websocket @aomex/websocket-ws-transport
```

開啟 `src/ws.ts`，確認傳輸是 `WsTransport`：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  path: '/ws',
  transport: new WsTransport(), // [!code highlight]
  mount: [channels('./src/channels')],
});
```

HTTP 入口仍然是：

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

啟動後，在瀏覽器控制台：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');

socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  console.log(frame.event, frame.data);
};

socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
```

做成了你會看到 `pong` 以及對應的 data。服務端推給你的也是 `{ event, data }` 這種 JSON 文本幀。

幀不合法時（不是 JSON、沒有字串 `event`、事件名為空或超過 128 個字元），連線會被斷開，關閉原因類似「非法的 WebSocket 幀」。二進位制幀會被忽略，不會進入 Channel。

## 心跳：連線假死時會被清掉

網路斷開時，有時瀏覽器和伺服器都還以為連線活著。傳輸層預設每隔 30 秒向客戶端發一次心跳。上一輪沒有回應的連線會被強制斷開，線上列表裡也會去掉這個人。

什麼時候改：

- 預設 30 秒適合大多數業務，不用動。
- 單測、或不希望測試程序被定時器拖住時，寫成 `0` 關掉心跳。
- 代理空閒超時比 30 秒更短時，把間隔改小，避免代理先把連線掐掉。

在 `src/ws.ts` 裡：

```typescript
transport: new WsTransport({
  heartbeatInterval: 30_000,
}),
```

`heartbeatInterval` 的單位是毫秒。`30000` 就是 30 秒。寫成負數或不是有效數字時，會退回預設 30 秒。

## 壓縮：省頻寬，也更耗 CPU

`path`、`maxPayload`、握手校驗由 `WebsocketApp` 注入，構造 `WsTransport` 時不要再傳這些欄位。其餘選項會傳給 [ws](https://github.com/websockets/ws/blob/master/doc/ws.md) 服務端，完整列表見官方文件。入門最常碰到的是壓縮：

```typescript
transport: new WsTransport({
  perMessageDeflate: false,
  heartbeatInterval: 30_000,
}),
```

`perMessageDeflate` 開啟後，幀會壓縮，省頻寬，但更耗 CPU。高併發、機器 CPU 已經很緊時，可以關掉。腳手架示例裡有時會顯式寫成 `true`，按你的機器情況選擇即可。

## 換成 Socket.IO

[Socket.IO](https://socket.io/docs/v4/) 是另一套即時協議：在 WebSocket 之上加了事件名、自動重連，必要時還能退回長輪詢。當前端已經依賴 `socket.io-client`，或網路環境很差、需要它的降級時再換。

房間仍然走 aomex 的 Hub。不要再掛 Socket.IO 官方的 Redis adapter（`@socket.io/redis-adapter`），否則會出現兩套廣播，出了問題很難查。

安裝傳輸包。瀏覽器側還要裝客戶端。前端專案和後端不在同一個倉庫時，客戶端裝在前端：

```bash
pnpm add @aomex/websocket-socket-io-transport
pnpm add socket.io-client
```

把 `src/ws.ts` 的傳輸換成：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport'; // [!code --]
import { SocketIoTransport } from '@aomex/websocket-socket-io-transport'; // [!code ++]
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  path: '/ws',
  transport: new WsTransport(), // [!code --]
  transport: new SocketIoTransport(), // [!code ++]
  mount: [channels('./src/channels')],
});
```

Channel 不用改：仍然是 `channel.on('ping', ...)` 和 `ctx.send('pong', ...)`。

瀏覽器用 Socket.IO 客戶端。原生 `WebSocket` 連不上：

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', { path: '/ws' });
socket.on('connect', () => {
  socket.emit('ping', {});
});
socket.on('pong', (data) => {
  console.log(data);
});
```

做成了你會在控制台看到 pong 的 data。Socket.IO 這邊 `socket.on('pong', ...)` 拿到的是載荷本身，沒有 `{ event, data }` 那一層外殼。

`path` 必須和 `WebsocketApp` 的 `path` 一致。預設都是 `/ws`。漏改一邊時，客戶端會連不上。

## Socket.IO 常改選項

`path` 和單幀大小仍由應用注入。單幀上限會對應到 Socket.IO 的緩衝上限，構造時不要重複傳。其餘選項交給 Socket.IO 服務端，見 [Server options](https://socket.io/docs/v4/server-options/)。

前後端不同源時，要配 CORS。本地前端在別的埠時可以先寫成：

```typescript
transport: new SocketIoTransport({
  cors: { origin: '*' }, // [!code highlight]
  pingInterval: 25_000,
  pingTimeout: 20_000,
}),
```

- `cors.origin: '*'` 只適合本地聯調。生產應收成你的前端域名，並且不要和帶 Cookie 的跨域隨便疊在一起。
- `pingInterval` / `pingTimeout` 單位是毫秒。Socket.IO 用這對引數做心跳。預設值以 Socket.IO 文件為準。沒有掉線誤判就不必改。間隔改得太短，弱網手機會頻繁重連。

框架不提供 Socket.IO 的 namespace、ack 回撥、`volatile`。出站統一用 Channel 或 `ws.room(...).send`。客戶端若在 `emit` 末尾塞了 ack 函式，服務端不會把它當成業務載荷。呼叫 `ctx.client.close()` 時，Socket.IO 會斷開連線，但沒有標準 WebSocket 那種關閉碼，前端不要依賴 `close` 的 code / reason。

事件名超過 128 個字元時，連線會被直接斷開。

## 關停時你會看到什麼

HTTP 入口已經 `attach` 的前提下，程序準備退出時，框架會停止接受新的握手，並斷開現有 WebSocket 連線。HTTP Server 仍由 Web 應用自己關閉。你一般不用再為傳輸層寫一遍 `process.on('SIGTERM')`。

標準 WebSocket 關停時，客戶端可能看到連線被關閉，常見關閉含義是服務端離開。Socket.IO 客戶端則會觸發斷開，並可能按它自己的策略重連。

多副本或 Console 也要推訊息時，接著看 [多機 Hub](/zh-TW/websocket/hub)。傳輸協議不用跟著換。
