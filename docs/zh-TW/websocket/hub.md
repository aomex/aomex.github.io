---
outline: deep
---

# 多機 Hub

Hub 記的是誰在哪個房間，以及廣播時怎麼送到這些人。預設的記憶體 Hub 只認識**當前這個 Node 程序**裡的連線。本地只開一份服務時，這樣完全夠用。

下面兩種情況必須換 Redis Hub：

- 線上跑了多個 Web 副本，使用者可能連到不同機器
- Console 或其它程序也要 `ws.room(...).send`，推給 Web 程序上還連著的瀏覽器

[Redis](https://redis.io/docs/latest/) 是常用的記憶體資料庫。這裡用到的是它的 [釋出 / 訂閱](https://redis.io/docs/latest/develop/pubsub/)：一臺機器把「請推這個房間」發出去，其它機器收到後再推給自己這邊的連線。aomex 的 Redis Hub 用 [ioredis](https://github.com/redis/ioredis) 連 Redis。

傳輸層（標準 WebSocket 或 Socket.IO）和 Hub 分開配。換客戶端協議不必換 Hub。上多機只換 Hub。

單機先按 [應用入口](/zh-TW/websocket/) 把 WebSocket 跑通。跨程序推送時，本機或伺服器上要有一份可訪問的 Redis。還沒裝的話，可用 Docker 先起一個（需已安裝 [Docker](https://docs.docker.com/)）：

```bash
docker run --name aomex-redis -p 6379:6379 -d redis:7
```

看到容器在跑之後，本機 `127.0.0.1:6379` 即可給下面的示例用。生產環境請改用你自己的 Redis 地址、密碼和庫號，不要把開發用的無密碼例項暴露到公網。

推送仍然是盡力送達。Redis 顯示釋出成功，不等於每一臺機器都已經推完，更不等於瀏覽器已經顯示。重要狀態請落庫，客戶端用 HTTP 補齊。

## 單機繼續用記憶體 Hub

不傳 `hub` 時自動用記憶體實現。單機、本機聯調保持 `src/ws.ts` 不寫 `hub` 即可。

限制要記牢：程序 A 裡 `room().send`，打不進程序 B 上的連線。Web 和 Console 若是兩個程序，Console 裡怎麼 send，瀏覽器也收不到。

若你明確要改本機一次扇出多少條連線，可以手動傳入記憶體 Hub。一般不用動：

```typescript
import { MemoryHub, WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  hub: new MemoryHub({ fanoutBatchSize: 256 }), // [!code highlight]
  mount: [channels('./src/channels')],
});
```

`fanoutBatchSize` 預設 `256`。房間裡人特別多時，框架會分批往本機連線寫，避免一次佔滿。數字越大，單批推得越多。沒有測量資料時保持預設。

## 上多機：換成 RedisHub

安裝：

```bash
pnpm add @aomex/websocket-redis-hub
```

每臺機器仍在本地維護「本機有哪些連線、各自在哪些房間」。跨機器的廣播走 Redis。某個房間在本機已經沒人了，就會停止接收這個房間的跨機訊息，避免空訂。

開啟 `src/ws.ts`，傳入 `hub`：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { RedisHub } from '@aomex/websocket-redis-hub';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  hub: new RedisHub({ // [!code focus:8]
    host: '127.0.0.1',
    port: 6379,
    password: process.env.REDIS_PASSWORD,
    db: 2,
    channel: 'aomex:websocket:hub',
    fanoutBatchSize: 512,
  }),
  mount: [channels('./src/channels')],
});
```

`host` / `port` / `password` / `db` 和平時配 ioredis 一樣，完整選項見 [ioredis RedisOptions](https://github.com/redis/ioredis/blob/main/API.md)。本地 Redis 沒設密碼時，刪掉 `password` 這一行。

`channel` 是釋出訂閱的頻道**字首**，預設 `aomex:websocket:hub`。多個專案共用一個 Redis 時，務必改成互不衝突的名字，否則兩個專案的廣播會串臺。實際頻道是 `{字首}:a`（發給所有人）和 `{字首}:r:{房間名}`（發給某一個房間）。

所有要互通的程序（各個 Web 副本、要推送的 Console）必須用同一個 Redis、同一個 `channel` 字首。有一臺寫錯字首，那一臺就收不到別人的廣播。

`fanoutBatchSize` 含義與記憶體 Hub 相同，預設 `256`。上面示例寫成 `512` 只是演示可以改，不是必須。

用了 Socket.IO 傳輸，也不要再掛 Socket.IO 官方的 Redis adapter。房間和廣播只認 aomex 的 `hub`，疊兩套等於埋雷。

構造 `new RedisHub(...)` 時還不會立刻連上 Redis。第一次有人連上 WebSocket，或你第一次 `room().send` 時，才會去連。Redis 沒起來時，握手或推送會失敗，日誌裡能看到傳輸或 Hub 初始化相關錯誤。

改完 `src/ws.ts` 後重啟 HTTP 入口。瀏覽器仍按原來的地址連線。單機時，進房、聊天應和換 Hub 之前一樣能用。差別要等到第二個程序來推送時才看得出來。

## 用兩個程序確認跨機推送

單機開發時，你可以開兩個終端模擬「Web」和「另一個推送程序」。兩邊的 `src/ws.ts` 必須是同一套 Redis 配置。

1. 終端 A：照常啟動 HTTP 入口（已 `attach`）。
2. 瀏覽器連上，並 `join` 到某個房間，例如 `lobby`。
3. 終端 B：不要再 `attach`、不要再 `listen` 同一個埠。用一小段指令碼只負責 import 並推送。

先確保 Channel 裡已經有人能進 `lobby`。然後在專案根目錄建臨時檔案 `scripts/push-lobby.ts`：

```typescript
// scripts/push-lobby.ts
import { ws } from '../src/ws';

