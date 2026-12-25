---
outline: deep
---

# Kafka

[Apache Kafka](https://kafka.apache.org/documentation/) 是一套**訊息佇列**：一個程序把「訂單已建立」這類事件寫進某個**主題（topic）**，另一個程序按自己的節奏讀出來處理。兩邊不用互相等待 HTTP 返回。適合下單後非同步入賬、發通知、削峰。本機沒有 Kafka 時，先按官方 [Quickstart](https://kafka.apache.org/documentation/#quickstart) 起一個 broker（監聽地址常見是 `127.0.0.1:9092`）。

你接下來會把「下單成功 → 發出去 → 賬單程序收下來處理」整條鏈跑通。主題用一份契約兩邊共用；Web 程序只負責 `produce`，Console 指令裡再 `consume`。只跑 Web、只發訊息的程序不會進消費組。專案需要已經用 [快速安裝](/zh-TW/starting/installation) 拉起來，並且有 [日誌](/zh-TW/core/logger)（`src/services/logger.service.ts`）和 [服務層](/zh-TW/core/service)（`src/services/index.ts`）。生產環境一般預先建好主題；本地想省事可在後面開啟 `allowAutoTopicCreation`。

## 安裝

在專案根目錄執行。`@aomex/kafka` 的 peer 是 `@aomex/common` 和 `@aomex/logger`：

```bash
pnpm add @aomex/kafka @aomex/common @aomex/logger
```

## 先掛上 Kafka 服務

用 `createKafkaService` 生成一個零參類，交給 `combineServices`。必填三項：

- `brokers`：broker 地址列表，至少一項，不能是空字串
- `clientId`：任意非空字串，會出現在 broker 日誌和監控裡，用來認是哪個應用
- `logger`：和 WebApp / ConsoleApp **同一份**，從 `@/services/logger.service` 匯入。消費時的 `ctx.logger` 就是它；客戶端自己的警告也會寫進這份日誌

**新建** `src/services/kafka.service.ts`：

```typescript
// src/services/kafka.service.ts
import { createKafkaService } from '@aomex/kafka';
import { logger } from '@/services/logger.service';

export default createKafkaService({ // [!code focus:5]
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
});
```

開啟 `src/services/index.ts`，把 kafka 加進袋。寫成 `() => import(...)` 是懶載入：第一次 `await services.kafka` 才裝進記憶體、跑初始化：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  kafka: () => import('./kafka.service.js'), // [!code highlight]
});
```

`brokers` 寫成 `[]`、或 Kafka 沒起來時，第一次發訊息會失敗。`clientId` 寫成 `''` 會在建立服務時直接拋錯。

## 再定主題契約

服務有了，還差一份生產和消費共用的欄位表——否則一邊發了 `amount`、另一邊當字串讀就會亂。每個主題一個檔案，放在 `src/topics/`，檔名以 `.topic.ts` 結尾。校驗規則怎麼寫見 [驗證器](/zh-TW/validators/)。

**新建** `src/topics/order-created.topic.ts`：

```typescript
// src/topics/order-created.topic.ts
import { rule } from '@aomex/common';
import { defineKafkaTopic } from '@aomex/kafka';

export const orderCreatedTopic = defineKafkaTopic('order.created', { // [!code focus:4]
  orderId: rule.string(),
  amount: rule.number(),
});
```

主題名只含字母、數字、`.`、`_`、`-`，最長 249 字元，不能是 `.` / `..`。訊息體預設按 JSON 走，規則裡不要塞 `Date`、`bigint`、`Buffer` 這類還原不回來的型別——型別上會直接攔住。不要 `new KafkaTopic`，一律用 `defineKafkaTopic`。

## 在接口裡發出去

下單成功後呼叫 `services.kafka.produce`。`value` 必須對得上主題規則，寫錯欄位 TypeScript 會報。返回值是 broker 回執列表：每條有 `topic`、`partitionId`、`offset`（字串；`acks` 為 `0` 或 broker 沒返回時為 `null`）。

**新建** `src/routers/order.router.ts`（沒有 `src/routers` 就先建目錄）。body 校驗見 [請求體](/zh-TW/web/body)：

```typescript
// src/routers/order.router.ts
import { Router, body } from '@aomex/web';
import { rule } from '@aomex/common';
import { services } from '@/services';
import { orderCreatedTopic } from '@/topics/order-created.topic';

export const router = new Router();

