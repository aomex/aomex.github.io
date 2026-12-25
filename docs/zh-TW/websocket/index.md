---
outline: deep
---

# WebSocket 應用入口

普通 HTTP 是一問一答：瀏覽器發請求，等響應，這一輪就結束。聊天、訂單狀態、協作游標這類場景裡，連線要一直掛著，服務端隨時可以把新訊息推給還線上的人。

[WebSocket](https://developer.mozilla.org/zh-CN/docs/Web/API/WebSocket) 就是幹這個的。瀏覽器和伺服器先握手，之後雙方都能主動發訊息。aomex 裡用 `WebsocketApp` 管這條即時通道。它和 [Web 應用](/zh-TW/web/) 同級：你單獨建一份例項，再掛到**同一個** HTTP 埠上。客戶端按事件名進業務。寫庫成功後，普通 HTTP 路由也可以調同一份例項，把訊息推給還連著的人。

跟著這一頁做完，本機可以連上 `ws://localhost:3000/ws`，發出 `ping`，並在瀏覽器控制台看到 `pong`。

推送是盡力送達。`await ws.room(...).send(...)` 結束，只表示框架已經往外寫（或多機時丟給 Redis）。對方不一定收到，也沒有自動重發、離線信箱。重要資料照樣落庫。客戶端重連後用 HTTP 把漏掉的狀態補回來。

第一次接即時通道時，先確認這幾件事：

- 本機已裝 Node.js，要求見 [快速安裝](/zh-TW/starting/installation)。
- 已經有一個能跑起來的 aomex Web 專案。還沒有的話，先走 [Web 應用入口](/zh-TW/web/)。
- 專案裡已有 `src/services/logger.service.ts`，匯出一份 `logger`。沒有的話按 [日誌](/zh-TW/core/logger) 先建好。Web 和 WebSocket 傳**同一個**例項。

後面的命令都在專案根目錄執行。

## 裝上即時相關的包

入門先用瀏覽器自帶的 WebSocket 協議：

```bash
pnpm add @aomex/websocket @aomex/websocket-ws-transport
```

- `@aomex/websocket`：`WebsocketApp`、Channel、房間推送都從這裡來。
- `@aomex/websocket-ws-transport`：用標準 WebSocket 做傳輸，對應庫是 [ws](https://github.com/websockets/ws)。你平時只配 `new WsTransport()`。

前端已經在用 [Socket.IO](https://socket.io/docs/v4/) 時，傳輸層換成另一套包，見 [傳輸層](/zh-TW/websocket/transport)。這一頁先把標準協議跑通。

## 單獨建一份 WebsocketApp 並匯出

`WebsocketApp` 放在獨立檔案 `src/ws.ts` 裡，並 `export` 出去。HTTP 入口負責掛到埠上。路由、Console 指令都去 `import` 這一份。不要在每個檔案裡 `new` 一次，否則推送會對不上已經連上的人。

還沒有 `src/ws.ts` 時，新建這個檔案，把下面整段貼進去：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({ // [!code focus:7]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  path: '/ws',
  transport: new WsTransport(),
  mount: [channels('./src/channels')],
});
```

`logger`、`language`、`transport` 都是必填，漏了編譯器會攔。`mount` 就是把中介軟體或 Channel 掛到應用上。這裡的 `channels('./src/channels')` 會去 `src/channels` 目錄把每個 Channel 檔案掛上。Channel 是按事件名處理訊息的程式碼，寫法見下一節。

不要在 `src/ws.ts` 模組頂層寫 `ws.attach(...)`。Console 指令也會 import 這份 `ws`。一 import 就 attach，Console 程序也會去搶 HTTP 升級，推送會對不上。attach 只寫在 HTTP 入口裡。

## 寫一個能回 pong 的 Channel

光有應用還不夠。客戶端發來的事件，得有人處理。沒有對應 Channel 時，預設會把未知事件悄悄丟掉，控制台什麼也看不到。

新建目錄 `src/channels`（如果還沒有），再新建 `src/channels/ping.channel.ts`：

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

檔名建議用 `*.channel.ts`，並 `export const channel`。`channels('./src/channels')` 會掃這個目錄，只收集 `Channel` 例項。更完整的進房、聊天寫法見 [事件路由](/zh-TW/websocket/channel)。

## 掛到 HTTP 埠上

WebSocket 不能自己再開一個埠聽。它要借 Web 那個 HTTP Server 做協議升級：瀏覽器先走普通 HTTP，再換成 WebSocket。所以程序入口不要再用 `app.listen(3000)` 一把梭，改成：

1. 用 `app.http({})` 拿到還沒開始聽埠的 Server
2. 呼叫 `ws.attach(app, server)`，把升級掛上去
3. 再 `server.listen(3000)`

開啟 `src/web.ts`（或你專案裡真正啟動 HTTP 的那個檔案），按下面改。原來的 `mount`、中介軟體可以保留。刪掉的行標了減號，新加上的行標了加號：

```typescript
// src/web.ts —— 真正啟動 HTTP 的入口
import { routers, WebApp } from '@aomex/web';
import { ws } from '@/ws'; // [!code ++]
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.on('exit', (code) => {
  process.exit(code);
});

if (import.meta.main) {
  app.listen(3000, () => { // [!code --]
    console.log('HTTP 服務已啟動'); // [!code --]
  }); // [!code --]
  const server = app.http({}); // [!code ++]
  ws.attach(app, server); // [!code ++]
  server.listen(3000, () => { // [!code ++]
    console.log('HTTP + WebSocket 已啟動'); // [!code ++]
  }); // [!code ++]
}
```

`attach` 必須在 `listen` **之前**。同一份 `ws` 只能 attach 一次，再調會拋錯，文案類似「WebsocketApp 已 attach，勿重複掛載」。

`app.http({})` 只建立 Server，還不佔埠。`listen` 才真正對外。Web 入口裡 `listen` / `http` 的更多選項見 [Web 應用入口](/zh-TW/web/)。

`import.meta.main` 用來避免別的檔案 import `src/web.ts` 時副作用起服、搶埠。直接跑這個入口檔案時，條件為真，服務照常起來。

程序收到關停訊號時，框架會一邊關 HTTP，一邊把 WebSocket 連線斷開收尾，最後觸發 `exit`。你不用自己再寫一套清理。

## 啟動，並在瀏覽器裡連上

在專案根目錄啟動：

```bash
node --import tsx/esm --watch src/web.ts
```

腳手架已經配好 `pnpm start` 時，用專案自己的啟動命令也可以。終端裡應看到類似「HTTP + WebSocket 已啟動」。

開啟任意一頁（例如 `http://localhost:3000`），按 F12 開啟開發者工具，切到 Console，貼上下面這段並回車：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  console.log('已連上');
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
socket.onmessage = (ev) => {
  console.log('收到', ev.data);
};
socket.onerror = () => {
  console.log('連線失敗，檢查路徑、埠，以及是否已經 attach');
};
```

做成了你會看到兩行：先是「已連上」，然後是類似 `收到 {"event":"pong","data":{"at":1730000000000}}`。`at` 是服務端當前時間，數字每次不同。

配錯時常見現象：

| 你看到的                     | 多半是                                                                  |
| ---------------------------- | ----------------------------------------------------------------------- |
| 控制台報 WebSocket 連線失敗  | 沒啟動、埠不對、`path` 改了但地址沒改，或忘了 `attach`                  |
| 已連上，發了 `ping` 卻沒有回 | Channel 沒掛上、事件名不是 `ping`，或幀不是 `{ event, data }` 這種 JSON |
| 瀏覽器提示握手被拒絕         | `verify` 返回了 `false` 或狀態碼，見後面「握手時先攔一把」              |

標準 WebSocket 約定：每一幀是 JSON，裡面必須有字串 `event`，`data` 是這一次的載荷。事件名要和 `channel.on('ping', ...)` 一字不差。

## 客戶端連哪、幀長什麼樣

`path` 決定瀏覽器連哪裡，預設 `/ws`。改了之後，連線地址要一起改：

```typescript
path: '/realtime',
```

這時瀏覽器應寫成 `new WebSocket('ws://localhost:3000/realtime')`。漏改路徑時，握手會對不上，連線起不來。

以後換成 Socket.IO 傳輸時，瀏覽器不能再用原生 `WebSocket`，要改用 Socket.IO 客戶端，見 [傳輸層](/zh-TW/websocket/transport)。

## 必填項：日誌、語言、傳輸

這三項漏寫，TypeScript 會直接報錯。

**`logger`**：和 Web / Console 傳同一份 `Logger`。傳輸初始化失敗、往房間推訊息時出錯，都會打到這裡。HTTP 和 Console 是兩個程序時，各自構造應用時傳入本程序的 logger。

**`language`**：管這條連線上的框架文案，包括握手失敗、非法幀的關閉原因，以及校驗失敗或限流時回推的話。後臺、內網、只有一種語言時，用 `fixed` 最省事：

```typescript
language: { mode: 'fixed', language: 'zh-CN' },
```

公開給多種客戶端、要按握手請求頭選語言時，改成 `dynamic`，並給一個對不上時的 `fallback`：

```typescript
language: {
  mode: 'dynamic', // [!code highlight]
  header: 'accept-language',
  fallback: 'zh-CN',
},
```

`header` 預設就是 `accept-language`（按 `q` 排序）。App 自定義頭可以寫成 `x-language`。語言碼寫 `zh-CN`、`en-US` 這種帶連字元的形式。

你在 **HTTP 路由**裡調 `ws.room().send()` 時，跟的是那一次 HTTP 請求的語言，不是某條長連線當初握手時的語言。

**`transport`**：負責握手升級和收發每一幀。入門用 `new WsTransport()` 即可。換成 Socket.IO 時只換這一行，Channel 業務不用動。

## 傳輸和房間各管各的

兩件事分開配：

- `transport` 必填。管客戶端用什麼協議連上來、幀怎麼編。
- `hub` 可不填。管誰在哪個房間、廣播怎麼扇出去。

不傳 `hub` 時，預設是記憶體實現。房間和廣播只在**當前這個 Node 程序**裡有效，單機開發完全夠用。上了多副本，或者 Console 程序也要推給 Web 上還連著的人，再換成 Redis Hub，見 [多機 Hub](/zh-TW/websocket/hub)。

換傳輸不必換 Hub。上多機只換 Hub。用了 Socket.IO 時，也不要再掛 Socket.IO 自帶的 Redis adapter，房間只認 aomex 的 Hub。

## 握手時先攔一把

連線剛要升級時，可以用 `verify` 做粗門檻。入參是普通的 Web 請求物件，能讀 Cookie、請求頭、IP。

- 返回 `true`：放行
- 返回 `false`：拒絕，HTTP 403
- 返回狀態碼（如 `401`）：按該狀態碼拒絕

細到某一個事件要不要許可權，放到 Channel 的 mount 裡更合適。`verify` 只攔能不能連上來。

把這段加進 `src/ws.ts` 的 `new WebsocketApp({ ... })` 裡：

```typescript
export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  verify: (request) => { // [!code focus:3]
    return request.cookies['sid'] ? true : 401;
  },
  mount: [channels('./src/channels')],
});
```

沒有 `sid` Cookie 時，瀏覽器控制台會看到連線失敗。本地除錯若還沒做登入，先不要掛 `verify`，否則你會以為是 attach 沒寫對。

`verify` 也可以返回 Promise，方便你先查會話再決定放不放行：

```typescript
verify: async (request) => {
  const sid = request.cookies['sid'];
  if (!sid) {
    return 401;
  }
  return true;
},
```

## 全域性 mount：先中介軟體，最後掛 Channel

`mount` 和 `WebApp.mount` 一樣，是一條按順序執行的佇列。通常最後掛 `channels('./src/channels')`，前面可以掛訪問日誌、限速、濫用檢查。這裡只能掛給 WebSocket 用的中介軟體，不要把 HTTP 專用中介軟體塞進來。

```typescript
mount: [
  // 訪問日誌、限速、濫用防護
  channels('./src/channels'),
],
```

對應頁面：

- [訪問日誌](/zh-TW/websocket/access-log)
- [請求限速](/zh-TW/websocket/rate-limit)
- [濫用防護](/zh-TW/websocket/abuse)

## 聯調時開啟未知事件提示

客戶端發來一個你沒註冊的事件名時，預設 `unknownEvent: 'ignore'`，靜默丟掉，控制台什麼也沒有。聯調階段可以改成 `'error'`。框架會回推一條 `event: 'error'` 的幀，你立刻能發現拼錯了事件名。上線後多數專案繼續用 `ignore`。

在 `src/ws.ts` 里加上：

```typescript
unknownEvent: 'error',
```

這時若傳送 `{ "event": "pingg", "data": {} }`，控制台會收到類似 `{"event":"error","data":{"message":"未知事件：pingg"}}`。

## 單幀大小

`maxPayload` 是單幀最大位元組數，預設 `1048576`（1MiB）。超過上限時，連線會被斷開。上傳很大的 JSON、截圖的 base64 時再調大。多數聊天文本保持預設即可。想收緊一點可以寫成：

```typescript
maxPayload: 256 * 1024,
```

寫成 `0`、負數或不是有效數字時，會退回預設的 1MiB，看起來像改了沒生效。

## 看線上人數和處理耗時

想在人數變化、入站處理結束時立刻知道，掛 `onMetric`。有變化才回調。回撥裡拋錯只會記一條警告日誌，不影響收發。

```typescript
export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [channels('./src/channels')],
  onMetric: (e) => { // [!code focus:8]
    if (e.type === 'online') {
      console.log('當前線上', e.online);
    }
    if (e.type === 'inbound') {
      console.log('入站處理', e.ok, e.durationMs);
    }
  },
});
```

`onMetric` 還能收到這些本機事件。數字都是當前程序的，不是全叢集彙總：

| `e.type`                    | 什麼時候出現           | 你能用來做什麼                                            |
| --------------------------- | ---------------------- | --------------------------------------------------------- |
| `online`                    | 有人連上或斷開         | 看本機線上數 `e.online`                                   |
| `inbound`                   | 一條入站訊息處理完     | `e.ok` 為 false 表示處理函式拋了錯；`e.durationMs` 是耗時 |
| `fanout`                    | 一次房間或全員推送結束 | `e.targets` 實際推了幾條連線，`e.failed` 有幾條沒寫出去   |
| `publish`                   | 僅 Redis Hub           | 往 Redis 釋出成功或失敗                                   |
| `subscribe` / `unsubscribe` | 僅 Redis Hub           | 本機開始或停止收某個房間的跨機訊息                        |

也可以自己定時拉一份本機快照。這同樣是單機資料：

```typescript
setInterval(async () => {
  const s = await ws.stats();
  console.log(s.online, s.rooms, s.subscribedRooms);
}, 10_000);
```

`online` 是本機當前連線數，`rooms` 是本機非空房間數。`subscribedRooms` 在預設記憶體 Hub 上一直是 `0`。換成 Redis Hub 後，才是本機實際訂了多少個房間頻道。

## 在 HTTP 路由裡推訊息

這是最常見的用法：介面先寫庫，再推給還線上的人，HTTP 照常返回。

連線剛建立時，框架只會自動加入一個名叫 `client.id` 的房間，方便只推給這一條連線。業務房間（大廳、訂單號）要在 Channel 裡自己 `join`，否則 `ws.room('lobby').send(...)` 沒有人收得到。進房寫法見 [事件路由](/zh-TW/websocket/channel)。

開啟或新建一條 HTTP 路由，例如 `src/routers/order.router.ts`：

```typescript
// src/routers/order.router.ts
import { Router } from '@aomex/web';
import { ws } from '@/ws';

