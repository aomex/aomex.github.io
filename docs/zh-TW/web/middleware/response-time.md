---
outline: deep
---

# 響應時間

排查「這個介面是不是慢了」時，最省事的辦法是看**這一次響應自己帶了什麼**。`@aomex/response-time` 的 `responseTime()` 會在每個 HTTP 響應頭裡寫入服務端處理耗時，頭名字是 `X-Response-Time`，值類似 `12.345ms`。瀏覽器 Network 面板、閘道器、介面測試都可以直接讀這個頭。

它沒有配置項：要這個頭就掛上，不要就不掛。它**不寫日誌檔案**。要把耗時收進日誌平臺、按路由做告警，用 [HTTP 訪問日誌](/zh-TW/web/middleware/access-log) 裡的 `duration`。頭給正在看這一次請求的人，日誌給事後聚合。已經有能跑的 [Web 應用](/zh-TW/web/)。中介軟體掛在 `src/web.ts` 的 `mount` 數組裡，越靠前越先接到請求，不熟先看 [中介軟體](/zh-TW/core/middleware)。

在專案根目錄執行：

```bash
pnpm add @aomex/response-time
```

## 掛上就能在 curl 裡看到耗時

`responseTime()` 沒有選項，呼叫時不要傳物件。把它放在 `routers` 前面，並靠近訪問日誌：這樣成功和失敗的響應都能帶上頭。若還沒裝訪問日誌，可以先只掛 `responseTime()` 和 `routers`。

```typescript
// src/web.ts
import { responseTime } from '@aomex/response-time';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    responseTime(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

若你已經按 [HTTP 訪問日誌](/zh-TW/web/middleware/access-log) 掛了 `httpAccessLog()`，把耗時頭放在它旁邊即可：

```typescript
import { httpAccessLog } from '@aomex/access-log';
import { responseTime } from '@aomex/response-time';

mount: [ // [!code focus:5]
  responseTime(),
  httpAccessLog(),
  routers('./src/routers'),
],
```

在專案根目錄執行 `pnpm start`，然後：

```bash
curl -i http://localhost:3000/users
```

成功時響應頭裡有一行（大小寫不敏感，數字每次不同）：

```http
X-Response-Time: 3.421ms
```

瀏覽器開啟同一地址，在 Network 裡點這條請求，響應頭裡也能看到。故意請求會 400 的介面，這個頭仍應出現。業務 action 裡不用、也不要手寫這個頭。

`responseTime()` 不往 `ctx` 上加欄位。

掛到 `routers` **後面**時，路由已經把響應送出，頭補不上，`curl -i` 裡看不到 `X-Response-Time`。

## 這個數字量的是哪一段

`X-Response-Time` 量的是：**請求進入這個中介軟體之後，到框架準備把響應交出去**這一段。它方便對比「改路由前後，同一次呼叫在 Node 裡花了多久」。

它**不是**使用者從點選到看見頁面的總時間。前面還有 DNS、TLS、閘道器排隊、下載 body。頭裡是 `5ms`、使用者卻等了 2 秒時，慢的地方可能根本不在這個 Node 程序裡。整條鏈路用 [鏈路追蹤](/zh-TW/core/async-trace)。

對外 API 若不想讓呼叫方看到服務端耗時，可以在 Nginx / 閘道器剝掉 `X-Response-Time`。內網或自己的前端一般可以留著。只開頭、不落盤時，高峰期排障仍然要靠訪問日誌或閘道器日誌裡的耗時，因為你沒法把每一次的響應頭都存下來。

| 你看到的 | 給誰用 | 沒有它會怎樣 |
| --- | --- | --- |
| 響應頭 `X-Response-Time` | 瀏覽器、閘道器、測試斷言 | 只能靠日誌或自己掐表 |
| 訪問日誌裡的耗時 | 日誌平臺、按路由聚合 | 見 [HTTP 訪問日誌](/zh-TW/web/middleware/access-log) |

生產常與 `httpAccessLog()` 一起開；訪問日誌仍優先看閘道器。本地只盯終端日誌時，可以只留訪問日誌；要在 Network 裡對耗時再掛本中介軟體。

沒有「閾值」「取樣率」這類選項。想按慢請求打額外追蹤，用鏈路追蹤或自己的中介軟體。
