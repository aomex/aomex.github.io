---
outline: deep
---

# 複数マシン Hub

Hub が覚えるのは、誰がどのルームにいるか、そしてブロードキャストをどうそれらの人へ届けるかです。既定のメモリ Hub は、**いまのこの Node プロセス**の中の接続しか知りません。手元でサービスを一本だけ起動するなら、これで十分です。

次の二つのときは、Redis Hub に替える必要があります。

- 本番で Web のレプリカが複数あり、ユーザーが別のマシンにつながることがある
- Console やほかのプロセスも `ws.room(...).send` し、Web プロセス上でまだつながっているブラウザへ送りたい

[Redis](https://redis.io/docs/latest/) はよく使うインメモリデータベースです。ここで使うのはその [Publish / Subscribe](https://redis.io/docs/latest/develop/pubsub/) です。あるマシンが「このルームへ送れ」と出し、ほかのマシンが受け取って、自分側の接続へ送ります。aomex の Redis Hub は [ioredis](https://github.com/redis/ioredis) で Redis につなぎます。

転送層（標準 WebSocket または Socket.IO）と Hub は分けて設定します。クライアントのプロトコルを替えても Hub は替えなくて構いません。複数マシンにするときだけ Hub を替えます。

単機では、先に [アプリケーション入口](/ja/websocket/) で WebSocket を動かしてください。プロセスをまたいで送るときは、手元またはサーバーに、届く Redis が一つある必要があります。まだ入れていなければ、Docker で先に一つ起こせます（[Docker](https://docs.docker.com/) がすでに入っていること）。

```bash
docker run --name aomex-redis -p 6379:6379 -d redis:7
```

コンテナが動いているのが見えたら、手元の `127.0.0.1:6379` を下の例に使えます。本番では自分の Redis の住所、パスワード、DB 番号に替えてください。開発用のパスワード無しインスタンスを公開網に出さないでください。

送信はこれまでどおりベストエフォートです。Redis が publish 成功と出しても、すべてのマシンが送り終わったことにはならず、ブラウザが表示したことにもなりません。大事な状態は保存し、クライアントは HTTP で揃えてください。

## 単機ではメモリ Hub のまま

`hub` を渡さないと、自動でメモリ実装を使います。単機、手元のつなぎ込みでは、`src/ws.ts` に `hub` を書かなくて構いません。

制限は覚えておいてください。プロセス A で `room().send` しても、プロセス B 上の接続には届きません。Web と Console が二つのプロセスなら、Console でいくら send しても、ブラウザは受け取れません。

手元で一回の扇状送信に何本の接続を書くかを、はっきり変えたいときは、メモリ Hub を手で渡せます。普通は触りません。

```typescript
import { MemoryHub, WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  transport: new WsTransport(),
  hub: new MemoryHub({ fanoutBatchSize: 256 }), // [!code highlight]
  mount: [channels('./src/channels')],
});
```

`fanoutBatchSize` の既定は `256` です。ルームの人が特に多いとき、フレームワークは手元の接続へ分けて書き、一度に埋め尽くさないようにします。数字が大きいほど、一回に多く送ります。計測データが無いときは既定のままにしてください。

## 複数マシン：RedisHub に替える

インストール：

```bash
pnpm add @aomex/websocket-redis-hub
```

各マシンは、これまでどおり手元で「このマシンにどの接続があり、それぞれどのルームにいるか」を持ちます。マシンをまたぐブロードキャストは Redis を通ります。あるルームにこのマシンの人がいなくなったら、そのルームのマシン間メッセージの受信を止め、空の購読を避けます。

`src/ws.ts` を開き、`hub` を渡します。

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { RedisHub } from '@aomex/websocket-redis-hub';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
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

`host` / `port` / `password` / `db` は、普段 ioredis を設定するのと同じです。オプションの一覧は [ioredis RedisOptions](https://github.com/redis/ioredis/blob/main/API.md) です。手元の Redis にパスワードが無いときは、`password` のこの行を消してください。

`channel` は publish/subscribe のチャンネル**プレフィックス**で、既定は `aomex:websocket:hub` です。複数のプロジェクトが一つの Redis を共用するときは、ぶつからない名前に必ず替えてください。そうしないと、二つのプロジェクトのブロードキャストが混線します。実際のチャンネルは `{プレフィックス}:a`（全員へ）と `{プレフィックス}:r:{ルーム名}`（ある一つのルームへ）です。

つながる必要のあるすべてのプロセス（各 Web レプリカ、送りたい Console）は、同じ Redis、同じ `channel` プレフィックスを使う必要があります。一台がプレフィックスを間違えると、その一台はほかのブロードキャストを受け取れません。

`fanoutBatchSize` の意味はメモリ Hub と同じで、既定は `256` です。上の例で `512` と書いたのは、変えられることのデモで、必須ではありません。

Socket.IO 転送を使っていても、Socket.IO 公式の Redis adapter は載せないでください。ルームとブロードキャストは aomex の `hub` だけを見ます。二系統重ねると地雷になります。

`new RedisHub(...)` を作った時点では、まだすぐには Redis につながりません。初めて誰かが WebSocket につながるか、初めて `room().send` したときに、つなぎに行きます。Redis が起きていないと、握手や送信が失敗し、ログに転送または Hub 初期化関連のエラーが見えます。

`src/ws.ts` を変えたら HTTP 入口を再起動します。ブラウザはこれまでどおりの住所でつなぎます。単機なら、入室もチャットも、Hub を替える前と同じく使えるはずです。差が出るのは、二つ目のプロセスが送り始めたときです。

## 二つのプロセスで、マシンをまたぐ送信を確かめる

単機の開発では、ターミナルを二つ開き、「Web」と「もう一つの送信プロセス」をまねできます。両方の `src/ws.ts` は同じ Redis 設定である必要があります。

1. ターミナル A：これまでどおり HTTP 入口を起動する（すでに `attach`）。
2. ブラウザがつなぎ、あるルーム、たとえば `lobby` へ `join` する。
3. ターミナル B：もう一度 `attach` しない。同じポートで `listen` もしない。小さなスクリプトで import して送るだけにする。

先に Channel の中で、すでに誰かが `lobby` に入れることを確認します。そのあとプロジェクトルートに一時ファイル `scripts/push-lobby.ts` を作ります。

```typescript
// scripts/push-lobby.ts
import { ws } from '../src/ws';

await ws.room('lobby').send('system.notice', { text: '別のプロセスから' });
```

プロジェクトルートで実行します。

```bash
node --import tsx/esm scripts/push-lobby.ts
```

Console の正式な書き方は次の節です。ここではこう見えるようにします。二つ目のプロセスにはブラウザ接続が無いが、Redis とプレフィックスが一致していれば、ターミナル A 上のブラウザは `system.notice` を受け取れる。

ブラウザが反応しないときは、この順で見てください。

| 現象 | 先に見ること |
| --- | --- |
| 二つ目のプロセスが送った瞬間に Redis へつながらないと出る | Redis が起動していない、または host / port / パスワードが違う |
| 二つ目のプロセスはエラーを出さないが、ブラウザにメッセージが無い | ブラウザがそのルームへ `join` していない、または両方の `channel` プレフィックスが一致していない |
| 単機のチャットは正常で、Redis に替えたら全部止まる | Redis の住所が違う、またはファイアウォールが 6379 を止めている |

そのときオンラインでないクライアントは受け取れません。次にページを開いたら、HTTP で状態を揃えれば足ります。

## Console からプロセスをまたいで一通送る

入口のページと同じやり方です。`ws` は独立したファイルから export します。Web プロセスが `attach` を担当します。Console は **import だけ、絶対に attach しない**。両方を作るときに同じ `RedisHub` 設定を渡し、通常は同じ `src/ws.ts` です。

Console コマンドの `action` の中で：

```typescript
// たとえば src/commanders/notify.cmd.ts
import { ws } from '@/ws';

await ws.room('lobby').send('system.notice', { text: '今夜 23:00 にメンテナンスします' });
await ws.all.send('system.notice', { text: '今夜 23:00 にメンテナンスします' });
```

送る前に Hub の準備ができるまで待ちます。Console 入口でコマンドを書く方法は [Console アプリケーション入口](/ja/console/) と [コマンドルーティング](/ja/console/commander) です。

`src/cli.ts` やコマンドファイルの先頭で `ws.attach(...)` を呼ばないでください。Console プロセスには、ブラウザ向けのその HTTP Server が無く、attach しても合いません。

## 手元のスナップショットに増える数字

Redis Hub に替えたあと、`await ws.stats()` の `subscribedRooms` はもう常に `0` ではなく、手元がいま受け取っているルームチャンネルの数になります。`onMetric` にも `publish`、`subscribe`、`unsubscribe` が出ることがあります。これらはどれも手元からの見え方で、クラスタの全マシンを足したものではありません。

## 複数プロセスの起こし方

複数レプリカ、PM2、`clusterListen` の選び方は [マルチプロセスとスケールアウト](/ja/advanced/cluster) です。どれを使っても、「送るプロセス」と「ブラウザ接続を握っているプロセス」が同じでなければ、Redis Hub が要ります。

attach と送信の書き方は、引き続き [アプリケーション入口](/ja/websocket/) が正です。プロトコルのつなぎ方は [転送層](/ja/websocket/transport) です。
