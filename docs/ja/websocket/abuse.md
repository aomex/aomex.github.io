---
outline: deep
---

# 不正利用対策

リアルタイム通路での探りは、よく、あるべきでないイベント名を乱発することです。たとえば `admin.destroy`、`debug.dump`。普通の人のフロントはこれらを送りません。[リクエストレート制限](/ja/websocket/rate-limit) が止めるのは、送りすぎです。不正利用対策が止めるのは、境界を探っていることです。

`@aomex/abuse` は方針ごとに数え、枠が満ちると **IP を封鎖**します。WebSocket 側は二つのことをします。

1. この IP がすでに封鎖されているかを見る。HTTP 側で封鎖した人も、こちらも拒否します。
2. `socket-events` 方針で囮イベントを数え、枠が満ちるとこの IP を封鎖します。

封鎖の状態は HTTP 側と同じ一本です。同じ `Abuse` インスタンス、同じ `store`。Web のハニーポットが封鎖した IP は、WebSocket につないでも拒否されます。握手の IP は Web アプリケーション上の `proxyIP` に依存し、設定を間違えると別人を封鎖します。

このページは WebSocket の `abuse.socket()` だけを扱います。HTTP パスのハニーポット、ステータスコードでの累積は [濫用防護（Web）](/ja/web/security/abuse) です。

先に [アプリケーション入口](/ja/websocket/) で WebSocket を動かしてください。カウントも封鎖も [`Caching`](/ja/core/cache) に置きます。手元は memory、複数レプリカでは Redis アダプタに替えます。HTTP アプリですでに `new Abuse(...)` した一本があるなら、同じインスタンスを再利用し、もう一度 new しないでください。そうしないと、両方の封鎖が合いません。

## インストール

```bash
pnpm add @aomex/abuse @aomex/cache
```

本番で Redis に封鎖を置くときは、対応する Redis アダプタも入れます。[キャッシュ](/ja/core/cache) を見てください。

## 先にイベント名のハニーポットを載せる

`new Abuse(...)` で得られるのはサービスで、そのまま `mount` には入れられません。WebSocket 側では **`abuse.socket()`** を呼び、`channels('./src/channels')` の前に載せます。

呼ぶ前に、いまのファイルで `@aomex/websocket` が使える必要があります。通常はすでに `import { WebsocketApp, channels } from '@aomex/websocket'` しています。

囮イベントを `socket-events` 方針の `events` に書きます。

- 普通の文字列：受信イベント名と完全に一致する必要がある
- `*` 付きの文字列：イベント名をワイルドカードで照合する
- 正規表現：イベント名を全体で照合する

`events` は空にできず、`Abuse` を作るときに検査します。`limit` は正の整数でなければなりません。`window` / `blockFor` は長さで、`'1 hour'`、`'1 day'` と書けます。

下の例は、先に動かすために `src/ws.ts` に単独で置けます。プロジェクトにすでに `src/middleware/abuse.md.ts` があり `abuse` を export しているなら、そこから import するよう変え、`strategies` に `socket-events` が含まれていることを確認してください。

```typescript
// src/ws.ts
import { Abuse } from '@aomex/abuse';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const abuse = new Abuse({
  store: cache,
  strategies: [
    { // [!code focus:7]
      strategy: 'socket-events',
      events: ['admin.destroy', 'debug.*', /^internal\./],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
});

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  transport: new WsTransport(),
  mount: [
    abuse.socket(),
    channels('./src/channels'),
  ],
});
```

`limit: 1` は、この IP が窓の中で囮に 1 回当たると封鎖する、という意味です。`window: '1 hour'` はカウントの窓です。`blockFor: '1 day'` はどれだけ封鎖するかです。手元で確かめるときは、先に `blockFor` を `'1 minute'` にし、自分を一日封鎖しないようにできます。

