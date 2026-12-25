---
outline: deep
---

# 濫用防護

即時通道上的探測，常見是亂髮根本不該存在的事件名，例如 `admin.destroy`、`debug.dump`。正常人的前端不會發這些。[請求限速](/zh-TW/websocket/rate-limit) 擋的是發得太勤。濫用防護擋的是在摸你的邊界。

`@aomex/abuse` 按策略計數，滿額後**封 IP**。WebSocket 側做兩件事：

1. 看這個 IP 是否已經被封。HTTP 那邊封過的，這邊同樣拒絕。
2. 用 `socket-events` 策略給誘餌事件計數，滿額後封這個 IP。

封禁狀態和 HTTP 側是同一份：同一個 `Abuse` 例項、同一個 `store`。Web 蜜罐封掉的 IP，再連 WebSocket 也會被拒。握手 IP 依賴 Web 應用上的 `proxyIP`，配錯會封錯人。

這一頁只講 WebSocket 的 `abuse.socket()`。HTTP 路徑蜜罐、按狀態碼累計，見 [濫用防護（Web）](/zh-TW/web/security/abuse)。

先按 [應用入口](/zh-TW/websocket/) 跑通 WebSocket。計數和封禁都存在 [`Caching`](/zh-TW/core/cache) 裡。本地可用 memory，多副本換 Redis 介面卡。若 HTTP 應用裡已經 `new Abuse(...)` 過一份，複用同一個例項，不要再 new 一份，否則兩邊封禁對不上。

## 安裝

```bash
pnpm add @aomex/abuse @aomex/cache
```

生產用 Redis 存封禁時，再裝對應的 Redis 介面卡，見 [快取](/zh-TW/core/cache)。

## 先掛事件名蜜罐

`new Abuse(...)` 得到的是一份服務，不能直接塞進 `mount`。WebSocket 側要呼叫 **`abuse.socket()`**，並掛在 `channels('./src/channels')` 前面。

呼叫前，當前檔案需要能用到 `@aomex/websocket`。通常你已經 `import { WebsocketApp, channels } from '@aomex/websocket'`。

把誘餌事件寫進 `socket-events` 策略的 `events`：

- 普通字串：必須和入站事件名完全一致
- 帶 `*` 的字串：按通配匹配事件名
- 正則：整串匹配事件名

`events` 不能為空，建立 `Abuse` 時就會檢查。`limit` 必須是正整數。`window` / `blockFor` 是時長，可寫 `'1 hour'`、`'1 day'`。

下面這份可以單獨放在 `src/ws.ts`，方便你先跑通。若專案已有 `src/middleware/abuse.md.ts` 並匯出了 `abuse`，改為從那裡 import，並確保 `strategies` 裡包含 `socket-events`。

```typescript
// src/ws.ts
import { Abuse } from '@aomex/abuse';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const abuse = new Abuse({
  store: cache,
  strategies: [
    { // [!code focus:7]
      strategy: 'socket-events',
      events: ['admin.destroy', 'debug.*', /^internal\./],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
});

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [
    abuse.socket(),
    channels('./src/channels'),
  ],
});
```

`limit: 1` 表示這個 IP 在視窗內命中 1 次誘餌就封。`window: '1 hour'` 是計數視窗。`blockFor: '1 day'` 是封多久。本地驗證可以把 `blockFor` 先寫成 `'1 minute'`，避免把自己封一天。