router.post('/orders', {
  mount: [
    body({
      orderId: rule.string(),
      amount: rule.number(),
    }),
  ],
  action: async (ctx) => {
    const { orderId, amount } = ctx.body; // [!code focus:9]
    await services.kafka.produce({
      topic: orderCreatedTopic,
      value: {
        orderId,
        amount,
      },
      partitionKey: orderId,
    });
    ctx.send({ ok: true });
  },
});
```

`partitionKey` 可選：相同鍵進同一分割槽，同訂單的訊息就能保序。不傳則由客戶端自己分配分割槽。

若你已經明確知道要寫進哪個分割槽，傳 `partitionId`。和 `partitionKey` 同時傳時，以 `partitionId` 為準：

```typescript
await services.kafka.produce({
  topic: orderCreatedTopic,
  value: { orderId, amount },
  partitionId: 0, // [!code highlight]
});
```

### 帶上訊息頭

追蹤 ID、報文版本這類後設資料不要塞進業務 JSON，用 `headers`（字串鍵值對）單獨帶；消費側讀 `ctx.meta.headers`。header 也計入後面的 `maxMessageBytes`。同一鍵若有多個值，消費側只保留最後一個。

```typescript
await services.kafka.produce({
  topic: orderCreatedTopic,
  value: { orderId, amount },
  partitionKey: orderId,
  headers: {
    'trace-id': ctx.request.headers['x-request-id'] ?? crypto.randomUUID(),
    'schema-version': '1',
  },
});
```

### 一次發多條

同一請求裡要落多條訊息時，用 `produceMany` 一次提交（按主題分組）。傳空陣列會直接返回空列表。回執順序與 broker 響應一致，不保證與入參下標對齊。

```typescript
await services.kafka.produceMany([
  {
    topic: orderCreatedTopic,
    value: { orderId: 'a1', amount: 99 },
    partitionKey: 'a1',
  },
  {
    topic: orderCreatedTopic,
    value: { orderId: 'b2', amount: 120 },
    partitionKey: 'b2',
    headers: { 'batch-id': '2024-12-01' },
  },
]);
```

先起 Web：

```bash
pnpm start
```

再打一槍（把埠換成你的 `PORT`）：

```bash
curl -X POST http://localhost:3000/orders \
  -H 'content-type: application/json' \
  -d '{"orderId":"a1","amount":99}'
```

成功時響應類似 `{ "ok": true }`。這一步只驗證能發出去。還沒有消費者時，訊息會停在主題裡等你下一步。Kafka 沒起來時，這個請求會失敗。

## 登記怎麼處理

消費寫法對齊路由：先 `new KafkaConsumer({ groupId })`，再 `on(主題, { action })`。建議放在 `src/consumers/`，主題從上面的 `.topic.ts` 引入。

**新建** `src/consumers/order-created.consumer.ts`：

```typescript
// src/consumers/order-created.consumer.ts
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' }); // [!code focus:6]
consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`入賬 ${ctx.value.orderId} ${ctx.value.amount}`);
  },
});
```

`groupId` 不能是空字串。相同 `groupId` 的消費者共同分攤分割槽。`action` 裡的 `ctx.value` 已經按主題規則校驗過；校驗失敗不會提交偏移量。`ctx.logger` 就是你傳給 `createKafkaService` 的那份。

`ctx.meta` 彙總這條訊息的位置和後設資料：

- `topic`：主題名
- `partitionId`：分割槽編號
- `offset`：該分割槽內的訊息位置（字串，避免大整數精度丟失）
- `timestamp`：broker 提供的毫秒時間戳（字串）
- `partitionKey`：傳送時使用的分割槽鍵（未設定時為 `null`）
- `headers`：訊息頭（沒有時為空物件）

要讀取傳送方附帶的追蹤 ID，可訪問 `ctx.meta.headers['trace-id']`。

`ctx.recordKey` 是 `ctx` 頂層的穩定記錄標識，格式為 `groupId:topic:partitionId:offset`，例如 `billing:order.created:0:9`。其中 groupId、topic 和 offset 會進行 URL 編碼，包含冒號等特殊字元時仍能區分各段。同一消費組重試處理同一條記錄時，這個值保持不變，可用於日誌關聯或冪等去重。它不是業務單號，也不是 `partitionKey`；不同消費組會得到不同的 `recordKey`。

同一個例項裡主題名不能重複。某個環境暫時不收這個主題時，給 `on` 加上 `disabled: true`，該主題不會登記進消費組：

```typescript
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';
import { orderShippedTopic } from '@/topics/order-shipped.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' });

consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`入賬 ${ctx.value.orderId}`);
  },
});

