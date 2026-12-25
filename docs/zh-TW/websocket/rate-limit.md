---
outline: deep
---

# 請求限速

有人連著 WebSocket 不放、在短時間裡瘋狂發訊息時，需要按次數攔住。這裡限的是**每一條入站訊息**，不是最多允許幾條連線。

`@aomex/rate-limit` 的 WebSocket 用法是 `websocketRateLimit()`：掛在 `channels()` **前面**。超限時向當前連接回推一條 `event: 'error'`，不進入業務，連線保持開啟。不斷開，是為了避免客戶端立刻重連再刷一輪。

計數落在必填的 [`Caching`](/zh-TW/core/cache) 上。本地用 memory。多副本要用共享的 Redis 介面卡，並且各程序傳同一份能互相看見的快取。

這一頁只講 WebSocket 入站限速。HTTP 介面限速見 [請求限流（Web）](/zh-TW/web/security/rate-limit)。

先按 [應用入口](/zh-TW/websocket/) 跑通 WebSocket。專案裡已有一份 `Caching`。腳手架通常在 `src/services/cache.service.ts` 匯出 `cache`。還沒有的話，先按 [快取](/zh-TW/core/cache) 建好。

## 安裝

```bash
pnpm add @aomex/rate-limit
```

還需要快取包。專案裡一般已經有了：

```bash
pnpm add @aomex/cache
```

WebSocket 用法從子路徑匯入：`@aomex/rate-limit/websocket`。

## 先擋住刷屏

開啟 `src/ws.ts`。`store` 必填，傳入組合根那份 `cache`。時間窗用 `window`（毫秒數，或 `'10s'` / `'1 minute'` 這類可讀時長），次數用 `limit`。

預設按握手請求裡的 IP 計數：同一 IP 開多條連線，配額是共享的。握手完成後 `ctx.client.request` 就能用。

```typescript
// src/ws.ts
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [
    websocketRateLimit({ // [!code focus:5]
      store: cache,
      limit: 30,
      window: '10s',
    }),
    channels('./src/channels'),
  ],
});
```

不傳 `limit` / `window` 時，預設是 1 小時內 2500 條。多數聊天場景偏松，擋不住指令碼刷屏。上面這種「10 秒 30 條」更適合先擋住機器人。按你的業務再放寬或收緊。

啟動後，瀏覽器連上，在控制台連續傳送超過 30 條。事件名隨意，限速發生在進 Channel 之前：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
socket.onopen = () => {
  for (let i = 0; i < 40; i++) {
    socket.send(JSON.stringify({ event: 'ping', data: {} }));
  }
};
```

前若干條仍可能進業務（例如收到 `pong`）。超過視窗上限之後，你會看到 `{ event: 'error', data: { message: '請求過於頻繁' } }`。語言不是中文時，文案跟應用的 `language` 走。連線應仍顯示為已連線，還可以等視窗過去再發。

掛在 `channels()` **後面**時，業務已經跑完才限速，刷屏擋不住。

## 超限文案

預設文案是「請求過於頻繁」。要換成自己的句子，傳 `errorMessage`：

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  errorMessage: '傳送過於頻繁，稍後再試', // [!code highlight]
}),
```

再刷一次，控制台裡的 `message` 應變為你寫的那句。

## 按登入使用者計數

公司出口、校園網很多人共用一個 IP。登入之後更合理的是按使用者 id 計數。自己寫 `id` 函式：返回字串就按這個鍵計數。返回 `false` 表示這一條訊息不限速。

使用者 id 需要你先在 Channel 裡寫進 `ctx.client.data`，見 [事件路由](/zh-TW/websocket/channel)。還沒登入時，可以退回 IP。

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => { // [!code focus:7]
    const userId = ctx.client.data['userId'];
    if (typeof userId === 'string') {
      return userId;
    }
    return ctx.client.request.ip;
  },
}),
```

`id` 返回 `false` 的典型用法是：健康探測類事件不佔配額。

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  id: (ctx) => { // [!code focus:6]
    if (ctx.event === 'ping') {
      return false;
    }
    return ctx.client.request.ip;
  },
}),
```

## 白名單和黑名單

- `allowList`：返回 `true` 時，這條訊息不計數、不攔截。適合本機除錯。
- `denyList`：返回 `true` 時，直接回推「已拒絕」，不進入後續處理，也不計數。適合已經封禁的標記。

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  allowList: (ctx) => {
    return ctx.client.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.client.data['banned'] === true;
  },
  errorMessage: '傳送過於頻繁，稍後再試',
}),
```

本機除錯若走了 `allowList`，你連發 40 條也不會看到超限，這是預期。驗證限速時，先把白名單拿掉，或換一臺不是 `127.0.0.1` 的方式訪問。

`denyList` 命中時的文案固定走「已拒絕」（隨語言變化），不會用 `errorMessage`。`errorMessage` 只覆蓋次數超限那一種。

兩個函式都可以返回 Promise，方便你先查快取再決定。

## 多副本：共享同一份 Caching

本地用組合根的 memory `Caching` 即可。多副本必須換成各程序都能讀寫的 Redis 介面卡，否則每臺機器各算各的，總限額大約等於 `limit × 機器數`。

和 HTTP 限速可以傳同一份 [`Caching`](/zh-TW/core/cache)。即使是同一個例項，WebSocket 限速的鍵和 HTTP 限速的鍵也不一樣，兩邊配額不會互相吃掉。

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { cache } from '@/services/cache.service';

websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
});
```

真實 IP 依賴 Web 應用上的 `proxyIP`。握手請求和普通 HTTP 走同一套。反代後面若大家都變成閘道器 IP，限速會誤傷一整片使用者。

限速是軟限制：超限不斷開。若對方是在掃不該存在的事件名，用 [濫用防護](/zh-TW/websocket/abuse) 更合適，滿額後會封 IP 並斷開。