export const router = new Router();

router.post('/orders', {
  action: async (ctx) => {
    const order = { id: '1001', status: 'paid' };
    await ws.room(`order:${order.id}`).send('order.updated', order); // [!code highlight]
    ctx.send(order);
  },
});
```

上面為了讓你先跑通推送，訂單資料寫成了固定物件。你自己的專案裡，這裡應換成真正的寫庫結果。

幾種推法：

```typescript
await ws.all.send('system.notice', { text: '維護 5 分鐘' });

await ws.room(clientId).send('dm', { text: 'hi' });

await ws.all.send('notice', { text: '...' }, { except: clientId });
```

- `ws.all.send`：推給當前能覆蓋到的所有線上連線
- `ws.room(clientId)`：點對點，因為每人一連上就在自己的 id 房間裡
- `except`：可以傳帶 `id` 的連線物件，也可以直接傳 id 字串

房間名不能是空字串，也不能含看不見的空字元，否則會立刻拋錯。

## Console 裡只 import，不要 attach

Console 是另一個程序，跑完指令就退出。它要推訊息時，同樣 `import { ws } from '@/ws'`，然後 `await ws.room(...).send(...)`。不要在 Console 入口呼叫 `ws.attach`，也不要為了推送去 import `src/web.ts`。

```typescript
// src/commanders/notify.cmd.ts 裡的 action
import { ws } from '@/ws';

