---
outline: deep
---

# 服務端推送 SSE

[SSE](https://developer.mozilla.org/zh-CN/docs/Web/API/Server-sent_events)（Server-Sent Events，伺服器推送事件）是一種 HTTP 介面：連線建立之後，**伺服器可以持續往瀏覽器推訊息**，瀏覽器不用反覆來問。網頁裡用 `EventSource` 來聽。適合通知、進度條、行情重新整理。若雙方都要頻繁互發、訊息種類很雜，再考慮 [WebSocket](/zh-TW/websocket/)。

在 aomex 裡，你在路由的 action 裡呼叫 `ctx.sse()` 開啟這條流，再用 `send` 或 `stream` 往外推事件。`ctx.sse` 是 Web 上下文自帶的方法，不必另裝包。服務還沒起來時，先看 [Web 應用入口](/zh-TW/web/) 和 [介面路由](/zh-TW/web/router)。瀏覽器裡的 `EventSource` **只能發 GET**。需要跨域時配好 [CORS](/zh-TW/web/middleware/cors)。壓縮中介軟體一般會跳過事件流，見 [響應壓縮](/zh-TW/web/middleware/compress)。

SSE 會佔住整條響應。開啟之後，不要在同一條路由末尾再 `ctx.send` 一份 JSON。開啟時必須**還沒開始往客戶端寫響應**，否則會報錯。開啟後狀態碼是 **200**，`Content-Type` 是 `text/event-stream`。

## 先推兩條固定事件

新建 `src/routers/events.router.ts`：

```typescript
// src/routers/events.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/events', { // [!code focus:8]
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 });
    sse.send({ event: 'ready', data: { ok: true } });
    sse.send({ event: 'tick', data: { n: 1 } });
    sse.close();
  },
});
```

`ctx.sse()` 與 `ctx.response.sse()` 是同一個方法。`retry: 3_000` 告訴瀏覽器：斷線後隔 3000 毫秒再連。`data` 若是物件，會自動變成 JSON 文本。

啟動後：

```bash
curl -N http://localhost:3000/events
```

`-N` 表示不要緩衝，方便立刻看到推送。你應陸續看到類似：

```
retry: 3000

event: ready
data: {"ok":true}

event: tick
data: {"n":1}
```

也可以在瀏覽器控制台執行 `new EventSource('/events')`（頁面需與 API 同域，或已配 CORS）。

連線已經關掉或寫不進去時，`send` 會直接忽略，**不保證對方一定收到**。重要資料仍應落庫，客戶端重連後再用普通 HTTP 補狀態。

## 心跳和重連間隔

`ctx.sse({ ... })` 裡可以寫：

| 選項 | 做什麼 | 預設 | 什麼時候改 |
| --- | --- | --- | --- |
| `heartbeat` | 每隔多少毫秒發一行註釋，避免中間的代理把空閒連線掐掉。單位毫秒 | `15000`（15 秒） | 生產經 Nginx / CDN 時保持開啟；本地只想看業務事件、嫌日誌吵，可關掉 |
| `retry` | 寫在流開頭，建議客戶端斷線後隔多少毫秒重連。單位毫秒 | 不寫則不發這一欄位 | 通知類長連線常見 `3000` |

關掉心跳：傳 `heartbeat: false` 或 `0`。

```typescript
const sse = ctx.sse({
  heartbeat: 10_000,
  retry: 3_000,
});
```

::: warning
長連線經過 Nginx 等反代時，框架會帶上關閉代理緩衝的頭，但心跳間隔和反代自己的超時仍要對一下，否則連線容易被當成空閒而斷開。
:::

## 一條事件裡的欄位

每次 `send` 可以帶這些欄位：

| 欄位 | 做什麼 |
| --- | --- |
| `data` | 載荷。字串原樣傳送；物件會先變成 JSON。可以不寫 |
| `event` | 事件名。不寫時，瀏覽器走預設的 `message` 事件 |
| `id` | 事件編號。瀏覽器會記住最後一次 id，重連時帶回來，方便你從下一條續推 |
| `retry` | 只改這一條之後的重連間隔（毫秒） |

多種事件同時存在時（例如 `job` / `progress` / `ready`），前端按事件名分別監聽。

```typescript
sse.send({ data: { hello: 'world' } });
sse.send({ event: 'ready' });
sse.send({
  id: '42', // [!code highlight]
  event: 'job',
  retry: 5_000,
  data: { step: 1 },
});
```

要做斷線續傳，就給事件帶上穩定的 `id`。否則重連時對不上，只能從頭推。

## 跟著資料來源推，斷開就停

更常見的寫法是 `stream`：你提供一個非同步函式，框架把 `emit`（用來推一條）和 `signal`（連線斷開時會被標記為取消）交給你。函式結束或客戶端斷開後，會自動關掉這條 SSE。優先用它，少手寫一堆定時器和 close。

`sse.lastEventId` 來自瀏覽器重連時帶回的編號；第一次連線、或你從未給事件寫過 `id` 時，它是 `undefined`。`sse.onClose` 登記連線關閉時要做的清理；若登記時連線已經關了，回撥會馬上執行。任務推完也可以主動 `sse.close()`（`stream` 結束時會自動關）。

`sse.signal` 與 `stream` 的第二個引數是同一個取消訊號，可傳給訂閱、佇列監聽，這樣客戶端一走，上游讀取也會停。

把路由改成持續推送（`watchTicks` 換成你自己的資料來源；下面用定時器模擬）：

```typescript
// src/routers/events.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/events', {
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000, heartbeat: 10_000 });
    await sse.stream(async (emit, signal) => { // [!code focus:15]
      let n = Number(sse.lastEventId ?? '0');
      const timer = setInterval(() => {
        n += 1;
        emit({ id: String(n), event: 'tick', data: { n } });
      }, 1000);
      sse.onClose(() => {
        clearInterval(timer);
      });
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => {
          resolve();
        });
      });
    });
  },
});
```

```bash
curl -N http://localhost:3000/events
```

你會大約每秒看到一條 `tick`。Ctrl+C 斷開 curl 後，伺服器上的定時器應被清掉（程序不應因為這條連線一直忙著推）。帶上上次的編號重連：

```bash
curl -N -H 'Last-Event-ID: 5' http://localhost:3000/events
```

下一條應從 `6` 開始（上面的示例用 `lastEventId` 當作起點）。

## 用 response() 收窄事件形狀

掛上 `response({ contentType: 'sse', ... })` 有兩件事：OpenAPI 知道這是事件流；若再寫 `content`，則按「事件名 → data 規則」收窄 `ctx.sse().send`。簡寫 `'sse'` 和完整的 `'text/event-stream'` 都可以。SSE 只允許 `statusCode: 200`（瀏覽器的 EventSource 遇到非 200 會斷開）。普通 JSON 響應怎麼宣告，見 [約束響應](/zh-TW/web/response)。

這隻約束型別和文件，**不能代替** action 裡的 `ctx.sse()`。真正往連線上寫事件，仍要你自己 `send` / `stream`。

`content` 必須是**非空物件**。不要傳陣列，也不要傳 `{}`。若暫時不約束每條事件的形狀，就省略 `content`。鍵名 `message` 表示「預設事件」：傳送時可以不寫 `event`，或顯式寫 `event: 'message'`。

```typescript
// src/routers/events.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/events', { // [!code focus:25]
  mount: [
    response({
      statusCode: 200,
      contentType: 'sse',
      content: {
        ready: {
          ok: rule.boolean(),
          message: rule.string().optional(),
        },
        tick: rule.object({ n: rule.number() }),
        message: rule.string(),
      },
      description: 'SSE 事件流',
    }),
    response({ statusCode: 403 }),
  ],
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 });
    sse.send({ event: 'ready', data: { ok: true } });
    sse.send({ event: 'tick', data: { n: 1 } });
    sse.send({ data: 'plain' });
    sse.close();
  },
});
```

```bash
curl -N -i http://localhost:3000/events
```

應看到 `Content-Type: text/event-stream`，以及 `ready` / `tick` 事件。

掛上事件表之後：`send({ event: 'tick', data: { n: 1, x: 1 } })` 會在型別上報錯（多了欄位）；`tick` 不能省略 `event`。`message` 那一條可以寫成 `send({ data: 'plain' })`。

同一路由還可以再掛 403 等錯誤宣告。這時型別上是「可以開 SSE」加上「可以 throw」，不再提供普通的 `ctx.send` JSON。失敗應發生在呼叫 `ctx.sse()` **之前**（例如先鑑權），否則流已經開啟，就不能再改成 JSON 錯誤體。

OpenAPI 會把事件表寫進 `text/event-stream`。全站若開了 [響應體套殼](/zh-TW/web/envelope)，SSE 不會被套成 JSON。