起動したあと、ブラウザでつなぎ、わざと囮イベントを一件送ります。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log('メッセージ', JSON.parse(String(ev.data)));
};
socket.onclose = (ev) => {
  console.log('切断', ev.code, ev.reason);
};
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'admin.destroy', data: {} }));
};
```

できたときは、先に `{ event: 'error', data: { message: 'アクセスが拒否されました' } }` が見えます。言語が日本語でないときは文言が変わります。そのあと接続が閉じます。標準 WebSocket では、クローズコードは **1008** です。続けて `new WebSocket(...)` でもう一度つなぐと、また拒否されて切断されるはずです。

普通のイベント（たとえば `ping`）は、封鎖されていないあいだ、これまでどおり Channel に入るはずです。

`abuse.socket()` は `channels()` の前に載せる必要があります。後ろに載せると、囮イベントがすでに業務に入った、または未知のイベントとして捨てられ、カウントが合いません。

ワイルドカードと正規表現は広く書きすぎないでください。たとえばすべてのイベントに当たる正規表現は、普通のチャットも探りとして数えます。囮のイベント名は、フロントが永遠に送らない名前にしてください。

## 封鎖されたあと何が返るか

IP がすでに封鎖されている、または `socket-events` がちょうど枠に達したとき：先に `{ event: 'error', data: { message } }` を返し、そのあと切断します。封鎖は接続を切ります。レート制限の上限超過は接続を開いたままにします。この二系統の期待を混ぜないでください。

既定の `message` は「アクセスが拒否されました」です。文言を替えるときは、`.socket()` に `errorMessage` を書きます。この文は error フレームにも出て、クローズ理由にも使われます。長すぎると切り詰められます。

`bypass` が `true` を返すと検査を飛ばします。手元や監視のプローブに向きます。

```typescript
mount: [
  abuse.socket({ // [!code focus:6]
    bypass: (ctx) => {
      return ctx.client.request.ip === '127.0.0.1';
    },
    errorMessage: 'アクセスを制限しています',
  }),
  channels('./src/channels'),
],
```

手元で封鎖を確かめるときは、`bypass` をオンにしないでください。そうしないと、いくら囮を送っても封鎖されません。`bypass` は Promise を返せます。

Socket.IO 転送でも、先に `error` を受け取ってから切断されますが、クライアントはクローズコード 1008 を取れないことがあります。[転送層](/ja/websocket/transport) を見てください。

## Channel の中で業務の不正利用を報告する

ハニーポットが捕まえられるのは、囮イベントを送ったときだけです。連打、クレデンシャルスタッフィングのようなものは、業務が自分で判断します。`Abuse` を作るときにすでに `ip-abuse` 方針を設定しているなら、Channel の処理関数から同じ API を呼べます。

`ip-abuse` は枠が満ちると IP を封鎖します。方針のフィールドは HTTP 側と同じで、詳細は [濫用防護（Web）](/ja/web/security/abuse) です。下は WebSocket の処理関数でどう報告するかだけを示します。

先に `Abuse` を作る場所に方針を足し、`socket-events` と同じ `strategies` 配列に書きます。

```typescript
{
  strategy: 'ip-abuse',
  reason: 'chat-spam',
  limit: 20,
  window: '1 hour',
  blockFor: '1 day',
},
```

続けて Channel で報告します。`ctx.client.request.ip` は握手の時点であります。

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';

export const channel = new Channel();

channel.on('chat.send', {
  mount: [payload({ text: rule.string() })],
  action: async (ctx) => {
    if (ctx.payload.text.includes('http://spam.example')) {
      await abuse.ipAbuse(ctx.client.request.ip, 'chat-spam'); // [!code highlight]
    }
    await ctx.send('chat.ack');
  },
});
```

`reason` は方針で宣言した `reason` と一致している必要があります。そうしないと「未知の IP 乱用理由」と例外になります。報告回数が窓の中で `limit` に達したあと、この IP がどのイベントを送っても封鎖の流れになります。`error` を返して切断します。

ある IP をすぐ手で封鎖したいときは、Console コマンドや切り分けスクリプトから、同じ `abuse` を直接呼びます。たとえば `src/commanders/abuse-block.cmd.ts` を新規作成します。

```typescript
// src/commanders/abuse-block.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('abuse:block', {
  docs: { summary: 'IP を手で封鎖または解除する' },
  mount: [
    options({
      ip: rule.string(),
      undo: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => { // [!code focus:10]
    if (ctx.options.undo) {
      await abuse.unblockIP(ctx.options.ip);
      logger.info(`unblocked ${ctx.options.ip}`);
      return;
    }
    await abuse.blockIP(ctx.options.ip, '1 day');
    const blocked = await abuse.isIPBlocked(ctx.options.ip);
    logger.info(`blocked=${blocked} ip=${ctx.options.ip}`);
  },
});
```

プロジェクトルートで `pnpm aomex abuse:block --ip 203.0.113.10` を実行します。成功するとログに `blocked=true` が出ます。もう一度 WebSocket につなぐと、先に `error` を受け取ってから切断されるはずです。解除：`pnpm aomex abuse:block --ip 203.0.113.10 --undo`。これらの API は HTTP 側と同じ一本です。`reason` が方針と合わないと「未知の IP 乱用理由」と例外になります。手での `blockIP` は `socket-events` のカウントを通りません。

## 複数レプリカ

封鎖のカウントは、各 Web プロセスが同じデータを見える必要があります。だから `store` は共有 Redis の `Caching` を使います。単機の memory でだけ数えていると、マシンを替えると封鎖していないように見えます。

送りすぎるが、イベント名は普通、というときは、引き続き [リクエストレート制限](/ja/websocket/rate-limit) を使います。両方同時に載せられ、どちらも `channels()` の前に置きます。
