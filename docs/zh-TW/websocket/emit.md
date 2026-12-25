---
outline: deep
---

# 出站 emit

HTTP 裡用 `response()` 宣告這個介面會返回什麼樣。WebSocket 裡對應的是 `emit()`：宣告處理這個入站事件時，你允許 `send` 出去的事件名，以及載荷長什麼樣。

執行時它幾乎什麼都不做，不會攔住你亂傳的物件。真正有用的是兩件事。TypeScript 會收窄 `ctx.send` / `ctx.room().send` / `ctx.all.send`，拼錯事件名、少傳欄位時編輯器會標紅。生成 [AsyncAPI](/zh-TW/asyncapi/) 時，出站 message 也從這裡來。

還沒寫過 `channel.on`、也沒掛過 `payload()` 的話，先看 [事件路由](/zh-TW/websocket/channel) 和 [入站 payload](/zh-TW/websocket/payload)。`emit` 從 `@aomex/websocket` 匯出，不用再裝新包。

## 給一條入站事件掛上出站契約

開啟 `src/channels/chat.channel.ts`。在 `chat.send` 旁邊掛兩個 `emit()`：房間訊息一條、傳送確認一條。不需要載荷時省略 `data`。`description` 只進文件，不影響執行。

```typescript
// src/channels/chat.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:25]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
    emit({
      event: 'chat.message',
      description: '房間內聊天訊息',
      data: {
        from: rule.string(),
        text: rule.string(),
      },
    }),
    emit({ event: 'chat.ack', description: '傳送確認' }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
    await ctx.send('chat.ack');
  },
});
```

可以掛很多個 `emit()`，契約會合併成一張表。同一個出站事件名重複宣告時，以後面的為準。文件生成也會按你寫下的宣告收集。

啟動服務後，瀏覽器這樣連。先確保自己已經進了 `lobby`（見 [事件路由](/zh-TW/websocket/channel)）。為了讓你自己也能看到 `chat.message`，下面的試法請暫時去掉 `action` 裡的 `{ except: ctx.client }`，或再開一個標籤頁進同一房間。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'room.join', data: { roomId: 'lobby' } }));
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

做成了你會看到 `chat.ack`。若房間裡還有別人，或你去掉了 `except`，還會看到 `chat.message`，裡面有 `from` 和 `text`。

掛上 `emit()` 之後，如果你寫成 `await ctx.send('chat.ackk')`，TypeScript 會報錯。這是在幫你對文件，執行時不會攔。

## data 省略、可選、必填寫法

三種常見寫法：

```typescript
emit({ event: 'chat.ack', description: '傳送確認' });

emit({
  event: 'chat.notice',
  data: {
    text: rule.string().optional(),
  },
});

emit({
  event: 'chat.message',
  data: {
    from: rule.string(),
    text: rule.string(),
  },
});
```

- 省略 `data`：這個出站事件不帶載荷，呼叫時寫成 `await ctx.send('chat.ack')`。
- 欄位全部可選：呼叫時可以不傳第二個引數。
- 有必填欄位：呼叫時必須把物件傳齊，少欄位會在編輯器裡報錯。

`data` 也可以是 `rule.object({ ... })` 或 `schema(...)`，和 `payload()` 同一套驗證器。欄位表和物件規則宣告的是同一份載荷：

```typescript
import { emit } from '@aomex/websocket';
import { rule } from '@aomex/common';

emit({
  event: 'chat.message',
  data: rule.object({ // [!code highlight]
    from: rule.string(),
    text: rule.string(),
  }),
});
```

少寫 `from` 或 `text` 時，編輯器仍會標紅。執行時依舊不檢查你傳給 `send` 的物件。

## 執行時不校驗出站物件

`emit()` 不會在執行時檢查你傳給 `send` 的物件對不對。型別靠 TypeScript，文件靠生成器讀取宣告。漏掛 `emit` 時，`send` 又變回事件名隨便寫，AsyncAPI 裡也看不到這條出站訊息。

所以即使掛了 `emit({ event: 'chat.message', data: { from: rule.string(), text: rule.string() } })`，你若用型別斷言強行 `send` 一個缺欄位的物件，客戶端仍可能收到不完整的資料。出站內容請在業務裡自己組好。

路由或 Console 裡寫的 `await ws.room(...).send('order.updated', order)` 不會自動套上某個 Channel 裡的 `emit` 型別。那是另一條呼叫面。想讓推送體和文件一致，按同一份欄位形狀組裝即可。若這條推送也要出現在 AsyncAPI 裡，需要在某個 Channel 的 `emit()` 中宣告同名出站事件，否則生成器掃不到。

## 出錯時的 error 幀要不要宣告

校驗失敗、限流、未知事件（開啟 `'error'` 模式時）都會回推 `event: 'error'`。這些幀不是你在 `action` 裡 `send` 出去的，不掛 `emit({ event: 'error' })` 服務照樣能跑。若你希望文件裡也寫明失敗時長什麼樣，可以自己加一條：

```typescript
emit({
  event: 'error',
  description: '校驗失敗或業務出錯',
  data: {
    message: rule.string(),
  },
});
```

前端仍然建議統一監聽 `error`，見 [入站 payload](/zh-TW/websocket/payload)。

契約寫全之後，可以用 [生成 AsyncAPI](/zh-TW/asyncapi/) 把 `payload` / `emit` 掃成文件，再用 [AsyncAPI UI](/zh-TW/asyncapi/asyncapi-ui) 在瀏覽器裡翻。
