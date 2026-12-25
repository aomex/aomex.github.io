---
outline: deep
---

# Kafka

[Apache Kafka](https://kafka.apache.org/documentation/) is a **message queue**: one process writes an event such as “order created” into a **topic**, and another process reads it at its own pace. The two sides do not wait on each other’s HTTP response. Useful for async billing after checkout, sending notifications, and smoothing bursts. If Kafka is not running locally, start a broker with the official [Quickstart](https://kafka.apache.org/documentation/#quickstart) (the listen address is often `127.0.0.1:9092`).

Next you will run the full chain: order succeeds → publish → billing process consumes. One topic contract is shared by both sides; the Web process only `produce`s, and a Console command `consume`s. A process that only runs Web and only sends messages does not join a consumer group. The project should already be started with [Quick start](/en/starting/installation), and have [Logger](/en/core/logger) (`src/services/logger.service.ts`) and [Service layer](/en/core/service) (`src/services/index.ts`). Production usually pre-creates topics; locally you can later turn on `allowAutoTopicCreation`.

## Install

Run from the project root. Peers of `@aomex/kafka` are `@aomex/common` and `@aomex/logger`:

```bash
pnpm add @aomex/kafka @aomex/common @aomex/logger
```

## Hang the Kafka service first

`createKafkaService` builds a zero-arg class for `combineServices`. Three required fields:

- `brokers`: broker address list, at least one, cannot be an empty string
- `clientId`: any non-empty string; it shows in broker logs and monitoring so you can tell which app it is
- `logger`: the **same** instance as WebApp / ConsoleApp, imported from `@/services/logger.service`. Consumer `ctx.logger` is this instance; the client’s own warnings also write to this logger

**Create** `src/services/kafka.service.ts`:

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

Open `src/services/index.ts` and add kafka to the bag. `() => import(...)` is lazy load: the first `await services.kafka` loads it into memory and runs init:

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  kafka: () => import('./kafka.service.js'), // [!code highlight]
});
```

If `brokers` is `[]`, or Kafka is not up, the first send fails. `clientId` as `''` throws when the service is created.

## Then define the topic contract

The service is there; you still need a field table shared by produce and consume—otherwise one side sends `amount` and the other reads it as a string. One file per topic, under `src/topics/`, filename ending in `.topic.ts`. How to write validation: [Validators](/en/validators/).

**Create** `src/topics/order-created.topic.ts`:

```typescript
// src/topics/order-created.topic.ts
import { rule } from '@aomex/common';
import { defineKafkaTopic } from '@aomex/kafka';

export const orderCreatedTopic = defineKafkaTopic('order.created', { // [!code focus:4]
  orderId: rule.string(),
  amount: rule.number(),
});
```

A topic name may contain only letters, digits, `.`, `_`, `-`, at most 249 characters, and cannot be `.` / `..`. The message body goes as JSON by default. Do not put types that cannot round-trip, such as `Date`, `bigint`, `Buffer`, in the rules—types block that. Do not `new KafkaTopic`; always use `defineKafkaTopic`.

## Publish from an API

After a successful order, call `services.kafka.produce`. `value` must match the topic rules; a wrong field is a TypeScript error. The return value is the broker receipt list: each item has `topic`, `partitionId`, and `offset` (a string; `null` when `acks` is `0` or the broker did not return one).

**Create** `src/routers/order.router.ts` (create `src/routers` first if missing). Body validation: [Request body](/en/web/body):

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

`partitionKey` is optional: the same key goes to the same partition, so messages for one order stay ordered. If you omit it, the client assigns a partition.

If you already know which partition to write, pass `partitionId`. When both `partitionKey` and `partitionId` are passed, `partitionId` wins:

```typescript
await services.kafka.produce({
  topic: orderCreatedTopic,
  value: { orderId, amount },
  partitionId: 0, // [!code highlight]
});
```

### Attach headers

Trace IDs, payload version, and similar metadata should not go into the business JSON. Carry them on `headers` (string key-value pairs); the consumer reads `ctx.meta.headers`. Headers also count toward `maxMessageBytes` below. If one key has several values, the consumer keeps only the last.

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

### Send several at once

When one request should write several messages, use `produceMany` in one submit (grouped by topic). An empty array returns an empty list immediately. Receipt order matches the broker response; it is not guaranteed to line up with input indexes.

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

Start Web first:

```bash
pnpm start
```

Then send a request (replace the port with your `PORT`):

```bash
curl -X POST http://localhost:3000/orders \
  -H 'content-type: application/json' \
  -d '{"orderId":"a1","amount":99}'