consumer.on(orderShippedTopic, {
  disabled: process.env.NODE_ENV === 'test', // [!code highlight]
  action: async (ctx) => {
    ctx.logger.info(`發貨 ${ctx.value.orderId}`);
  },
});
```

單條主題自己的中介軟體寫在這次 `on` 的 `mount` 裡，寫法與下面「多主題共用一段邏輯」相同，只是作用範圍更小。

`consume` 會一直跑到程序關停或處理失敗，不要寫進 HTTP 的 action——請求會掛死。下一步把它放進 Console 指令。

## 用 Console 指令跑起來

建一條指令，把消費者目錄交給 `consume`。目錄裡匯出的 `KafkaConsumer` 會自動合併；同一次 `consume` 裡的例項必須是同一個 `groupId`。指令怎麼寫見 [指令路由](/zh-TW/console/commander)。

**新建** `src/commanders/kafka.cmd.ts`：

```typescript
// src/commanders/kafka.cmd.ts
import { Commander } from '@aomex/console';
import { services } from '@/services';

export const commander = new Commander({ prefix: 'kafka:' });

commander.create('consume', { // [!code focus:6]
  docs: { summary: '啟動 Kafka 消費組' },
  action: async () => {
    await services.kafka.consume('./src/consumers');
  },
});
```

確認 ConsoleApp 的 mount 裡已有 `commanders('./src/commanders')`（腳手架一般已掛好），然後在專案根目錄：

```bash
pnpm aomex kafka:consume
```

另開終端再 `POST /orders`，你會看到賬單程序打出「入賬 …」。處理函式正常返回後才提交下一條偏移量（至少一次：崩潰後可能再收到同一條，處理邏輯請做成可重入）。`action` 拋錯則不提交，`consume` 的 Promise 會拒絕——這時應按失敗退出，修好再啟，避免悄悄丟位移。

目錄裡一個處理器都沒有時，`consume` 會馬上返回，不會進消費組。

沒有已提交位點時，預設從**最新**開始讀（只收啟動之後的新訊息）。要補歷史再改成：

```typescript
await services.kafka.consume('./src/consumers', { fromBeginning: true });
```

已有提交位點時仍從提交處繼續，不受 `fromBeginning` 影響。也可以傳入單個 `KafkaConsumer` 或例項陣列，不必一定走目錄掃描——數組裡每個例項必須是同一個 `groupId`：

```typescript
import { Commander } from '@aomex/console';
import { services } from '@/services';
import { consumer as billingConsumer } from '@/consumers/order-created.consumer';
import { consumer as notifyConsumer } from '@/consumers/notify.consumer';

export const commander = new Commander({ prefix: 'kafka:' });

commander.create('consume-inline', {
  action: async () => {
    await services.kafka.consume([billingConsumer, notifyConsumer]); // [!code highlight]
  },
});
```

到這裡，最小可用鏈路已經通了。下面是你真用到時再補的幾塊。

## 多主題共用一段邏輯

多條主題都要先打追蹤、再進業務時，用 `middleware.kafka`（或 `middleware.mixin`）。`createKafkaService`、`KafkaConsumer`、單主題 `on` 的 `mount` 只認這兩種，不能塞 Web / Console 中介軟體。執行順序：服務級 → 消費組級 → 主題級。中介軟體寫法見 [中介軟體](/zh-TW/core/middleware)。

```typescript
import { middleware } from '@aomex/common';
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';

const withTrace = middleware.kafka<{ traceId: string }>(async (ctx, next) => { // [!code focus:4]
  ctx.traceId = ctx.meta.headers['trace-id'] ?? crypto.randomUUID();
  await next();
});

export const consumer = new KafkaConsumer({
  groupId: 'billing',
  mount: [withTrace],
});

consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`${ctx.traceId} ${ctx.value.orderId}`);
  },
});
```

記得 `await next()`，否則 `action` 跑不到。同一例項不能並行開兩路 `consume`；要第二個消費組就再 `createKafkaService` 一次，並換一個 `clientId` 方便在 broker 日誌裡區分。

服務級中介軟體寫在 `createKafkaService` 的 `mount` 裡，對該服務下所有消費生效：

```typescript
import { createKafkaService } from '@aomex/kafka';
import { middleware } from '@aomex/common';
import { logger } from '@/services/logger.service';

const withTrace = middleware.kafka<{ traceId: string }>(async (ctx, next) => {
  ctx.traceId = ctx.meta.headers['trace-id'] ?? crypto.randomUUID();
  await next();
});

export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  mount: [withTrace], // [!code highlight]
});
```

## 連生產叢集

本地明文 broker 夠用就不用改。[TLS](https://kafka.apache.org/documentation/#security) 給連線加密；[SASL](https://kafka.apache.org/documentation/#security_sasl) 是 Kafka 的賬號認證（使用者名稱密碼或令牌）。證書、私鑰只接受 PEM 字串、Buffer 或它們的陣列。`aws` 機制當前不支援，傳入會在連線前拋錯。

只開 TLS、仍用系統預設信任鏈：

```typescript
import { createKafkaService } from '@aomex/kafka';
import { logger } from '@/services/logger.service';

