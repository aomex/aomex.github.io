---
outline: deep
---

# 入站 payload

客戶端隨事件帶來的 `data`，預設不可信：可能缺欄位、型別不對、文本超長。在事件的 `mount` 裡掛上 `payload()`，用你已經熟悉的 [驗證器](/zh-TW/validators/) 宣告欄位。過關後，處理函數里直接用 `ctx.payload`，型別也是收窄過的。

不過關時，框架會向**當前這條連線**推一條 `{ event: 'error', data: { message } }`，並且不會進入 `action`。思路和 HTTP 上 body 校驗失敗、不進路由一樣。

還沒連上 WebSocket、也不會寫 `channel.on` 的話，先看 [應用入口](/zh-TW/websocket/) 和 [事件路由](/zh-TW/websocket/channel)。專案裡要能 `import { rule } from '@aomex/common'`，驗證器入門見 [驗證器](/zh-TW/validators/)。`payload` 從 `@aomex/websocket` 匯出，不用再裝新包。

## 先校驗一條聊天入站

開啟或新建 `src/channels/chat.channel.ts`，把下面整段貼進去。檔案裡如果已經有同名事件，先刪掉舊的 `chat.send`，否則載入時會報「事件已註冊」。

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:17]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    await ctx
      .room(ctx.payload.roomId)
      .send(
        'chat.message',
        { from: ctx.client.id, text: ctx.payload.text },
        { except: ctx.client },
      );
  },
});
```

`payload({ ... })` 的寫法和 HTTP 的 `body()` / `query()` 一樣：可以是欄位表、`rule.object()`、單個標量規則，或 `schema(...)`。鏈式規則（可選、預設值、轉換）見 [通用鏈式](/zh-TW/validators/chain)。

確認 `src/ws.ts` 已掛 `channels('./src/channels')`，HTTP 入口已 `attach` 並啟動。瀏覽器先連上，再發合法訊息：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(
    JSON.stringify({
      event: 'chat.send',
      data: { roomId: 'lobby', text: 'hello' },
    }),
  );
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

這條聊天會推給已經 `join('lobby')` 的人。若你還沒寫進房事件，可以先在 `action` 裡臨時改成 `await ctx.send('chat.message', ...)`，只回給自己，確認校驗鏈路通了。進房寫法見 [事件路由](/zh-TW/websocket/channel)。

再故意發一條缺欄位的：

```typescript
socket.send(JSON.stringify({ event: 'chat.send', data: { text: 'hello' } }));
```

你在 `onmessage` 裡會收到類似 `{ event: 'error', data: { message: '...' } }`，`action` 不會跑。`text` 超過 2000 字時同樣進不了業務。

不要在 `action` 裡再手寫一遍 `if (typeof raw.text !== 'string')`。那樣和校驗文案、後面的 [AsyncAPI](/zh-TW/asyncapi/) 都會對不齊。

沒掛 `payload()` 時，`ctx.payload` 的型別是 `unknown`，執行時也可能根本沒賦值。臨時除錯可以讀 `ctx.rawPayload`（幀裡原始的 `data`）。正式介面請掛上 `payload()`。

## 校驗失敗時客戶端看到什麼

失敗幀固定是事件名 `error`，載荷裡有 `message`。前端可以統一監聽：

```typescript
socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  if (frame.event === 'error') { // [!code highlight]
    console.log('出錯了', frame.data.message);
    return;
  }
  console.log(frame);
};
```

連線會保持開啟，你可以改完欄位再發。濫用防護不一樣：封禁會在回推 `error` 之後把連線斷開，見 [濫用防護](/zh-TW/websocket/abuse)。

處理函式自己拋錯時，框架也會向當前連接回推 `error`。聯調時看到 `error`，先看是校驗失敗、未知事件，還是業務程式碼拋了異常。

## 多個事件共用一段欄位

比如每個事件都可能帶可選 `token`，可以掛在 `new Channel({ mount })` 上。單個事件再掛自己的 `payload()` 補業務欄位。型別上，後掛的同名欄位會蓋住前面的。

仍寫在 `src/channels/chat.channel.ts`。也可以按你的拆分保留兩個 Channel 檔案。

```typescript
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel({
  mount: [
    payload({
      token: rule.string().optional(),
    }),
  ],
});

channel.on('chat.send', { // [!code focus:12]
  mount: [
    payload({
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    ctx.payload.token; // string | undefined
    ctx.payload.text; // string
    await ctx.send('chat.echo', { text: ctx.payload.text });
  },
});
```

Channel 上的 `payload()` 會先跑。`token` 傳了但不是字串時，後面的事件 `payload()` 和 `action` 都不會執行。

瀏覽器可以這樣試：

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { token: 'abc', text: 'hello' },
  }),
);
```

做成了你會收到 `chat.echo`。

## 和文件的關係

生成 [AsyncAPI](/zh-TW/asyncapi/) 時，這裡的宣告會寫進入站 message。漏掛 `payload()`，文件裡這段是空的，執行時卻仍可用 `rawPayload` 把業務跑起來，聯調時很難發現契約缺了。改欄位時只改 `payload()` 這一處，校驗、型別和文件會一起變。

限流觸發、鑑權失敗等業務錯誤，習慣上也回推 `event: 'error'`，或你在 [emit](/zh-TW/websocket/emit) 裡宣告的專用事件。前端只監聽少數幾個出口，會簡單一些。

出站事件名和載荷怎麼宣告，見 [出站 emit](/zh-TW/websocket/emit)。要把這些宣告掃成文件，見 [生成 AsyncAPI](/zh-TW/asyncapi/)。