```

On success the response is like `{ "ok": true }`. This step only checks that publish works. With no consumer yet, the message sits in the topic until the next step. If Kafka is not up, this request fails.

## Register how to handle messages

Consume matches routes: first `new KafkaConsumer({ groupId })`, then `on(topic, { action })`. Prefer `src/consumers/`, and import the topic from the `.topic.ts` above.

**Create** `src/consumers/order-created.consumer.ts`:

```typescript
// src/consumers/order-created.consumer.ts
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' }); // [!code focus:6]
consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`bill ${ctx.value.orderId} ${ctx.value.amount}`);
  },
});
```

`groupId` cannot be an empty string. Consumers with the same `groupId` share partitions. `ctx.value` in `action` is already validated against the topic rules; a validation failure does not commit the offset. `ctx.logger` is the instance you passed to `createKafkaService`.

`ctx.meta` collects this message’s position and metadata:

- `topic`: topic name
- `partitionId`: partition number
- `offset`: position in that partition (a string, to avoid losing precision on large integers)
- `timestamp`: millisecond timestamp from the broker (a string)
- `partitionKey`: partition key used when sending (`null` if unset)
- `headers`: message headers (empty object when none)

To read a trace ID the sender attached, use `ctx.meta.headers['trace-id']`.

`ctx.recordKey` is a stable record id at the top of `ctx`, formatted as `groupId:topic:partitionId:offset`, for example `billing:order.created:0:9`. groupId, topic, and offset are URL-encoded, so segments stay distinct even when they contain colons. When the same consumer group retries the same record, this value stays the same; you can use it to correlate logs or dedupe idempotently. It is not a business order number, and it is not `partitionKey`; different consumer groups get different `recordKey`s.

Topic names cannot repeat on the same instance. When an environment should not receive this topic for now, add `disabled: true` on `on`; that topic is not registered into the consumer group:

```typescript
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';
import { orderShippedTopic } from '@/topics/order-shipped.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' });

consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`bill ${ctx.value.orderId}`);
  },
});

consumer.on(orderShippedTopic, {
  disabled: process.env.NODE_ENV === 'test', // [!code highlight]
  action: async (ctx) => {
    ctx.logger.info(`ship ${ctx.value.orderId}`);
  },
});
```

Middleware for a single topic goes in this `on`’s `mount`. The write is the same as “Shared logic across topics” below, only the scope is smaller.

`consume` runs until the process shuts down or handling fails. Do not put it in an HTTP action—the request hangs. Next, put it in a Console command.

## Run it with a Console command

Create a command and pass the consumer directory to `consume`. Exported `KafkaConsumer`s in the directory merge automatically; every instance in one `consume` must share the same `groupId`. How to write commands: [Command routing](/en/console/commander).

**Create** `src/commanders/kafka.cmd.ts`:

```typescript
// src/commanders/kafka.cmd.ts
import { Commander } from '@aomex/console';
import { services } from '@/services';

export const commander = new Commander({ prefix: 'kafka:' });