啟動後，瀏覽器連上，故意發一條誘餌事件：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log('訊息', JSON.parse(String(ev.data)));
};
socket.onclose = (ev) => {
  console.log('斷開', ev.code, ev.reason);
};
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'admin.destroy', data: {} }));
};
```

做成了你會先看到 `{ event: 'error', data: { message: '禁止訪問' } }`。語言不是中文時文案會變。隨後連線關閉。標準 WebSocket 下，關閉碼是 **1008**。然後再 `new WebSocket(...)` 連一次，應再次被拒絕並斷開。

正常事件（例如 `ping`）在未被封禁時應照常進入 Channel。

`abuse.socket()` 必須掛在 `channels()` 前面。掛後面的話，誘餌事件可能已經進了業務，或被當成未知事件丟掉，計數對不上。

通配和正則不要寫得太寬。例如匹配所有事件的正則，會把正常聊天也算成探測。誘餌事件名應是你的前端永遠不會發的名字。

## 被封之後回什麼

IP 已封禁，或 `socket-events` 剛滿額時：先回推 `{ event: 'error', data: { message } }`，再斷開。封禁會把連線掐掉。限速超限後連線保持開啟，這兩套不要混著用錯預期。

預設 `message` 是「禁止訪問」。要換文案，在 `.socket()` 上寫 `errorMessage`。這句話既出現在 error 幀裡，也會作為關閉原因。過長時會被截斷。

`bypass` 返回 `true` 則跳過檢查，適合本機或監控探針：

```typescript
mount: [
  abuse.socket({ // [!code focus:6]
    bypass: (ctx) => {
      return ctx.client.request.ip === '127.0.0.1';
    },
    errorMessage: '已限制訪問',
  }),
  channels('./src/channels'),
],
```

本機驗證封禁時，不要開 `bypass`，否則你怎麼發誘餌都不會被封。`bypass` 可以返回 Promise。

Socket.IO 傳輸下同樣會先收到 `error` 再被斷開，但客戶端不一定能拿到關閉碼 1008，見 [傳輸層](/zh-TW/websocket/transport)。

## 在 Channel 裡上報業務濫用

蜜罐只能抓住發了誘餌事件。刷屏、撞庫這類要靠業務自己判斷。若構造 `Abuse` 時已經配好 `ip-abuse` 策略，Channel 的處理函數里可以呼叫同一套 API。

`ip-abuse` 滿額後封 IP。策略欄位與 HTTP 側相同，細節見 [濫用防護（Web）](/zh-TW/web/security/abuse)。下面只示範在 WebSocket 處理函數里怎麼上報。

先在建立 `Abuse` 的地方加上策略，和 `socket-events` 寫在同一個 `strategies` 數組裡：

```typescript
{
  strategy: 'ip-abuse',
  reason: 'chat-spam',
  limit: 20,
  window: '1 hour',
  blockFor: '1 day',
},
```

再在 Channel 裡上報。`ctx.client.request.ip` 握手時就有：

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';

export const channel = new Channel();

channel.on('chat.send', {
  mount: [payload({ text: rule.string() })],
  action: async (ctx) => {
    if (ctx.payload.text.includes('http://spam.example')) {
      await abuse.ipAbuse(ctx.client.request.ip, 'chat-spam'); // [!code highlight]
    }
    await ctx.send('chat.ack');
  },
});
```

`reason` 必須和策略裡宣告的 `reason` 一致，否則會拋「未知的 IP 濫用原因」。上報次數在視窗內達到 `limit` 後，這個 IP 再發任何事件都會走封禁邏輯：回 `error` 並斷開。

需要立刻手工封某個 IP 時，在 Console 指令或排障腳本里直接調同一份 `abuse`。例如新建 `src/commanders/abuse-block.cmd.ts`：

```typescript
// src/commanders/abuse-block.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('abuse:block', {
  docs: { summary: '手工封禁或解封 IP' },
  mount: [
    options({
      ip: rule.string(),
      undo: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => { // [!code focus:10]
    if (ctx.options.undo) {
      await abuse.unblockIP(ctx.options.ip);
      logger.info(`unblocked ${ctx.options.ip}`);
      return;
    }
    await abuse.blockIP(ctx.options.ip, '1 day');
    const blocked = await abuse.isIPBlocked(ctx.options.ip);
    logger.info(`blocked=${blocked} ip=${ctx.options.ip}`);
  },
});
```

在專案根目錄執行 `pnpm aomex abuse:block --ip 203.0.113.10`。成功時日誌裡 `blocked=true`。再連 WebSocket 應先收到 `error` 再斷開。解封：`pnpm aomex abuse:block --ip 203.0.113.10 --undo`。這些 API 與 HTTP 側是同一份。`reason` 對不上策略時會拋「未知的 IP 濫用原因」；手工 `blockIP` 不走 `socket-events` 的計數。

## 多副本

封禁計數必須讓各 Web 程序看見同一份資料，所以 `store` 要用共享 Redis 的 `Caching`。只在單機 memory 上計數時，換一臺機器就像沒封過。

發得太勤、但事件名是正常的，繼續用 [請求限速](/zh-TW/websocket/rate-limit)。兩邊可以同時掛，都放在 `channels()` 前面。
