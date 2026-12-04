---
outline: deep
---

# マルチノード Hub

Hub は「誰がどのルームにいるか」と「ブロードキャストをどう扇ぐか」を覚えています。デフォルトのメモリ Hub が知るのは**この Node プロセス内**の接続だけです——ローカル開発ならそれで十分です。

いつ Redis Hub に差し替える？

- 本番で複数 Web レプリカがあり、ユーザーが別マシンに当たることがある
- Console（や別プロセス）から `ws.room(...).send` し、Web 上のブラウザ接続へ届けたい

トランスポート（ws / Socket.IO）と Hub は**別物**です：クライアントプロトコルを変えても Hub を変える必要はありません；マルチノードだけ Hub を変えます。

メッセージはベストエフォートです：Redis `PUBLISH` が成功しても、全マシンで扇ぎ終わったとは限らず、ブラウザに表示されたとも限りません。

## デフォルトのまま：MemoryHub

`hub` を渡さないとメモリ実装が使われます。単機・ローカル検証はこのまま——入口ページの `new WebsocketApp({ ... })` ですでにこの状態です。

制限を覚えておいてください：プロセス A の `room().send` は、プロセス B 上の接続には**届きません**。Web と Console が別プロセスなら、Console 側でどれだけ send してもブラウザは受け取れません。

## マルチノード：RedisHub

```bash
pnpm add @aomex/websocket-redis-hub
```

各マシンはローカルで「どの接続がどのルームか」を保持し、マシンをまたぐブロードキャストは Redis Pub/Sub です。そのルームにローカル参加者がいなくなると対応チャンネルの購読をやめ、空購読を避けます。

`host` / `port` / パスワードなどはいつもの ioredis 設定と同じです。複数プロジェクトが同じ Redis を使うときは `channel`（Pub/Sub プレフィックス、デフォルト `aomex:websocket:hub`）を必ずユニークにしてください。`fanoutBatchSize` はローカルで一度に扇ぐ接続数で、通常は触りません。

```typescript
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

実チャンネルは `{prefix}:a`（全員向け）と `{prefix}:r:{ルーム名}` です。**相互に届けたい全プロセス**（各 Web レプリカ、プッシュする Console）が同じ Redis・同じ `channel` プレフィックスである必要があります。

::: warning
Socket.IO トランスポートでも、Socket.IO 公式の Redis adapter は**掛けないでください**。ルームとブロードキャストは aomex の `hub` だけを信じます。二重構成は地雷です。
:::

## Console から別プロセスでプッシュ

入口ページと同じ型：`ws` を単独ファイルで export；Web プロセスだけ `attach`；Console は**import のみ、絶対に attach しない**。両方のコンストラクタに同じ `RedisHub` 設定を渡します：

```typescript
// Console 指令里
import { ws } from '@/ws';

await ws.room(`order:${orderId}`).send('order.updated', order);
await ws.all.send('system.notice', { text: '今晚 23:00 维护' });
```

送信前に Hub の準備完了を待ちます。その時点でオフラインのクライアントには届きません——次回ページを開いたとき HTTP で状態を揃えれば足ります。

## 次のステップ

- [アプリケーション入口](/ja/websocket/) —— attach とプッシュの書き方
- [トランスポート層](/ja/websocket/transport)
- [マルチプロセスとスケール](/ja/advanced/cluster)