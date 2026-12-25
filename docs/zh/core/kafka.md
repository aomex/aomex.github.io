---
outline: deep
---

# Kafka

[Apache Kafka](https://kafka.apache.org/documentation/) 是一套**消息队列**：一个进程把「订单已创建」这类事件写进某个**主题（topic）**，另一个进程按自己的节奏读出来处理。两边不用互相等待 HTTP 返回。适合下单后异步入账、发通知、削峰。本机没有 Kafka 时，先按官方 [Quickstart](https://kafka.apache.org/documentation/#quickstart) 起一个 broker（监听地址常见是 `127.0.0.1:9092`）。

你接下来会把「下单成功 → 发出去 → 账单进程收下来处理」整条链跑通。主题用一份契约两边共用；Web 进程只负责 `produce`，Console 指令里再 `consume`。只跑 Web、只发消息的进程不会进消费组。项目需要已经用 [快速安装](/zh/starting/installation) 拉起来，并且有 [日志](/zh/core/logger)（`src/services/logger.service.ts`）和 [服务层](/zh/core/service)（`src/services/index.ts`）。生产环境一般预先建好主题；本地想省事可在后面打开 `allowAutoTopicCreation`。

## 安装

在项目根目录执行。`@aomex/kafka` 的 peer 是 `@aomex/common` 和 `@aomex/logger`：

```bash
pnpm add @aomex/kafka @aomex/common @aomex/logger
```

## 先挂上 Kafka 服务

用 `createKafkaService` 生成一个零参类，交给 `combineServices`。必填三项：

- `brokers`：broker 地址列表，至少一项，不能是空字符串
- `clientId`：任意非空字符串，会出现在 broker 日志和监控里，用来认是哪个应用
- `logger`：和 WebApp / ConsoleApp **同一份**，从 `@/services/logger.service` 导入。消费时的 `ctx.logger` 就是它；客户端自己的警告也会写进这份日志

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

打开 `src/services/index.ts`，把 kafka 加进袋。写成 `() => import(...)` 是懒加载：第一次 `await services.kafka` 才装进内存、跑初始化：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  kafka: () => import('./kafka.service.js'), // [!code highlight]
});
```

`brokers` 写成 `[]`、或 Kafka 没起来时，第一次发消息会失败。`clientId` 写成 `''` 会在创建服务时直接抛错。

## 再定主题契约

服务有了，还差一份生产和消费共用的字段表——否则一边发了 `amount`、另一边当字符串读就会乱。每个主题一个文件，放在 `src/topics/`，文件名以 `.topic.ts` 结尾。校验规则怎么写见 [验证器](/zh/validators/)。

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

主题名只含字母、数字、`.`、`_`、`-`，最长 249 字符，不能是 `.` / `..`。消息体默认按 JSON 走，规则里不要塞 `Date`、`bigint`、`Buffer` 这类还原不回来的类型——类型上会直接拦住。不要 `new KafkaTopic`，一律用 `defineKafkaTopic`。

## 在接口里发出去

下单成功后调用 `services.kafka.produce`。`value` 必须对得上主题规则，写错字段 TypeScript 会报。返回值是 broker 回执列表：每条有 `topic`、`partitionId`、`offset`（字符串；`acks` 为 `0` 或 broker 没返回时为 `null`）。

**新建** `src/routers/order.router.ts`（没有 `src/routers` 就先建目录）。body 校验见 [请求体](/zh/web/body)：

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

`partitionKey` 可选：相同键进同一分区，同订单的消息就能保序。不传则由客户端自己分配分区。

若你已经明确知道要写进哪个分区，传 `partitionId`。和 `partitionKey` 同时传时，以 `partitionId` 为准：

```typescript
await services.kafka.produce({
  topic: orderCreatedTopic,
  value: { orderId, amount },
  partitionId: 0, // [!code highlight]
});
```

### 带上消息头

追踪 ID、报文版本这类元数据不要塞进业务 JSON，用 `headers`（字符串键值对）单独带；消费侧读 `ctx.meta.headers`。header 也计入后面的 `maxMessageBytes`。同一键若有多个值，消费侧只保留最后一个。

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

### 一次发多条

同一请求里要落多条消息时，用 `produceMany` 一次提交（按主题分组）。传空数组会直接返回空列表。回执顺序与 broker 响应一致，不保证与入参下标对齐。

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

再打一枪（把端口换成你的 `PORT`）：

```bash
curl -X POST http://localhost:3000/orders \
  -H 'content-type: application/json' \
  -d '{"orderId":"a1","amount":99}'