await ws.room('lobby').send('system.notice', { text: '後臺已處理' });
```

預設的記憶體 Hub 跨不出程序。Console 和 Web 如果不是同一個 Node 程序，即使兩邊都 import 了 `ws`，瀏覽器也收不到。兩邊都換成同一套 Redis Hub，見 [多機 Hub](/zh-TW/websocket/hub)。本地把 Web 和 Console 當成兩個程序來跑時，這是最容易誤判成「推送壞了」的原因。

## 和 Web、Console 放一起看

|              | Web                   | WebSocket              | Console        |
| ------------ | --------------------- | ---------------------- | -------------- |
| 怎麼匹配     | 方法 + 路徑           | 事件名                 | 指令名         |
| 入參怎麼校驗 | query / body / params | `payload()`            | `options()`    |
| 出口怎麼宣告 | `response()`          | `emit()`               | —              |
| 程序怎麼活著 | listen 一直掛著       | attach 到同一個 Server | `run` 完就退出 |

查庫、發信繼續放 [服務層](/zh-TW/core/service)。即時進出放 Channel。寫庫成功後再推一把，放在路由或 Console 指令裡調 `ws.room`。

進房、校驗入站、換傳輸，分別看 [事件路由 Channel](/zh-TW/websocket/channel)、[入站 payload](/zh-TW/websocket/payload)、[傳輸層](/zh-TW/websocket/transport)。
