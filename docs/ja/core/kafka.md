---
outline: deep
---

# Kafka

[Apache Kafka](https://kafka.apache.org/documentation/) は**メッセージキュー**です。あるプロセスが「注文が作成された」のようなイベントをある**トピック（topic）**へ書き、別のプロセスが自分のペースで読み出して処理します。両側は HTTP の戻りを待ち合う必要がありません。注文後の非同期計上、通知、ピークカットに向きます。手元に Kafka がなければ、先に公式の [Quickstart](https://kafka.apache.org/documentation/#quickstart) に従って broker を起こしてください（待ち受けアドレスはよく `127.0.0.1:9092` です）。

このあと「注文成功 → 送り出す → 請求プロセスが受け取って処理する」という一連を通します。トピックは1つの契約を両側で共有します。Web プロセスは `produce` だけを担当し、Console 指令の中で `consume` します。Web だけ動かし、メッセージを送るだけのプロセスは消費グループに入りません。プロジェクトはすでに [クイックインストール](/ja/starting/installation) で立ち上がっており、[ログ](/ja/core/logger)（`src/services/logger.service.ts`）と [サービス層](/ja/core/service)（`src/services/index.ts`）がある前提です。本番ではたいていトピックを先に作ります。ローカルで手間を省きたいときは、後段で `allowAutoTopicCreation` を開けます。

## インストール

プロジェクト根で実行します。`@aomex/kafka` の peer は `@aomex/common` と `@aomex/logger` です：

```bash
pnpm add @aomex/kafka @aomex/common @aomex/logger
```

## 先に Kafka サービスを掛ける

`createKafkaService` で引数なしのクラスを作り、`combineServices` に渡します。必須は三つです：

- `brokers`：broker アドレスのリスト。少なくとも1項目、空文字にはできない
- `clientId`：空でない任意の文字列。broker のログと監視に出て、どのアプリかを見分ける
- `logger`：WebApp / ConsoleApp と**同じインスタンス**。`@/services/logger.service` から import します。消費時の `ctx.logger` がこれで、クライアント自身の警告もこのログに書かれます

`src/services/kafka.service.ts` を**新規作成**します：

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

`src/services/index.ts` を開き、kafka を袋に足します。`() => import(...)` は遅延読み込みです。初めて `await services.kafka` したときにメモリへ入り、初期化が走ります：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  kafka: () => import('./kafka.service.js'), // [!code highlight]
});
```

`brokers` を `[]` にするか、Kafka が起きていないと、初めてメッセージを送るときに失敗します。`clientId` を `''` にすると、サービス作成時にすぐ例外になります。

## 次にトピック契約を決める

サービスができても、生産と消費で共有するフィールド表がまだ足りません。片方は `amount` を送り、もう片方は文字列として読むと乱れます。トピックごとに一つのファイルを `src/topics/` に置き、ファイル名は `.topic.ts` で終わらせます。検証ルールの書き方は [バリデータ](/ja/validators/) を見てください。

`src/topics/order-created.topic.ts` を**新規作成**します：

```typescript
// src/topics/order-created.topic.ts
import { rule } from '@aomex/common';
import { defineKafkaTopic } from '@aomex/kafka';