```

成功时响应类似 `{ "ok": true }`。这一步只验证能发出去。还没有消费者时，消息会停在主题里等你下一步。Kafka 没起来时，这个请求会失败。

## 登记怎么处理

消费写法对齐路由：先 `new KafkaConsumer({ groupId })`，再 `on(主题, { action })`。建议放在 `src/consumers/`，主题从上面的 `.topic.ts` 引入。

**新建** `src/consumers/order-created.consumer.ts`：

```typescript
// src/consumers/order-created.consumer.ts
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' }); // [!code focus:6]
consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`入账 ${ctx.value.orderId} ${ctx.value.amount}`);
  },
});
```

`groupId` 不能是空字符串。相同 `groupId` 的消费者共同分摊分区。`action` 里的 `ctx.value` 已经按主题规则校验过；校验失败不会提交偏移量。`ctx.logger` 就是你传给 `createKafkaService` 的那份。

`ctx.meta` 汇总这条消息的位置和元数据：

- `topic`：主题名
- `partitionId`：分区编号
- `offset`：该分区内的消息位置（字符串，避免大整数精度丢失）
- `timestamp`：broker 提供的毫秒时间戳（字符串）
- `partitionKey`：发送时使用的分区键（未设置时为 `null`）
- `headers`：消息头（没有时为空对象）

要读取发送方附带的追踪 ID，可访问 `ctx.meta.headers['trace-id']`。

`ctx.recordKey` 是 `ctx` 顶层的稳定记录标识，格式为 `groupId:topic:partitionId:offset`，例如 `billing:order.created:0:9`。其中 groupId、topic 和 offset 会进行 URL 编码，包含冒号等特殊字符时仍能区分各段。同一消费组重试处理同一条记录时，这个值保持不变，可用于日志关联或幂等去重。它不是业务单号，也不是 `partitionKey`；不同消费组会得到不同的 `recordKey`。

同一个实例里主题名不能重复。某个环境暂时不收这个主题时，给 `on` 加上 `disabled: true`，该主题不会登记进消费组：

```typescript
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';
import { orderShippedTopic } from '@/topics/order-shipped.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' });

consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`入账 ${ctx.value.orderId}`);
  },
});

consumer.on(orderShippedTopic, {
  disabled: process.env.NODE_ENV === 'test', // [!code highlight]
  action: async (ctx) => {
    ctx.logger.info(`发货 ${ctx.value.orderId}`);
  },
});
```

单条主题自己的中间件写在这次 `on` 的 `mount` 里，写法与下面「多主题共用一段逻辑」相同，只是作用范围更小。

`consume` 会一直跑到进程关停或处理失败，不要写进 HTTP 的 action——请求会挂死。下一步把它放进 Console 指令。

## 用 Console 指令跑起来

建一条指令，把消费者目录交给 `consume`。目录里导出的 `KafkaConsumer` 会自动合并；同一次 `consume` 里的实例必须是同一个 `groupId`。指令怎么写见 [指令路由](/zh/console/commander)。

**新建** `src/commanders/kafka.cmd.ts`：

```typescript
// src/commanders/kafka.cmd.ts
import { Commander } from '@aomex/console';
import { services } from '@/services';

export const commander = new Commander({ prefix: 'kafka:' });

