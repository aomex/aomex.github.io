---
outline: deep
---

# Kafka

This page runs the full loop: order succeeds → publish → billing process consumes. One topic contract shared both sides; Web only `produce`s; Console `consume`s. Producer connects on first send; consumer joins a group when you start consuming; framework disconnects on shutdown.

Install the package—you also need [Logger](/en/core/logger) and [Service layer](/en/core/service) (`combineServices`).

```bash
pnpm add @aomex/kafka
```

Run Kafka locally (e.g. `127.0.0.1:9092`). Production usually pre-creates topics; locally enable `allowAutoTopicCreation` in service options if you want auto-create.

## Register the Kafka service first

`createKafkaService` returns a zero-arg class for `combineServices`. Required: brokers, `clientId` (shows in broker logs), and the **same** `logger` as WebApp / ConsoleApp (`@/services/logger.service`, [Logger](/en/core/logger))—consumer `ctx.logger` is it:

```typescript
// src/services/kafka.service.ts
import { createKafkaService } from '@aomex/kafka';
import { logger } from '@/services/logger.service'; // [!code highlight]

export default createKafkaService({ // [!code focus:5]
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
});
```

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  kafka: () => import('@/services/kafka.service.js'), // [!code highlight]
  // …other services
});
```

`() => import(...)` lazy-loads: first `await services.kafka` loads module and runs `onInit`. Producer connects on first `produce`; consumer joins on `consume`—Web-only producers never join a group, lighter cold start.

## Declare the topic contract

Shared field table for produce and consume—or one side sends `amount` and the other treats it as string. One file per topic under `src/topics/`, suffix `.topic.ts`:

```typescript
// src/topics/order-created.topic.ts
import { rule } from '@aomex/common';
import { defineKafkaTopic } from '@aomex/kafka';