export const orderCreatedTopic = defineKafkaTopic('order.created', { // [!code focus:4]
  orderId: rule.string(),
  amount: rule.number(),
});
```

トピック名は英数字、`.`、`_`、`-` だけ、最長 249 文字、`.` / `..` にはできません。メッセージ本体の既定は JSON です。ルールに `Date`、`bigint`、`Buffer` のように元に戻せない型を入れないでください——型の段階で止まります。`new KafkaTopic` はせず、一律 `defineKafkaTopic` を使います。

## インターフェースから送り出す

注文が成功したら `services.kafka.produce` を呼びます。`value` はトピックのルールに合わせる必要があり、フィールドを間違えると TypeScript が報告します。戻り値は broker の受領リストです。各条に `topic`、`partitionId`、`offset` があります（文字列。`acks` が `0` か broker が返さないときは `null`）。

`src/routers/order.router.ts` を**新規作成**します（`src/routers` がなければ先にディレクトリを作る）。body の検証は [リクエストボディ](/ja/web/body) を見てください：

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

`partitionKey` は任意です。同じキーは同じパーティションに入り、同じ注文のメッセージは順序を保てます。渡さないときはクライアントが自分でパーティションを割り当てます。

どのパーティションへ書くかがはっきりしているなら、`partitionId` を渡します。`partitionKey` と同時に渡したときは `partitionId` が優先されます：

```typescript
await services.kafka.produce({
  topic: orderCreatedTopic,
  value: { orderId, amount },
  partitionId: 0, // [!code highlight]
});
```

### メッセージヘッダを載せる

トレース ID や電文バージョンのようなメタデータは業務 JSON に入れず、`headers`（文字列のキーと値）で別に載せます。消費側は `ctx.meta.headers` を読みます。header も後述の `maxMessageBytes` に算入されます。同じキーに複数の値があるとき、消費側は最後の一つだけを残します。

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

### 一度に複数条送る

同じリクエストで複数条を落とすときは、`produceMany` で一度に提出します（トピックごとにまとめる）。空配列を渡すとすぐ空リストを返します。受領の順番は broker の応答に沿い、入力の添字との対応は保証しません。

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

先に Web を起こします：

```bash
pnpm start
```

それから一発送ります（ポートは自分の `PORT` に合わせる）：

```bash
curl -X POST http://localhost:3000/orders \
  -H 'content-type: application/json' \
  -d '{"orderId":"a1","amount":99}'
```

成功時の応答は `{ "ok": true }` に近い形です。この段階では送り出せることだけを確認します。まだ消費者がいないとき、メッセージはトピックに留まり、次の手順を待ちます。Kafka が起きていないと、このリクエストは失敗します。

## どう処理するかを登録する

消費の書き方はルートに揃えます。先に `new KafkaConsumer({ groupId })`、それから `on(トピック, { action })`。`src/consumers/` に置くのがよく、トピックは上の `.topic.ts` から import します。

`src/consumers/order-created.consumer.ts` を**新規作成**します：

```typescript
// src/consumers/order-created.consumer.ts
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' }); // [!code focus:6]
consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`計上 ${ctx.value.orderId} ${ctx.value.amount}`);
  },
});
```

`groupId` は空文字にできません。同じ `groupId` の消費者はパーティションを分け合います。`action` の中の `ctx.value` はすでにトピックのルールで検証済みです。検証に失敗するとオフセットは提出されません。`ctx.logger` は `createKafkaService` に渡したそのインスタンスです。

`ctx.meta` はこのメッセージの位置とメタデータをまとめます：

- `topic`：トピック名
- `partitionId`：パーティション番号
- `offset`：そのパーティション内のメッセージ位置（文字列。大きな整数の精度落ちを避ける）
- `timestamp`：broker が付けるミリ秒タイムスタンプ（文字列）
- `partitionKey`：送信時に使ったパーティションキー（未設定なら `null`）
- `headers`：メッセージヘッダ（なければ空オブジェクト）

送信側が付けたトレース ID を読むときは `ctx.meta.headers['trace-id']` にアクセスします。

`ctx.recordKey` は `ctx` 最上位の安定した記録識別子で、形式は `groupId:topic:partitionId:offset`、たとえば `billing:order.created:0:9` です。そのうち groupId、topic、offset は URL エンコードされるので、コロンなどの特殊文字が入っても各段を見分けられます。同じ消費グループが同じ記録を再試行するとき、この値は変わりません。ログの関連付けや冪等の重複排除に使えます。業務の伝票番号でも、`partitionKey` でもありません。消費グループが違えば `recordKey` も違います。

同じインスタンスの中でトピック名は重複できません。ある環境で一時的にこのトピックを受けないときは、`on` に `disabled: true` を付けます。そのトピックは消費グループに登録されません：

```typescript
import { KafkaConsumer } from '@aomex/kafka';
import { orderCreatedTopic } from '@/topics/order-created.topic';
import { orderShippedTopic } from '@/topics/order-shipped.topic';