commander.create('consume', { // [!code focus:6]
  docs: { summary: '启动 Kafka 消费组' },
  action: async () => {
    await services.kafka.consume('./src/consumers');
  },
});
```

确认 ConsoleApp 的 mount 里已有 `commanders('./src/commanders')`（脚手架一般已挂好），然后在项目根目录：

```bash
pnpm aomex kafka:consume
```

另开终端再 `POST /orders`，你会看到账单进程打出「入账 …」。处理函数正常返回后才提交下一条偏移量（至少一次：崩溃后可能再收到同一条，处理逻辑请做成可重入）。`action` 抛错则不提交，`consume` 的 Promise 会拒绝——这时应按失败退出，修好再启，避免悄悄丢位移。

目录里一个处理器都没有时，`consume` 会马上返回，不会进消费组。

没有已提交位点时，默认从**最新**开始读（只收启动之后的新消息）。要补历史再改成：

```typescript
await services.kafka.consume('./src/consumers', { fromBeginning: true });
```

已有提交位点时仍从提交处继续，不受 `fromBeginning` 影响。也可以传入单个 `KafkaConsumer` 或实例数组，不必一定走目录扫描——数组里每个实例必须是同一个 `groupId`：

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

到这里，最小可用链路已经通了。下面是你真用到时再补的几块。

## 多主题共用一段逻辑

多条主题都要先打追踪、再进业务时，用 `middleware.kafka`（或 `middleware.mixin`）。`createKafkaService`、`KafkaConsumer`、单主题 `on` 的 `mount` 只认这两种，不能塞 Web / Console 中间件。执行顺序：服务级 → 消费组级 → 主题级。中间件写法见 [中间件](/zh/core/middleware)。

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

记得 `await next()`，否则 `action` 跑不到。同一实例不能并行开两路 `consume`；要第二个消费组就再 `createKafkaService` 一次，并换一个 `clientId` 方便在 broker 日志里区分。

服务级中间件写在 `createKafkaService` 的 `mount` 里，对该服务下所有消费生效：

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

## 连生产集群

本地明文 broker 够用就不用改。[TLS](https://kafka.apache.org/documentation/#security) 给连接加密；[SASL](https://kafka.apache.org/documentation/#security_sasl) 是 Kafka 的账号认证（用户名密码或令牌）。证书、私钥只接受 PEM 字符串、Buffer 或它们的数组。`aws` 机制当前不支持，传入会在连接前抛错。

只开 TLS、仍用系统默认信任链：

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

自签证书时传对象，带上 CA：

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

用户名密码用 `plain` 或 `scram-sha-256` / `scram-sha-512`。生产集群常见 `scram-sha-512`：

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

用 OAuth 令牌时走 `oauthbearer`，你提供一个返回 `{ value }` 的函数：

```typescript
sasl: {
  mechanism: 'oauthbearer',
  oauthBearerProvider: async () => {
    return { value: await fetchKafkaAccessToken() };
  },
},
```

账号密码、证书路径从环境变量读，见 [环境变量](/zh/core/env)。

连接超时、单次请求超时不设则沿用客户端默认。网络很慢或跨机房时再加大。单位是毫秒或可读时长：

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

## 主题自动创建、会话、体积、确认级别

这些选项都写在 `createKafkaService` 工厂里，和 `brokers` / `clientId` / `logger` 同级。

本地图省事、允许 broker 在第一次读写时自动建主题：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  allowAutoTopicCreation: true, // [!code highlight]
});
```

默认 `false`。生产请预先建好主题，避免应用账号拥有建主题权限。

消费组会话超时默认 `'30s'`。超时内没心跳，broker 会认为这个消费者掉线并重新分配分区。处理一条消息可能较久时，把会话超时加大，并保证心跳间隔小于会话超时：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  sessionTimeout: '45s', // [!code highlight]
  heartbeatInterval: '10s',
});
```

`heartbeatInterval` 不设时取 `min(3s, sessionTimeout / 3)`。设成小于等于 `0` 时，本库不再按间隔主动心跳；客户端自己的会话心跳仍会继续。心跳间隔大于等于会话超时，创建服务时会抛错。

单条消息（值 + 分区键 + header）默认上限 1 MiB（`1_048_576` 字节）。超限发送和消费都会拒绝。业务报文更大时再调：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  maxMessageBytes: 2 * 1024 * 1024, // [!code highlight]
});
```

幂等生产者默认开启（`idempotent: true`），此时 `acks` 必须为 `-1`（等全部副本确认），否则创建服务时抛错。默认组合如下，一般不用改：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  idempotent: true, // [!code highlight]
  acks: -1,
});
```

`acks: 1` 只等 leader；`acks: 0` 发出去就不等确认（`produce` 返回空数组）。这两种都必须同时关掉幂等：

```typescript
export default createKafkaService({
  brokers: ['kafka.example.com:9092'],
  clientId: 'shop-fast-ack',
  logger,
  idempotent: false, // [!code highlight]
  acks: 1,
});
```

`acks: 0` 时 broker 出问题你这边可能毫无感觉，只适合能丢的日志流。

## 换编码

消息默认 JSON。整站要换成别的字节格式时，同时传一对 `encode` / `decode`，两边必须互逆。`encode` 的结果仍受 `maxMessageBytes` 限制：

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

只改一边会导致消费端解析失败，消息不会被提交。

主题字段怎么校验见 [验证器](/zh/validators/)；消费指令的写法见 [指令路由](/zh/console/commander)。