commander.create('consume', { // [!code focus:6]
  docs: { summary: 'Start the Kafka consumer group' },
  action: async () => {
    await services.kafka.consume('./src/consumers');
  },
});
```

Confirm ConsoleApp `mount` already has `commanders('./src/commanders')` (the scaffold usually does), then from the project root:

```bash
pnpm aomex kafka:consume
```

In another terminal, `POST /orders` again; the billing process should print “bill …”. The next offset is committed only after the handler returns normally (at-least-once: after a crash the same message may arrive again, so keep handling reentrant). If `action` throws, the offset is not committed, and the `consume` Promise rejects—exit as a failure, fix it, then start again, so offsets are not dropped quietly.

If the directory has no handlers, `consume` returns immediately and does not join a consumer group.

With no committed offset, the default is to read from the **latest** (only messages after start). To backfill history:

```typescript
await services.kafka.consume('./src/consumers', { fromBeginning: true });
```

If a committed offset already exists, consume continues from that offset; `fromBeginning` is ignored. You can also pass a single `KafkaConsumer` or an array of instances, without a directory scan—every instance in the array must share the same `groupId`:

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

At this point the smallest working chain is up. The sections below are for when you actually need them.

## Shared logic across topics

When several topics should attach a trace before business code, use `middleware.kafka` (or `middleware.mixin`). `createKafkaService`, `KafkaConsumer`, and per-topic `on` `mount` only accept these two; you cannot drop in Web / Console middleware. Order: service-level → consumer-group-level → topic-level. Middleware style: [Middleware](/en/core/middleware).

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

Remember `await next()`, or `action` never runs. One instance cannot run two `consume` calls in parallel; for a second consumer group, `createKafkaService` again, and use a different `clientId` so broker logs can tell them apart.

Service-level middleware goes on `createKafkaService`’s `mount`, and applies to every consume under that service:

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

## Connect to a production cluster

A local plaintext broker is enough until you need more. [TLS](https://kafka.apache.org/documentation/#security) encrypts the connection; [SASL](https://kafka.apache.org/documentation/#security_sasl) is Kafka’s account auth (username/password or a token). Certificates and private keys accept only PEM strings, Buffers, or arrays of those. The `aws` mechanism is not supported; passing it throws before connect.

TLS only, still using the system default trust chain:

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

For a self-signed cert, pass an object with the CA:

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

Username and password use `plain` or `scram-sha-256` / `scram-sha-512`. Production clusters often use `scram-sha-512`:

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

OAuth tokens use `oauthbearer`; you provide a function that returns `{ value }`:

```typescript
sasl: {
  mechanism: 'oauthbearer',
  oauthBearerProvider: async () => {
    return { value: await fetchKafkaAccessToken() };
  },
},
```

Read credentials and cert paths from environment variables; see [Environment variables](/en/core/env).

Connection timeout and per-request timeout, if unset, keep the client defaults. Raise them when the network is slow or you cross data centers. Units are milliseconds or a readable duration:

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

## Auto-create topics, session, size, acks

These options all go on the `createKafkaService` factory, at the same level as `brokers` / `clientId` / `logger`.

Locally, if you want the broker to auto-create a topic on first read or write:

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  allowAutoTopicCreation: true, // [!code highlight]
});
```

Default is `false`. In production, pre-create topics so the app account does not need create-topic permission.

Consumer-group session timeout defaults to `'30s'`. If there is no heartbeat within that time, the broker treats this consumer as down and reassigns partitions. When handling one message can take a while, raise the session timeout, and keep the heartbeat interval smaller than the session timeout:

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  sessionTimeout: '45s', // [!code highlight]
  heartbeatInterval: '10s',
});
```

If `heartbeatInterval` is unset, it is `min(3s, sessionTimeout / 3)`. If you set it to `0` or less, this library no longer sends heartbeats on an interval; the client’s own session heartbeat still continues. A heartbeat interval greater than or equal to the session timeout throws when the service is created.

A single message (value + partition key + headers) defaults to a 1 MiB cap (`1_048_576` bytes). Over the cap, both send and consume refuse. Raise it when business payloads are larger:

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  maxMessageBytes: 2 * 1024 * 1024, // [!code highlight]
});
```

Idempotent producer is on by default (`idempotent: true`). Then `acks` must be `-1` (wait for all replicas), or creating the service throws. The default pair, usually left as-is:

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  idempotent: true, // [!code highlight]
  acks: -1,
});
```

`acks: 1` waits only for the leader; `acks: 0` sends and does not wait for confirmation (`produce` returns an empty array). Both must turn idempotence off at the same time:

```typescript
export default createKafkaService({
  brokers: ['kafka.example.com:9092'],
  clientId: 'shop-fast-ack',
  logger,
  idempotent: false, // [!code highlight]
  acks: 1,
});
```

With `acks: 0`, a broker problem may be invisible on your side; only use it for log streams that can drop.

## Change encoding

Messages default to JSON. When the whole site should use another byte format, pass a pair of `encode` / `decode` together; they must invert each other. `encode` output is still limited by `maxMessageBytes`:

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

Changing only one side makes the consumer fail to parse, and the message is not committed.

How topic fields are validated: [Validators](/en/validators/). How to write the consume command: [Command routing](/en/console/commander).