export const consumer = new KafkaConsumer({ groupId: 'billing' });

consumer.on(orderCreatedTopic, {
  action: async (ctx) => {
    ctx.logger.info(`計上 ${ctx.value.orderId}`);
  },
});

consumer.on(orderShippedTopic, {
  disabled: process.env.NODE_ENV === 'test', // [!code highlight]
  action: async (ctx) => {
    ctx.logger.info(`発送 ${ctx.value.orderId}`);
  },
});
```

単一トピック専用のミドルウェアは、この `on` の `mount` に書きます。書き方は下の「複数トピックで同じロジックを共有する」と同じで、作用範囲だけが狭いです。

`consume` はプロセス停止か処理失敗まで走り続けます。HTTP の action に書かないでください——リクエストが固まります。次の手順で Console 指令に置きます。

## Console 指令で走らせる

指令を一つ作り、消費者ディレクトリを `consume` に渡します。ディレクトリが export した `KafkaConsumer` は自動でマージされます。同じ `consume` の中のインスタンスは同じ `groupId` でなければなりません。指令の書き方は [指令ルート](/ja/console/commander) を見てください。

`src/commanders/kafka.cmd.ts` を**新規作成**します：

```typescript
// src/commanders/kafka.cmd.ts
import { Commander } from '@aomex/console';
import { services } from '@/services';

export const commander = new Commander({ prefix: 'kafka:' });

commander.create('consume', { // [!code focus:6]
  docs: { summary: 'Kafka 消費グループを起動する' },
  action: async () => {
    await services.kafka.consume('./src/consumers');
  },
});
```

ConsoleApp の mount にすでに `commanders('./src/commanders')` があることを確認します（スキャフォールドはたいてい掛け済み）。それからプロジェクト根で：

```bash
pnpm aomex kafka:consume
```

別の端末でまた `POST /orders` すると、請求プロセスが「計上 …」を出すのが見えます。処理関数が正常に戻ってから、次のオフセットを提出します（少なくとも一回：クラッシュ後に同じ1件をもう一度受け取ることがあるので、処理ロジックは再入可能にしてください）。`action` が例外を投げると提出せず、`consume` の Promise は拒否されます——このときは失敗として終了し、直してから再起動してください。黙ってオフセットを失わないためです。

ディレクトリに処理器が一つもないとき、`consume` はすぐ戻り、消費グループには入りません。

提出済みの位置がないとき、既定は**最新**から読みます（起動以降の新しいメッセージだけ）。過去を補うならこう変えます：

```typescript
await services.kafka.consume('./src/consumers', { fromBeginning: true });
```

すでに提出位置があるときは、提出箇所から続き、`fromBeginning` の影響は受けません。単一の `KafkaConsumer` やインスタンス配列も渡せます。ディレクトリ走査は必須ではありません——配列の各インスタンスは同じ `groupId` でなければなりません：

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

ここまでで、最小の使える経路は通りました。以下は本当に必要になったときに足す部分です。

## 複数トピックで同じロジックを共有する

複数トピックが先にトレースを出し、それから業務に入るときは、`middleware.kafka`（または `middleware.mixin`）を使います。`createKafkaService`、`KafkaConsumer`、単一トピック `on` の `mount` はこの二種類だけを受け、Web / Console のミドルウェアは入れられません。実行順：サービス級 → 消費グループ級 → トピック級。ミドルウェアの書き方は [ミドルウェア](/ja/core/middleware) を見てください。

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

`await next()` を忘れないでください。でないと `action` まで届きません。同じインスタンスで二本の `consume` を並行してはいけません。二つ目の消費グループが要るなら、もう一度 `createKafkaService` し、broker ログで見分けやすいように `clientId` を変えます。

サービス級ミドルウェアは `createKafkaService` の `mount` に書き、そのサービス配下のすべての消費に効きます：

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

## 本番クラスタへ繋ぐ

ローカルの平文 broker で足りるなら変えなくて構いません。[TLS](https://kafka.apache.org/documentation/#security) は接続を暗号化します。[SASL](https://kafka.apache.org/documentation/#security_sasl) は Kafka のアカウント認証です（ユーザー名とパスワード、またはトークン）。証明書と秘密鍵は PEM 文字列、Buffer、またはそれらの配列だけを受けます。`aws` 機構は現時点で未対応で、渡すと接続前に例外になります。

TLS だけ開き、システムの既定信頼チェーンを使う：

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

自己署名証明書ならオブジェクトを渡し、CA を載せます：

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

ユーザー名とパスワードは `plain` または `scram-sha-256` / `scram-sha-512` です。本番クラスタでは `scram-sha-512` がよくあります：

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

OAuth トークンを使うときは `oauthbearer` で、`{ value }` を返す関数を用意します：

```typescript
sasl: {
  mechanism: 'oauthbearer',
  oauthBearerProvider: async () => {
    return { value: await fetchKafkaAccessToken() };
  },
},
```

アカウントとパスワード、証明書パスは環境変数から読みます。[環境変数](/ja/core/env) を見てください。

接続タイムアウトと一回のリクエストタイムアウトは、配らなければクライアント既定に従います。ネットワークが遅い、または機房をまたぐときに大きくします。単位はミリ秒か読める時間です：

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

## トピックの自動作成、セッション、サイズ、確認レベル

これらのオプションはすべて `createKafkaService` ファクトリに書き、`brokers` / `clientId` / `logger` と同じ階層です。

ローカルで手間を省き、最初の読み書きで broker がトピックを自動作成してよいとき：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  allowAutoTopicCreation: true, // [!code highlight]
});
```