export const orderCreatedTopic = defineKafkaTopic('order.created', { // [!code focus:4]
  orderId: rule.string(),
  amount: rule.number(),
});
```

Topic names: letters, digits, `.`, `_`, `-` only; max 249 chars; not `.` / `..`. JSON payloads by default—no `Date` / `bigint` / `Buffer` in rules. Always `defineKafkaTopic`, never `new KafkaTopic`.

## Produce from routes

On order success call `services.kafka.produce`. `value` must match topic rules; `ctx.body` is already validated:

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

Optional `partitionKey`: same key → same partition, per-order ordering.

### Message headers

Tracing ID, schema version—use `headers` (string map), not business JSON; consumer reads `ctx.meta.headers`. Headers count toward `maxMessageBytes`.

```typescript
await services.kafka.produce({ // [!code focus:9]
  topic: orderCreatedTopic,
  value: { orderId, amount },
  partitionKey: orderId,
  headers: {
    'trace-id': ctx.request.headers['x-request-id'] ?? crypto.randomUUID(),
    'schema-version': '1',
  },
});
```

### Multiple records

Same request, multiple messages—`produceMany` (grouped by topic); empty array returns immediately. Returns broker ack list.

```typescript
await services.kafka.produceMany([ // [!code focus:12]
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

Start Web, `POST /orders` once—publish only. Without consumers, messages wait on the topic.

## Register handlers

Mirror routes: `new KafkaConsumer({ groupId })`, then `on(topic, { action })`. Prefer `src/consumers/`, import from `.topic.ts`:

```typescript
// src/consumers/order-created.consumer.ts
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' }); // [!code focus:9]
consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    // ctx.value.orderId / amount validated
    ctx.logger.info(`book ${ctx.value.orderId} ${ctx.value.amount}`);
  },
});
```

Same `groupId` shares partitions. `ctx.value` validated; `ctx.logger` is your service logger.

`ctx.meta`: `topic`, `partitionId`, `offset` (string), `timestamp` (ms string), `partitionKey` (or `null`), `headers` (empty object if none; duplicate header names keep last). Trace: `ctx.meta.headers['trace-id']`.

`ctx.recordKey`: `groupId:topic:partitionId:offset` (e.g. `billing:order.created:0:9`)—encoded segments, stable for retries/idempotency logs—not business id or `partitionKey`; different groups get different keys.

No duplicate topic names on one instance. Skip a topic with `disabled: true` on `on`:

```typescript
import { orderCreatedTopic } from '@/topics/order-created.topic';
import { orderShippedTopic } from '@/topics/order-shipped.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' });

consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`book ${ctx.value.orderId}`);
  },
});

consumer.on(orderShippedTopic, {
  disabled: process.env.NODE_ENV === 'test', // [!code highlight]
  action: async (ctx) => {
    ctx.logger.info(`ship ${ctx.value.orderId}`);
  },
});
```

::: warning
`consume` runs until shutdown or failure—**never** in HTTP actions; requests hang. Use Console next.
:::

## Run via Console command

Command passes consumer directory to `consume`. Exported `KafkaConsumer`s merge; one `groupId` per `consume` call:

```typescript
// src/commanders/kafka.commander.ts
import { Commander } from '@aomex/console';
import { services } from '@/services';

export const commander = new Commander({ prefix: 'kafka:' });

commander.create('consume', { // [!code focus:6]
  docs: { summary: 'Start Kafka consumer group' },
  action: async () => {
    await services.kafka.consume('./src/consumers');
  },
});
```

Ensure `commanders('./src/commanders')` on ConsoleApp, then:

```bash
aomex kafka:consume
```

Another terminal `POST /orders`—billing logs booking. Offset commits after handler returns (at-least-once); throw → no commit, `consume` rejects—exit failed, fix, restart.

No committed offset: default **latest**. Backfill:

```typescript
await services.kafka.consume('./src/consumers', { fromBeginning: true });
```

Committed offsets ignore `fromBeginning`. Pass single `KafkaConsumer` or array—same `groupId` in array:

```typescript
import { consumer as billingConsumer } from '@/consumers/order-created.consumer';
import { consumer as notifyConsumer } from '@/consumers/notify.consumer';

commander.create('consume-inline', {
  action: async () => {
    await services.kafka.consume([billingConsumer, notifyConsumer]); // [!code highlight]
  },
});
```

Minimum path done. Below is optional depth.

## Shared logic across topics

Several topics need tracing before business code—`middleware.kafka` or `middleware.mixin`. `createKafkaService`, `KafkaConsumer`, per-topic `on` `mount` accept **only these**—not Web/Console middleware. Order: service → group → topic.

```typescript
import { middleware } from '@aomex/common';
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';

const withTrace = middleware.kafka<{ traceId: string }>(async (ctx, next) => { // [!code focus:4]
  ctx.traceId = ctx.meta.headers['x-trace-id'] ?? crypto.randomUUID();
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

`await next()` or `action` never runs. One parallel `consume` per instance—second group needs another `createKafkaService`. More: [Middleware](/en/core/middleware).

## Production cluster

Plain local brokers need nothing extra. TLS / SASL on the factory (certs PEM string, Buffer, or arrays; `aws` mechanism unsupported):

```typescript
import { logger } from '@/services/logger.service';

export default createKafkaService({
  brokers: ['kafka.example.com:9093'],
  clientId: 'shop',
  logger,
  ssl: true, // [!code highlight]
  sasl: { // [!code focus:4]
    mechanism: 'scram-sha-512',
    username: process.env['KAFKA_USER']!,
    password: process.env['KAFKA_PASSWORD']!,
  },
});
```

JSON default. Site-wide codec: `encode` / `decode` pair; `encode` still limited by `maxMessageBytes`.

### Producer and consumer timeouts / size

Same factory level as `brokers` / `clientId` / `logger`:

| Option | Purpose | Default / notes |
| --- | --- | --- |
| `allowAutoTopicCreation` | Broker auto-creates topics | Default `false`; local `true` ok |
| `sessionTimeout` | Consumer group session | Default `'30s'`, `DurationInput` |
| `heartbeatInterval` | In-flight heartbeat | Default `min(3s, sessionTimeout/3)`; must be **less than** session timeout |
| `maxMessageBytes` | Value + key + headers cap | Default 1 MiB; oversize rejected |
| `idempotent` + `acks` | Idempotent producer | Default `idempotent: true`, `acks: -1`; `acks` `1`/`0` requires `idempotent: false` |

```typescript
export default createKafkaService({ // [!code focus:11]
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  allowAutoTopicCreation: true,
  sessionTimeout: '45s',
  heartbeatInterval: '10s',
  maxMessageBytes: 2 * 1024 * 1024,
  idempotent: true,
  acks: -1,
});
```

Leader-only ack without replicas—disable idempotency or validation throws:

```typescript
export default createKafkaService({
  brokers: ['kafka.example.com:9092'],
  clientId: 'shop-fast-ack',
  logger,
  idempotent: false,
  acks: 1,
});
```

## Next steps

- Wire services: [Service layer](/en/core/service)
- Console commands: [Command routing](/en/console/commander)
- Logger: [Logger](/en/core/logger)
- Topic validation: [Validators](/en/validators/)