---
outline: deep
---

# Kafka

[Apache Kafka](https://kafka.apache.org/documentation/) — **очередь сообщений**: один процесс пишет событие вроде «заказ создан» в **тему (topic)**, другой процесс читает его в своём темпе. Сторонам не нужно ждать HTTP-ответ друг друга. Удобно для асинхронного биллинга после заказа, уведомлений и сглаживания всплесков. Если локально Kafka ещё нет, подними broker по официальному [Quickstart](https://kafka.apache.org/documentation/#quickstart) (адрес прослушивания часто `127.0.0.1:9092`).

Дальше ты прогонишь всю цепочку: заказ успешен → отправить → процесс биллинга принимает и обрабатывает. Контракт темы общий для обеих сторон; Web-процесс только делает `produce`, а Console-команда — `consume`. Процесс, который только гоняет Web и только шлёт сообщения, в consumer group не входит. Проект уже должен быть поднят через [быструю установку](/ru/starting/installation), и в нём должны быть [логирование](/ru/core/logger) (`src/services/logger.service.ts`) и [сервисный слой](/ru/core/service) (`src/services/index.ts`). В проде темы обычно создают заранее; локально позже можно включить `allowAutoTopicCreation`.

## Установка

Выполни из корня проекта. Peer у `@aomex/kafka` — `@aomex/common` и `@aomex/logger`:

```bash
pnpm add @aomex/kafka @aomex/common @aomex/logger
```

## Сначала повесь сервис Kafka

`createKafkaService` собирает класс без аргументов для `combineServices`. Три обязательных поля:

- `brokers`: список адресов broker, хотя бы один, не пустая строка
- `clientId`: любая непустая строка; она видна в логах broker и мониторинге, чтобы понять, какое это приложение
- `logger`: **тот же** экземпляр, что у WebApp / ConsoleApp, импорт из `@/services/logger.service`. `ctx.logger` при consume — этот экземпляр; собственные предупреждения клиента тоже пишутся сюда

**Создай** `src/services/kafka.service.ts`:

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

Открой `src/services/index.ts` и добавь kafka в мешок. `() => import(...)` — ленивая загрузка: первый `await services.kafka` загрузит модуль в память и запустит инициализацию:

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  kafka: () => import('./kafka.service.js'), // [!code highlight]
});
```

Если `brokers` равен `[]` или Kafka не поднята, первая отправка упадёт. `clientId` как `''` бросает ошибку при создании сервиса.

## Затем задай контракт темы

Сервис есть; нужна ещё таблица полей, общая для produce и consume — иначе одна сторона шлёт `amount`, а другая читает его как строку. Один файл на тему, в `src/topics/`, имя заканчивается на `.topic.ts`. Как писать проверки: [валидаторы](/ru/validators/).

**Создай** `src/topics/order-created.topic.ts`:

```typescript
// src/topics/order-created.topic.ts
import { rule } from '@aomex/common';
import { defineKafkaTopic } from '@aomex/kafka';

export const orderCreatedTopic = defineKafkaTopic('order.created', { // [!code focus:4]
  orderId: rule.string(),
  amount: rule.number(),
});
```

Имя темы может содержать только буквы, цифры, `.`, `_`, `-`, не длиннее 249 символов, и не может быть `.` / `..`. Тело сообщения по умолчанию идёт как JSON. Не клади в правила типы, которые нельзя восстановить, вроде `Date`, `bigint`, `Buffer` — типы это отсекут. Не делай `new KafkaTopic`; всегда `defineKafkaTopic`.

## Отправь из API

После успешного заказа вызови `services.kafka.produce`. `value` должен совпасть с правилами темы; неверное поле — ошибка TypeScript. Возвращается список квитанций broker: у каждой есть `topic`, `partitionId` и `offset` (строка; `null`, когда `acks` равен `0` или broker ничего не вернул).

**Создай** `src/routers/order.router.ts` (если нет `src/routers`, сначала создай каталог). Проверка body: [тело запроса](/ru/web/body):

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

`partitionKey` необязателен: один и тот же ключ идёт в одну партицию, сообщения одного заказа сохраняют порядок. Если не передать, партицию назначит клиент.

Если уже знаешь, в какую партицию писать, передай `partitionId`. Когда переданы и `partitionKey`, и `partitionId`, побеждает `partitionId`:

```typescript
await services.kafka.produce({
  topic: orderCreatedTopic,
  value: { orderId, amount },
  partitionId: 0, // [!code highlight]
});
```

### Добавь заголовки сообщений

Trace ID, версия полезной нагрузки и похожие метаданные не клади в бизнес-JSON. Неси их в `headers` (строковые пары ключ-значение); сторона consume читает `ctx.meta.headers`. Заголовки тоже входят в `maxMessageBytes` ниже. Если у одного ключа несколько значений, consume оставляет только последнее.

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

### Отправь несколько сразу

Когда один запрос должен записать несколько сообщений, используй `produceMany` одним submit (группировка по теме). Пустой массив сразу вернёт пустой список. Порядок квитанций совпадает с ответом broker; совпадение с индексами входа не гарантируется.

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

Сначала подними Web:

```bash
pnpm start
```

Затем отправь запрос (порт замени на свой `PORT`):

```bash
curl -X POST http://localhost:3000/orders \
  -H 'content-type: application/json' \
  -d '{"orderId":"a1","amount":99}'