既定は `false` です。本番ではトピックを先に作り、アプリのアカウントにトピック作成権限を持たせないでください。

消費グループのセッションタイムアウトの既定は `'30s'` です。タイムアウト内にハートビートがないと、broker はこの消費者が落ちたとみなし、パーティションを再割り当てします。1件の処理が長くなり得るときはセッションタイムアウトを大きくし、ハートビート間隔がセッションタイムアウトより小さいことを保証します：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  sessionTimeout: '45s', // [!code highlight]
  heartbeatInterval: '10s',
});
```

`heartbeatInterval` を配らないときは `min(3s, sessionTimeout / 3)` です。`0` 以下にすると、このライブラリは間隔どおりの能動ハートビートをしなくなります。クライアント自身のセッションハートビートは続きます。ハートビート間隔がセッションタイムアウト以上だと、サービス作成時に例外になります。

1件のメッセージ（値 + パーティションキー + header）の既定上限は 1 MiB（`1_048_576` バイト）です。超えると送信も消費も拒否します。業務電文がもっと大きいときに調整します：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  maxMessageBytes: 2 * 1024 * 1024, // [!code highlight]
});
```

冪等プロデューサは既定でオン（`idempotent: true`）です。このとき `acks` は `-1` でなければなりません（全レプリカの確認を待つ）。でないとサービス作成時に例外になります。既定の組み合わせは次のとおりで、普通は変えません：

```typescript
export default createKafkaService({
  brokers: ['127.0.0.1:9092'],
  clientId: 'shop',
  logger,
  idempotent: true, // [!code highlight]
  acks: -1,
});
```

`acks: 1` は leader だけを待ちます。`acks: 0` は送り出したあと確認を待ちません（`produce` は空配列を返す）。この二つはどちらも冪等を同時に切る必要があります：

```typescript
export default createKafkaService({
  brokers: ['kafka.example.com:9092'],
  clientId: 'shop-fast-ack',
  logger,
  idempotent: false, // [!code highlight]
  acks: 1,
});
```

`acks: 0` のとき、broker に問題があってもこちらでは気づかないことがあります。捨ててよいログ流にだけ向きます。

## エンコードを変える

メッセージの既定は JSON です。サイト全体を別のバイト形式に変えるときは、`encode` / `decode` の対を同時に渡し、両側は互いに逆でなければなりません。`encode` の結果も `maxMessageBytes` の制限を受けます：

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

片方だけ変えると、消費側の解析が失敗し、メッセージは提出されません。

トピックフィールドの検証は [バリデータ](/ja/validators/)、消費指令の書き方は [指令ルート](/ja/console/commander) を見てください。
