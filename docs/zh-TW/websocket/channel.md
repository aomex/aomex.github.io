---
outline: deep
---

# 事件路由 Channel

Web 用路徑區分介面，例如 `GET /users`。WebSocket 連上之後，雙方一直在同一條連線上說話，所以改用**事件名**區分這一條訊息要幹什麼，例如 `ping`、`chat.send`。

**Channel** 是放這些處理函式的檔案。你在 `src/channels` 裡按業務拆檔案，每個檔案匯出一個 `Channel`，用 `channel.on('事件名', { ... })` 註冊處理函式。最後在 `WebsocketApp` 上用 `channels('./src/channels')` 一次性掛上，習慣和 Web 裡的 `routers('./src/routers')` 一樣。

Channel 只管把程式碼歸到一個檔案裡。大廳、訂單號那種**房間**，要靠後面的 `join` 和 `room(...).send`。一個 Channel 檔案裡完全可以處理多個事件、進出多個房間。

還沒把即時通道掛到 HTTP 上的話，先做完 [WebSocket 應用入口](/zh-TW/websocket/)。那一頁會裝包、寫 `src/ws.ts`、在 HTTP 入口 `attach`。下面也會再給一份最小可跑的入口，方便你對照。

## 客戶端怎麼發、服務端怎麼收

用標準 WebSocket 時，瀏覽器發出去的每一幀都是 JSON：

```json
{ "event": "chat.send", "data": { "roomId": "lobby", "text": "hi" } }
```

`event` 必須和你在 `channel.on` 裡寫的字串一字不差。`data` 是這一次的載荷。正式介面請用 [payload](/zh-TW/websocket/payload) 校驗，不要在處理函數里自己猜欄位型別。

傳輸層換成 Socket.IO 時，瀏覽器側變成 `socket.emit('chat.send', { ... })`，事件名仍然對應 `channel.on`。見 [傳輸層](/zh-TW/websocket/transport)。

事件名不能是空字串，也不能含看不見的空字元，否則註冊時就會拋錯。標準 WebSocket 下，事件名最長 128 個字元。超長或幀不是合法 JSON 時，連線會被斷開。

## 入口還沒掛上時，先補這兩份檔案

`src/ws.ts`：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  path: '/ws',
  transport: new WsTransport(),
  mount: [channels('./src/channels')], // [!code highlight]
});
```

`src/web.ts` 裡在 `listen` 之前 attach：

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

`channels('./src/channels')` 會掃描該目錄下的 `.ts` / `.js` 檔案，只收集 `Channel` 例項。所以每個檔案都要 `export const channel = new Channel()`。掃不到檔案時，你發什麼事件都不會有人處理。

單測或不想掃目錄時，也可以直接塞例項：

```typescript
mount: [channels([chatChannel, pingChannel])],
```

## 先寫 ping / pong

新建 `src/channels/ping.channel.ts`：

```typescript
// src/channels/ping.channel.ts
import { Channel } from '@aomex/websocket';

export const channel = new Channel();

channel.on('ping', {
  action: async (ctx) => {
    await ctx.send('pong', { at: Date.now() });
  },
});
```

啟動 HTTP 入口後，在瀏覽器控制台執行：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

做成了你會看到 `{ event: 'pong', data: { at: ... } }`。

同一個事件名不能註冊兩次：同一個檔案裡不行，兩個 Channel 檔案裡也不行。載入時就會拋錯，避免兩個處理函式看起來都掛了、實際只有一個在跑。

客戶端發來的事件名若沒有任何 Channel 認領，會交給外層。預設悄悄丟掉。聯調時可在 `src/ws.ts` 寫 `unknownEvent: 'error'`，框架會回推 `event: 'error'`。

## 進房間，再發一條聊天

房間（room）就是一組連線的名單。你呼叫 `ctx.client.join('lobby')`，這條連線就進了名叫 `lobby` 的房間。之後 `ctx.room('lobby').send(...)` 會推給這個房間裡的人。

新建 `src/channels/chat.channel.ts`。入站欄位先用 `payload()` 宣告，這樣 `ctx.payload` 才有型別，缺欄位時也不會進業務。細節見 [入站 payload](/zh-TW/websocket/payload)。

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('room.join', { // [!code focus:9]
  mount: [payload({ roomId: rule.string() })],
  action: async (ctx) => {
    await ctx.client.join(ctx.payload.roomId);
    await ctx.room(ctx.payload.roomId).send('room.joined', {
      id: ctx.client.id,
    });
  },
});

channel.on('chat.send', {
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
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

儲存後重啟（或等熱更新）。瀏覽器裡開**兩個**標籤頁，各貼一次下面指令碼。第二個標籤進房後，第一個標籤應能在控制台看到 `room.joined`。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'room.join', data: { roomId: 'lobby' } }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

再在其中一個標籤發聊天：

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { roomId: 'lobby', text: 'hello' },
  }),
);
```