```

При успехе ответ похож на `{ "ok": true }`. Этот шаг только проверяет, что отправка работает. Пока потребителя нет, сообщение лежит в теме до следующего шага. Если Kafka не поднята, этот запрос упадёт.

## Зарегистрируй обработку

Consume похож на маршруты: сначала `new KafkaConsumer({ groupId })`, затем `on(тема, { action })`. Лучше класть в `src/consumers/`, тему импортируй из `.topic.ts` выше.

**Создай** `src/consumers/order-created.consumer.ts`:

```typescript
// src/consumers/order-created.consumer.ts
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' }); // [!code focus:6]
consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`Проводка ${ctx.value.orderId} ${ctx.value.amount}`);
  },
});
```

`groupId` не может быть пустой строкой. Потребители с одним `groupId` делят партиции. `ctx.value` в `action` уже проверен по правилам темы; при провале проверки смещение не коммитится. `ctx.logger` — экземпляр, который ты передал в `createKafkaService`.

`ctx.meta` собирает позицию и метаданные этого сообщения:

- `topic`: имя темы
- `partitionId`: номер партиции
- `offset`: позиция в этой партиции (строка, чтобы не терять точность больших целых)
- `timestamp`: миллисекундная метка от broker (строка)
- `partitionKey`: ключ партиции при отправке (`null`, если не задан)
- `headers`: заголовки сообщения (пустой объект, если их нет)

Чтобы прочитать trace ID, который приложил отправитель, используй `ctx.meta.headers['trace-id']`.

`ctx.recordKey` — стабильный идентификатор записи на верхнем уровне `ctx`, формат `groupId:topic:partitionId:offset`, например `billing:order.created:0:9`. groupId, topic и offset кодируются URL, поэтому сегменты различимы даже при двоеточиях. Когда та же consumer group повторно обрабатывает ту же запись, значение не меняется; его можно использовать для связи логов или идемпотентной дедупликации. Это не номер бизнес-заказа и не `partitionKey`; разные consumer group получают разные `recordKey`.

Имена тем на одном экземпляре не должны повторяться. Если среда пока не должна получать эту тему, добавь на `on` `disabled: true`; тема не регистрируется в consumer group:

```typescript
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';
import { orderShippedTopic } from '@/topics/order-shipped.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' });

consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`Проводка ${ctx.value.orderId}`);
  },
});

consumer.on(orderShippedTopic, {
  disabled: process.env.NODE_ENV === 'test', // [!code highlight]
  action: async (ctx) => {
    ctx.logger.info(`Отгрузка ${ctx.value.orderId}`);
  },
});
```

Middleware одной темы пиши в `mount` этого `on`. Запись та же, что в «Общая логика для нескольких тем» ниже, только область меньше.

`consume` крутится, пока процесс не остановится или обработка не упадёт. Не клади его в HTTP action — запрос зависнет. Дальше положи его в Console-команду.

## Запусти через Console-команду

Создай команду и отдай каталог потребителей в `consume`. Экспортированные `KafkaConsumer` в каталоге сливаются автоматически; все экземпляры в одном `consume` должны иметь один `groupId`. Как писать команды: [маршруты команд](/ru/console/commander).

**Создай** `src/commanders/kafka.cmd.ts`:

```typescript
// src/commanders/kafka.cmd.ts
import { Commander } from '@aomex/console';
import { services } from '@/services';

export const commander = new Commander({ prefix: 'kafka:' });