export default createKafkaService({
  brokers: ['kafka.example.com:9093'],
  clientId: 'shop',
  logger,
  ssl: true, // [!code highlight]
});
```

自簽證書時傳物件，帶上 CA：

```typescript
import { readFileSync } from 'node:fs';
import { createKafkaService } from '@aomex/kafka';
import { logger } from '@/services/logger.service';

export default createKafkaService({
  brokers: ['kafka.example.com:9093'],
  clientId: 'shop',
  logger,
  ssl: {
    ca: [readFileSync('./certs/ca.pem', 'utf8')], // [!code focus:2]
    rejectUnauthorized: true,
  },
});
```

使用者名稱密碼用 `plain` 或 `scram-sha-256` / `scram-sha-512`。生產叢集常見 `scram-sha-512`：

```typescript
import { createKafkaService } from '@aomex/kafka';
import { logger } from '@/services/logger.service';

export default createKafkaService({
  brokers: ['kafka.example.com:9093'],
  clientId: 'shop',
  logger,
  ssl: true,
  sasl: { // [!code focus:4]
    mechanism: 'scram-sha-512',
    username: process.env['KAFKA_USER']!,
    password: process.env['KAFKA_PASSWORD']!,
  },
});
```

用 OAuth 令牌時走 `oauthbearer`，你提供一個返回 `{ value }` 的函式：

```typescript
sasl: {
  mechanism: 'oauthbearer',
  oauthBearerProvider: async () => {
    return { value: await fetchKafkaAccessToken() };
  },
},
```

賬號密碼、證書路徑從環境變數讀，見 [環境變數](/zh-TW/core/env)。

連線超時、單次請求超時不設則沿用客戶端預設。網路很慢或跨機房時再加大。單位是毫秒或可讀時長：

```typescript
import { createKafkaService } from '@aomex/kafka';
import { logger } from '@/services/logger.service';

export default createKafkaService({
  brokers: ['kafka.example.com:9093'],
  clientId: 'shop',
  logger,
  connectionTimeout: '10s', // [!code highlight]
  requestTimeout: '30s',
});
```

## 主題自動建立、會話、體積、確認級別

這些選項都寫在 `createKafkaService` 工廠裡，和 `brokers` / `clientId` / `logger` 同級。

本地圖省事、允許 broker 在第一次讀寫時自動建主題：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  allowAutoTopicCreation: true, // [!code highlight]
});
```

預設 `false`。生產請預先建好主題，避免應用賬號擁有建主題許可權。

消費組會話超時預設 `'30s'`。超時內沒心跳，broker 會認為這個消費者掉線並重新分配分割槽。處理一條訊息可能較久時，把會話超時加大，並保證心跳間隔小於會話超時：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  sessionTimeout: '45s', // [!code highlight]
  heartbeatInterval: '10s',
});
```

`heartbeatInterval` 不設時取 `min(3s, sessionTimeout / 3)`。設成小於等於 `0` 時，本庫不再按間隔主動心跳；客戶端自己的會話心跳仍會繼續。心跳間隔大於等於會話超時，建立服務時會拋錯。

單條訊息（值 + 分割槽鍵 + header）預設上限 1 MiB（`1_048_576` 位元組）。超限傳送和消費都會拒絕。業務報文更大時再調：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  maxMessageBytes: 2 * 1024 * 1024, // [!code highlight]
});
```

冪等生產者預設開啟（`idempotent: true`），此時 `acks` 必須為 `-1`（等全部副本確認），否則建立服務時拋錯。預設組合如下，一般不用改：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  idempotent: true, // [!code highlight]
  acks: -1,
});
```

`acks: 1` 只等 leader；`acks: 0` 發出去就不等確認（`produce` 返回空陣列）。這兩種都必須同時關掉冪等：

```typescript
export default createKafkaService({
  brokers: ['kafka.example.com:9092'],
  clientId: 'shop-fast-ack',
  logger,
  idempotent: false, // [!code highlight]
  acks: 1,
});
```

`acks: 0` 時 broker 出問題你這邊可能毫無感覺，只適合能丟的日誌流。

## 換編碼

訊息預設 JSON。整站要換成別的位元組格式時，同時傳一對 `encode` / `decode`，兩邊必須互逆。`encode` 的結果仍受 `maxMessageBytes` 限制：

```typescript
import { createKafkaService } from '@aomex/kafka';
import { logger } from '@/services/logger.service';

export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  encode: (value) => { // [!code focus:6]
    return Buffer.from(JSON.stringify(value), 'utf8');
  },
  decode: (buffer) => {
    return JSON.parse(buffer.toString('utf8'));
  },
});
```

只改一邊會導致消費端解析失敗，訊息不會被提交。

主題欄位怎麼校驗見 [驗證器](/zh-TW/validators/)；消費指令的寫法見 [指令路由](/zh-TW/console/commander)。
