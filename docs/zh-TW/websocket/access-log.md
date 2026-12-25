---
outline: deep
---

# 訪問日誌

即時通道沒有「URL + 狀態碼」這種 HTTP 日誌。你仍然想知道：哪個 IP、哪條連線、剛處理了什麼事件、花了多久。`@aomex/access-log` 的 WebSocket 用法就是：每條**入站訊息**在處理鏈跑完（包括拋錯）之後打一行。

這一頁只講掛在 `WebsocketApp` 上的寫法。HTTP 請求日誌見 [訪問日誌（Web）](/zh-TW/web/middleware/access-log)。兩套不要混在同一份 mount 裡。

先按 [應用入口](/zh-TW/websocket/) 跑通連線和至少一個 Channel 事件。專案裡已有 `logger`：訪問日誌中介軟體自己也會往你指定的出口寫，應用級錯誤仍走構造時傳入的 `logger`。

## 安裝

在專案根目錄：

```bash
pnpm add @aomex/access-log
```

WebSocket 用法從子路徑匯入：`@aomex/access-log/websocket`。不要從包的主入口去找 `websocketAccessLog`。

## 掛在 channels 前面

把 `websocketAccessLog()` 放進 `src/ws.ts` 的 `mount`，並且放在 `channels('./src/channels')` **前面**。這樣業務處理完（或中途失敗）之後，才會打出這一行。掛到 Channel 後面，就打不到你想看的處理結果。

```typescript
// src/ws.ts
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [
    websocketAccessLog(), // [!code highlight]
    channels('./src/channels'),
  ],
});
```

什麼都不配時，預設打到控制台，格式是：IP、連線 id、事件名、耗時。啟動 HTTP 入口，瀏覽器用 [應用入口](/zh-TW/websocket/) 裡的方法連上併發送 `ping`。終端裡會出現類似：

```text
127.0.0.1  <一長串連線id>  ping  2ms
```

具體耗時每次不同。顏色程式碼在部分終端裡會顯示成灰色 / 加粗。重定向到檔案時可能看到轉義符，這是控制台輸出的樣式。

掛在 `channels()` **後面**時，很多訊息已經處理完才輪到日誌，耗時和是否進了業務會對不齊。

## 改格式

`format` 是一行模板。佔位符請用 `WebsocketAccessLogToken`，不要手寫容易拼錯的括號。可用的佔位符：

| 令牌 | 打出來的內容 |
| --- | --- |
| `WebsocketAccessLogToken.ip` | 握手時的客戶端 IP |
| `WebsocketAccessLogToken.clientId` | 這條連線的 id |
| `WebsocketAccessLogToken.event` | 入站事件名 |
| `WebsocketAccessLogToken.duration` | 這一條訊息的處理耗時 |

仍寫在 `src/ws.ts`：

```typescript
import {
  WebsocketAccessLogToken,
  websocketAccessLog,
} from '@aomex/access-log/websocket';

websocketAccessLog({
  format: [
    WebsocketAccessLogToken.event, // [!code highlight]
    WebsocketAccessLogToken.clientId,
    WebsocketAccessLogToken.duration,
  ].join(' '),
}),
```

再發一次 `ping`，終端行會變成「事件名、連線 id、耗時」，不再以 IP 開頭。

## 寫到檔案

預設只打控制台。要落盤時傳入 `transports`。`FileTransport` 來自 `@aomex/logger`，目錄不存在時會自動建立。更多出口見 [日誌](/zh-TW/core/logger)。

```typescript
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { FileTransport } from '@aomex/logger';

websocketAccessLog({
  transports: [new FileTransport({ file: './logs/ws-access.log' })], // [!code highlight]
}),
```

發幾條事件後，開啟專案根目錄下的 `logs/ws-access.log`，應能看到對應行。檔案和終端都要的話，把控制台出口和檔案出口一起放進陣列。

`file` 還可以按日期拆檔案，例如 `'./logs/ws/{year}-{month}-{day}.log'`。

## 拼上業務欄位

`customTokens` 拿到的是這一條入站訊息的上下文。你可以讀 `ctx.client.data` 裡之前存下的欄位，再寫進 `format`。`format` 裡用 `[名字]`，和 `customTokens` 的鍵對應。

例如登入後把房間名記在連線上，日誌裡帶出來：

```typescript
import {
  WebsocketAccessLogToken,
  websocketAccessLog,
} from '@aomex/access-log/websocket';

websocketAccessLog({ // [!code focus:13]
  format: [
    WebsocketAccessLogToken.event,
    WebsocketAccessLogToken.clientId,
    '[room]',
    WebsocketAccessLogToken.duration,
  ].join(' '),
  customTokens: {
    room: (ctx) => {
      return String(ctx.client.data['room'] ?? '-');
    },
  },
}),
```

若 `client.data['room']` 還沒寫過，這一列會顯示 `-`。記得在進房成功的 Channel 裡給 `ctx.client.data['room']` 賦值，否則日誌永遠是 `-`。

## 臨時關掉

前面已經有閘道器日誌，或本地嫌吵時，用下面兩種之一。中介軟體會直接放行，不打任何行：

```typescript
websocketAccessLog({ disabled: true });
```

```typescript
websocketAccessLog({ transports: [] });
```

`disabled` 預設 `false`。

## 這一行記的是入站訊息

它記的是每一條入站訊息，不是連線建立或斷開本身。只連上、一條事件都不發，預設不會多出業務事件行。處理函式拋錯時，這一行仍會打出來，方便你對耗時。適合看事件分佈和慢處理。下單、改許可權這類操作不要只靠這一行當審計，那些請另寫業務日誌。

真實 IP 依賴 Web 應用上的 `proxyIP`。反代後面若全是閘道器地址，先把 [Web 應用入口](/zh-TW/web/) 裡的代理 IP 配好。

發得太勤時，接著看 [請求限速](/zh-TW/websocket/rate-limit)。
