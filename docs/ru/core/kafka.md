---
outline: deep
---

# Kafka

На этой странице вы пройдёте весь путь: «заказ оформлен → сообщение отправлено → процесс биллинга получил и обработал». Топик описывается одним контрактом для обеих сторон; процесс Web только вызывает `produce`, а `consume` — в команде Console. Продюсер подключается при первой отправке, консьюмер вступает в группу при запуске consume, при остановке фреймворк разрывает соединение.

Сначала установите пакет. Далее понадобятся уже используемые в проекте [логирование](/ru/core/logger) и [слой сервисов](/ru/core/service) (`combineServices`).

```bash
pnpm add @aomex/kafka
```

Локально поднимите Kafka (например `127.0.0.1:9092`). В production топики обычно создают заранее; для локальной разработки можно включить `allowAutoTopicCreation` в настройках сервиса.

## Сначала подключите сервис Kafka

`createKafkaService` возвращает класс без аргументов — передайте его в `combineServices`. Обязательны адреса broker, `clientId` (попадает в логи broker и помогает отличать приложения) и **тот же** экземпляр `logger`, что у WebApp / ConsoleApp (импорт из `@/services/logger.service`, см. [логирование](/ru/core/logger)); `ctx.logger` у консьюмера — именно он:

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
  // …другие сервисы
});
```

Запись `() => import(...)` — ленивая загрузка: при первом `await services.kafka` модуль подгружается и выполняется `onInit`. Продюсер соединяется с broker при первом `produce`, в группу вступают только при `consume` — процесс, который только поднимает Web и шлёт сообщения, в группу не входит, холодный старт легче.

## Затем зафиксируйте контракт топика

Сервис есть — нужна общая таблица полей для продюсера и консьюмера, иначе одна сторона отправит `amount` числом, другая прочитает как строку. На каждый топик — файл в `src/topics/` с суффиксом `.topic.ts`:

```typescript
// src/topics/order-created.topic.ts
import { rule } from '@aomex/common';
import { defineKafkaTopic } from '@aomex/kafka';

export const orderCreatedTopic = defineKafkaTopic('order.created', { // [!code focus:4]
  orderId: rule.string(),
  amount: rule.number(),
});
```

Имя топика — только буквы, цифры, `.`, `_`, `-`; длина до 249 символов; имена `.` и `..` запрещены. Тело сообщения по умолчанию в JSON — не кладите в правило типы, которые из JSON не восстановить (`Date`, `bigint`, `Buffer`): типы не дадут. Не используйте `new KafkaTopic`, только `defineKafkaTopic`.

## Отправка из HTTP-маршрута

После успешного заказа вызовите `services.kafka.produce`. `value` должно совпадать с правилом топика — TypeScript укажет на ошибки в полях; к этому моменту `ctx.body` уже проверено, данные можно передать напрямую:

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

`partitionKey` необязателен: одинаковый ключ попадает в одну партицию, порядок сообщений одного заказа сохраняется.

### Заголовки сообщения

ID трассировки, версия схемы и прочие метаданные не засовывайте в бизнес-JSON — передавайте через `headers` (строковые пары ключ–значение); консьюмер читает `ctx.meta.headers`. Заголовки входят в лимит `maxMessageBytes`.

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

### Несколько сообщений за раз

Если в одном запросе нужно записать несколько сообщений, используйте `produceMany` (группировка по топикам); пустой массив сразу возвращает управление. Возвращается список подтверждений broker.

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

Поднимите Web и один раз отправьте `POST /orders` — проверяете только «уходит». Без консьюмера сообщения останутся в топике до следующего шага.

## Регистрация обработки

Консьюмер устроен как маршрут: `new KafkaConsumer({ groupId })`, затем `on(топик, { action })`. Рекомендуется `src/consumers/`, топик импортировать из `.topic.ts` выше:

```typescript
// src/consumers/order-created.consumer.ts
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' }); // [!code focus:9]
consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    // ctx.value.orderId / amount уже с проверенными типами
    ctx.logger.info(`Начисление ${ctx.value.orderId} ${ctx.value.amount}`);
  },
});
```

Консьюмеры с одним `groupId` делят партиции. `ctx.value` уже проверено по правилу топика; `ctx.logger` — тот экземпляр, что передан в `createKafkaService`.

`ctx.meta` собирает позицию и метаданные сообщения в Kafka: `topic` — имя топика, `partitionId` — номер партиции, `offset` — позиция в партиции (строка, чтобы не терять точность больших целых), `timestamp` — миллисекунды от broker (строка), `partitionKey` — ключ при отправке (`null`, если не задан), `headers` — заголовки (если нет — пустой объект; при нескольких значениях одного ключа остаётся последнее). Trace ID отправителя: `ctx.meta.headers['trace-id']`.

`ctx.recordKey` — стабильный идентификатор записи на верхнем уровне `ctx` в формате `groupId:topic:partitionId:offset`, например `billing:order.created:0:9`. `groupId`, `topic` и `offset` URL-кодируются, поэтому спецсимволы в значениях не смешиваются с разделителями. При повторной обработке той же записи в той же группе значение не меняется — для логов или идемпотентной дедупликации; это не бизнес-номер и не `partitionKey`, у другой группы будет другой `recordKey`.

В одном экземпляре нельзя дублировать имя топика. Если в каком-то окружении топик временно не нужен, у `on` укажите `disabled: true` — топик не попадёт в группу:

```typescript
import { orderCreatedTopic } from '@/topics/order-created.topic';
import { orderShippedTopic } from '@/topics/order-shipped.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' });

consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`Начисление ${ctx.value.orderId}`);
  },
});

consumer.on(orderShippedTopic, {
  disabled: process.env.NODE_ENV === 'test', // [!code highlight]
  action: async (ctx) => {
    ctx.logger.info(`Отгрузка ${ctx.value.orderId}`);
  },
});
```

::: warning
`consume` работает до остановки процесса или ошибки обработки — **не** вызывайте его в HTTP action, запрос зависнет. На следующем шаге — команда Console.
:::

## Запуск через команду Console

Создайте команду и передайте `consume` каталог консьюмеров. Экспортированные из каталога `KafkaConsumer` объединяются автоматически; у всех экземпляров в одном `consume` должен быть один `groupId`:

```typescript
// src/commanders/kafka.commander.ts
import { Commander } from '@aomex/console';
import { services } from '@/services';

export const commander = new Commander({ prefix: 'kafka:' });

commander.create('consume', { // [!code focus:6]
  docs: { summary: 'Запустить группу консьюмеров Kafka' },
  action: async () => {
    await services.kafka.consume('./src/consumers');
  },
});
```

Убедитесь, что в mount ConsoleApp есть `commanders('./src/commanders')` (в шаблоне обычно уже есть), затем:

```bash
aomex kafka:consume
```

В другом терминале снова `POST /orders` — в процессе биллинга увидите «Начисление …». Следующий offset фиксируется только после успешного возврата обработчика (как минимум один раз); при ошибке в `action` offset не фиксируется, Promise `consume` отклоняется — завершайте процесс с ошибкой, исправьте и перезапустите, чтобы не потерять смещения незаметно.

Без сохранённого offset по умолчанию чтение с **конца** (только новые сообщения после старта). Для догрузки истории:

```typescript
await services.kafka.consume('./src/consumers', { fromBeginning: true });
```

При наличии сохранённого offset продолжение с него, `fromBeginning` не перебивает. Можно передать один `KafkaConsumer` или массив экземпляров без сканирования каталога — в массиве один `groupId`:

```typescript
import { consumer as billingConsumer } from '@/consumers/order-created.consumer';
import { consumer as notifyConsumer } from '@/consumers/notify.consumer';

commander.create('consume-inline', {
  action: async () => {
    await services.kafka.consume([billingConsumer, notifyConsumer]); // [!code highlight]
  },
});
```

Минимальная цепочка готова. Ниже — блоки, которые добавляют при реальной эксплуатации.

## Общая логика для нескольких топиков

Если перед бизнес-логикой для нескольких топиков нужна трассировка, используйте `middleware.kafka` (или `middleware.mixin`). `mount` у `createKafkaService`, `KafkaConsumer` и `on` для топика принимает **только** их — middleware Web / Console не подходят. Порядок: уровень сервиса → группа → топик.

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

Не забывайте `await next()`, иначе `action` не выполнится. Один экземпляр нельзя использовать для двух параллельных `consume`; вторая группа — ещё один вызов `createKafkaService`. Подробнее: [middleware](/ru/core/middleware).

## Подключение к production-кластеру

Локальный broker без шифрования — без доп. настроек. Для TLS / логина и пароля добавьте в фабрику сервиса (сертификат и ключ — PEM-строка, Buffer или массив; механизм `aws` сейчас не поддерживается):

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

По умолчанию JSON. Для другой кодировки на всём приложении передайте пару `encode` / `decode`; результат `encode` всё равно ограничен `maxMessageBytes`.

### Таймауты и размер у продюсера и консьюмера

Все опции в фабрике `createKafkaService`, на одном уровне с `brokers` / `clientId` / `logger`:

| Опция | Назначение | По умолчанию / заметки |
| --- | --- | --- |
| `allowAutoTopicCreation` | Разрешить broker создавать топики автоматически | По умолчанию `false`; локально можно `true` |
| `sessionTimeout` | Таймаут сессии группы консьюмеров | По умолчанию `'30s'`, поддерживается `DurationInput` |
| `heartbeatInterval` | Интервал heartbeat внутри библиотеки при обработке | Если не задан: `min(3s, sessionTimeout/3)`; должен быть **меньше** session timeout |
| `maxMessageBytes` | Верхний предел байт на сообщение (value + key + headers) | По умолчанию 1 MiB, превышение при send/receive отклоняется |
| `idempotent` + `acks` | Идемпотентный продюсер | По умолчанию `idempotent: true` и `acks: -1`; при `acks` `1` или `0` нужно `idempotent: false` |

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

Если нужно «дождаться только leader, без реплик», отключите идемпотентность — иначе ошибка на этапе проверки:

```typescript
export default createKafkaService({
  brokers: ['kafka.example.com:9092'],
  clientId: 'shop-fast-ack',
  logger,
  idempotent: false,
  acks: 1,
});
```

## Дальше

- Как подключить сервис к App: [слой сервисов](/ru/core/service)
- Как писать команды consume: [маршрутизация команд](/ru/console/commander)
- Общий Logger: [логирование](/ru/core/logger)
- Проверка полей топика: [валидаторы](/ru/validators/)