另一個已進 `lobby` 的標籤會看到 `chat.message`。發訊息的這一端因為寫了 `{ except: ctx.client }`，自己不會再收到剛發出的那條。

只開一個標籤、又加了 `except` 時，你這邊控制台可能什麼新訊息都沒有。這是預期結果。想自己也看到回聲，先去掉 `except`。

忘了 `join` 就 `room('lobby').send`，房間是空的，誰也收不到。連線剛建立時，框架只會自動加入名叫 `client.id` 的房間，不會自動進 `lobby`。

## 處理函數里的 ctx 能做什麼

把 `ctx` 想成這一次入站訊息的工作臺。斷線時框架會自動讓這條連線離開全部房間，你一般不用手寫清理。

| 你要做的事 | 怎麼寫 |
| --- | --- |
| 看事件名 | `ctx.event` |
| 看原始 data（還沒校驗） | `ctx.rawPayload` |
| 看校驗後的資料 | `ctx.payload`（須先掛 `payload()`） |
| 只回給當前這條連線 | `await ctx.send(...)` 或 `await ctx.client.send(...)` |
| 進 / 出房間 | `await ctx.client.join(name)` / `await ctx.client.leave(name)` |
| 看自己已在哪些房間 | `await ctx.client.getRooms()` |
| 推給某個房間 | `await ctx.room(name).send(...)`（預設含自己） |
| 推給所有線上 | `await ctx.all.send(...)` |
| 踢掉當前連線 | `await ctx.client.close(code, reason)` |
| 讀握手時的 Cookie / IP | `ctx.client.request.cookies`、`ctx.client.request.ip` |
| 打日誌 | `ctx.logger`（就是構造 `WebsocketApp` 時傳入的那份） |

房間廣播預設會推給自己。聊天場景不想收到自己剛發的那條，加上 `{ except: ctx.client }`：

```typescript
await ctx.room('lobby').send(
  'chat.message',
  { from: ctx.client.id, text: ctx.payload.text },
  { except: ctx.client }, // [!code highlight]
);
```

`except` 也可以直接傳 id 字串。點對點可以 `await ctx.room(對方的 client.id).send(...)`。

踢人時，關閉碼由你和前端約定。標準 WebSocket 能把 code / reason 傳給瀏覽器：

```typescript
channel.on('session.kick', {
  action: async (ctx) => {
    await ctx.client.close(4000, 'kicked');
  },
});
```

## 在連線上記一點業務資料

`ctx.client.data` 是一個普通物件，跟著這條連線走。登入成功後把 `userId` 塞進去，後面的事件直接讀。連線斷開後這份資料就沒了，不要把它當成資料庫。

預設型別比較寬。需要編輯器提示時，可在專案裡擴充模組，新建例如 `src/types/websocket.d.ts`：

```typescript
channel.on('auth.ok', {
  mount: [payload({ userId: rule.string() })],
  action: async (ctx) => {
    ctx.client.data['userId'] = ctx.payload.userId; // [!code highlight]
    await ctx.send('auth.ok', { ok: true });
  },
});
```

```typescript
declare module '@aomex/websocket' {
  namespace WebsocketContext {
    interface Props {
      userId: string;
    }
  }
}
```

同一條連線上的訊息會按順序處理，避免兩條訊息同時改 `client.data` 或同時進出房間。不同連線之間仍然是並行的。

## 整個 Channel 共用的 mount

某個檔案裡所有事件都要先檢查登入？寫在 `new Channel({ mount })` 上，比每個 `on` 複製一份省事。事件自己的 `mount` 仍然可以再掛 `payload()`，只作用於這一條。執行順序是：先跑 Channel 上的 mount，再跑這一條事件的 mount，最後才進 `action`。

下面的 `requireLogin` 只是示意名字。你需要自己寫一個 WebSocket 中介軟體：發現沒登入就 `ctx.client.send('error', ...)` 並停止往後走。中介軟體怎麼寫見 [中介軟體](/zh-TW/core/middleware)。

```typescript
export const channel = new Channel({
  mount: [requireLogin()], // [!code highlight]
});

channel.on('chat.send', {
  mount: [payload({ text: rule.string().length({ max: 2000 }) })],
  action: async (ctx) => {
    await ctx.room('lobby').send('chat.message', {
      from: ctx.client.id,
      text: ctx.payload.text,
    });
  },
});
```

臨時關掉某個除錯事件，用 `disabled`。為 `true` 時這條事件根本不會註冊。生產環境客戶端再發這個名字，會按未知事件處理：

```typescript
channel.on('debug.dump', {
  disabled: process.env.NODE_ENV === 'production', // [!code highlight]
  action: async (ctx) => {
    await ctx.send('debug.dump', ctx.client.data);
  },
});
```

入站欄位怎麼校驗、出站事件怎麼宣告，接著看 [入站 payload](/zh-TW/websocket/payload) 和 [出站 emit](/zh-TW/websocket/emit)。