await ws.room('lobby').send('system.notice', { text: '來自另一個程序' });
```

在專案根目錄執行：

```bash
node --import tsx/esm scripts/push-lobby.ts
```

Console 正式寫法見下一節。這裡只是讓你看見：第二個程序沒有瀏覽器連線，但只要 Redis 和字首一致，終端 A 上的瀏覽器仍能收到 `system.notice`。

若瀏覽器沒反應，按這個順序查：

| 現象 | 先看什麼 |
| --- | --- |
| 第二個程序一推就報連不上 Redis | Redis 沒啟動，或 host / port / 密碼不對 |
| 第二個程序不報錯，瀏覽器沒訊息 | 瀏覽器沒 `join` 那個房間，或兩邊 `channel` 字首不一致 |
| 單機聊天正常，一換 Redis 就全掛 | Redis 地址錯了，或防火牆攔了 6379 |

當時不線上的客戶端收不到。下次開啟頁面用 HTTP 把狀態拉齊即可。

## Console 跨程序推一把

套路和入口篇一樣：`ws` 單獨檔案匯出。Web 程序負責 `attach`。Console **只 import，絕不 attach**。兩邊構造時都傳入同一套 `RedisHub` 配置，通常就是同一份 `src/ws.ts`。

在 Console 指令的 `action` 裡：

```typescript
// 例如 src/commanders/notify.cmd.ts
import { ws } from '@/ws';

await ws.room('lobby').send('system.notice', { text: '今晚 23:00 維護' });
await ws.all.send('system.notice', { text: '今晚 23:00 維護' });
```

傳送前會等到 Hub 就緒。Console 入口怎麼寫指令，見 [Console 應用入口](/zh-TW/console/) 和 [自定義指令](/zh-TW/console/commander)。

不要在 `src/cli.ts` 或指令檔案頂層呼叫 `ws.attach(...)`。Console 程序沒有那份給瀏覽器用的 HTTP Server，attach 了也對不上。

## 本機快照裡多出來的數字

換成 Redis Hub 之後，`await ws.stats()` 的 `subscribedRooms` 不再恆為 `0`，而是本機當前正在接收的房間頻道數。`onMetric` 裡也可能出現 `publish`、`subscribe`、`unsubscribe`。這些都是本機視角，不是把叢集所有機器加總。

## 多程序怎麼起

多副本、PM2、`clusterListen` 怎麼選，見 [多程序與擴容](/zh-TW/advanced/cluster)。無論用哪一種，只要出現「推送程序」和「握著瀏覽器連線的程序」不是同一個，就要上 Redis Hub。

attach 和推送寫法仍以 [應用入口](/zh-TW/websocket/) 為準。協議怎麼連，見 [傳輸層](/zh-TW/websocket/transport)。