commander.create('consume', { // [!code focus:6]
  docs: { summary: 'Запустить consumer group Kafka' },
  action: async () => {
    await services.kafka.consume('./src/consumers');
  },
});
```

Проверь, что в `mount` у ConsoleApp уже есть `commanders('./src/commanders')` (скаффолд обычно это делает), затем из корня проекта:

```bash
pnpm aomex kafka:consume
```

В другом терминале снова `POST /orders`; процесс биллинга должен напечатать «Проводка …». Следующее смещение коммитится только после нормального возврата обработчика (at-least-once: после падения то же сообщение может прийти снова, поэтому обработку делай повторно-входимой). Если `action` бросает, смещение не коммитится, и Promise у `consume` отклоняется — выходи как при ошибке, чини, затем стартуй снова, чтобы смещения не потерялись тихо.

Если в каталоге нет ни одного обработчика, `consume` сразу вернётся и в consumer group не войдёт.

Если закоммиченного смещения нет, по умолчанию читают с **последнего** (только сообщения после старта). Чтобы догнать историю:

```typescript
await services.kafka.consume('./src/consumers', { fromBeginning: true });
```

Если закоммиченное смещение уже есть, consume продолжается с него; `fromBeginning` игнорируется. Можно передать один `KafkaConsumer` или массив экземпляров, без сканирования каталога — все экземпляры в массиве должны иметь один `groupId`:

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

На этом минимальная рабочая цепочка поднята. Ниже — то, что понадобится, когда до этого дойдёшь.

## Общая логика для нескольких тем

Когда несколько тем должны сначала повесить trace, а потом войти в бизнес, используй `middleware.kafka` (или `middleware.mixin`). `createKafkaService`, `KafkaConsumer` и `mount` у `on` темы принимают только эти два; Web / Console middleware сюда не кладут. Порядок: уровень сервиса → уровень consumer group → уровень темы. Как писать middleware: [middleware](/ru/core/middleware).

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

Не забудь `await next()`, иначе `action` не выполнится. Один экземпляр не может параллельно крутить два `consume`; для второй consumer group снова вызови `createKafkaService` и возьми другой `clientId`, чтобы в логах broker их различать.

Middleware уровня сервиса пиши в `mount` у `createKafkaService`; он действует на все consume этого сервиса:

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

## Подключись к прод-кластеру

Локальный plaintext broker достаточен, пока не нужно больше. [TLS](https://kafka.apache.org/documentation/#security) шифрует соединение; [SASL](https://kafka.apache.org/documentation/#security_sasl) — учётная аутентификация Kafka (логин/пароль или токен). Сертификаты и закрытые ключи принимают только PEM-строки, Buffer или массивы таких значений. Механизм `aws` не поддерживается; передача бросает ошибку до connect.

Только TLS, всё ещё системная цепочка доверия по умолчанию:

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

Для самоподписанного сертификата передай объект с CA:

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

Логин и пароль — `plain` или `scram-sha-256` / `scram-sha-512`. Прод-кластеры часто используют `scram-sha-512`:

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

OAuth-токены идут через `oauthbearer`; ты даёшь функцию, которая возвращает `{ value }`:

```typescript
sasl: {
  mechanism: 'oauthbearer',
  oauthBearerProvider: async () => {
    return { value: await fetchKafkaAccessToken() };
  },
},
```

Учётки и пути сертификатов читай из переменных окружения, см. [переменные окружения](/ru/core/env).

Таймаут соединения и таймаут одного запроса, если не заданы, оставляют умолчания клиента. Увеличь, когда сеть медленная или идёшь через датацентры. Единицы — миллисекунды или читаемая длительность:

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

## Автосоздание тем, сессия, размер, acks

Эти опции все пишутся на фабрике `createKafkaService`, на том же уровне, что `brokers` / `clientId` / `logger`.

Локально, если хочешь, чтобы broker сам создал тему при первом чтении или записи:

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  allowAutoTopicCreation: true, // [!code highlight]
});
```

По умолчанию `false`. В проде темы создавай заранее, чтобы у учётки приложения не было права создавать темы.

Таймаут сессии consumer group по умолчанию `'30s'`. Если за это время нет heartbeat, broker считает потребителя упавшим и переназначает партиции. Когда обработка одного сообщения может занять время, увеличь таймаут сессии и держи интервал heartbeat меньше таймаута сессии:

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  sessionTimeout: '45s', // [!code highlight]
  heartbeatInterval: '10s',
});
```

Если `heartbeatInterval` не задан, берётся `min(3s, sessionTimeout / 3)`. Если поставить `0` или меньше, эта библиотека больше не шлёт heartbeat по интервалу; собственный heartbeat сессии клиента продолжается. Интервал heartbeat больше или равен таймауту сессии бросает ошибку при создании сервиса.

Одно сообщение (значение + ключ партиции + заголовки) по умолчанию ограничено 1 MiB (`1_048_576` байт). Сверх лимита и отправка, и consume отказывают. Увеличь, когда бизнес-пакеты больше:

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  maxMessageBytes: 2 * 1024 * 1024, // [!code highlight]
});
```

Идемпотентный producer по умолчанию включён (`idempotent: true`). Тогда `acks` должен быть `-1` (ждать все реплики), иначе создание сервиса бросает ошибку. Пара по умолчанию, обычно не трогают:

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  idempotent: true, // [!code highlight]
  acks: -1,
});
```

`acks: 1` ждёт только leader; `acks: 0` отправляет и не ждёт подтверждения (`produce` возвращает пустой массив). Оба варианта требуют одновременно выключить идемпотентность:

```typescript
export default createKafkaService({
  brokers: ['kafka.example.com:9092'],
  clientId: 'shop-fast-ack',
  logger,
  idempotent: false, // [!code highlight]
  acks: 1,
});
```

При `acks: 0` проблема broker может быть тебе не видна; используй только для потоков логов, которые можно потерять.

## Смени кодировку

Сообщения по умолчанию JSON. Когда весь сайт должен использовать другой байтовый формат, передай пару `encode` / `decode` вместе; они должны быть взаимно обратными. Результат `encode` по-прежнему ограничен `maxMessageBytes`:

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

Смена только одной стороны ломает разбор на consume, и сообщение не коммитится.

Как проверяются поля темы: [валидаторы](/ru/validators/). Как писать команду consume: [маршруты команд](/ru/console/commander).
