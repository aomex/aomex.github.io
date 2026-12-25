---
outline: deep
---

# WebSocket アプリケーション入口

普通の HTTP は一問一答です。ブラウザがリクエストを送り、応答を待ち、その往復で終わります。チャット、注文の状態、共同編集のカーソルのような場面では、接続をずっと張り、サーバーがいつでも、まだオンラインの人へ新しいメッセージを送れます。

[WebSocket](https://developer.mozilla.org/ja/docs/Web/API/WebSocket) はそのためです。ブラウザとサーバーが先に握手し、そのあと双方が自分からメッセージを送れます。aomex では `WebsocketApp` がこのリアルタイム通路を担当します。[Web アプリケーション](/ja/web/) と同列で、インスタンスを別に作り、**同じ** HTTP ポートに載せます。クライアントはイベント名で業務に入ります。書き込みが成功したあと、普通の HTTP ルートも同じインスタンスを呼び、まだつながっている人へメッセージを送れます。

このページを最後までやると、手元で `ws://localhost:3000/ws` に接続し、`ping` を送り、ブラウザのコンソールで `pong` を見られます。

送信はベストエフォートです。`await ws.room(...).send(...)` が終わったことは、フレームワークが外へ書いた（複数マシンなら Redis へ渡した）ことだけを意味します。相手が受け取ったとは限りません。自動再送も、オフラインの受信箱もありません。大事なデータはこれまでどおり保存してください。クライアントが再接続したら、HTTP で欠けた状態を取り戻します。

初めてリアルタイム通路をつなぐときは、先に次を確認してください。

- 手元に Node.js が入っていること。要件は [クイックインストール](/ja/starting/installation)。
- すでに起動できる aomex の Web プロジェクトがあること。まだなら、先に [Web アプリケーション入口](/ja/web/) を進めてください。
- プロジェクトに `src/services/logger.service.ts` があり、`logger` を export していること。無ければ [ログ](/ja/core/logger) に沿って先に作ってください。Web と WebSocket は**同じ**インスタンスを渡します。

このあとのコマンドは、すべてプロジェクトルートで実行します。

## リアルタイム関連のパッケージを入れる

入門では、ブラウザ内蔵の WebSocket プロトコルを使います。

```bash
pnpm add @aomex/websocket @aomex/websocket-ws-transport
```

- `@aomex/websocket`：`WebsocketApp`、Channel、ルームへの送信はここから来ます。
- `@aomex/websocket-ws-transport`：標準の WebSocket で転送します。対応するライブラリは [ws](https://github.com/websockets/ws) です。普段は `new WsTransport()` を設定するだけです。

フロントがすでに [Socket.IO](https://socket.io/docs/v4/) を使っているときは、転送層を別のパッケージに替えます。[転送層](/ja/websocket/transport) を見てください。このページでは、まず標準プロトコルを動かします。

## WebsocketApp を別に作り、export する

`WebsocketApp` は独立したファイル `src/ws.ts` に置き、`export` します。HTTP 入口がポートへ載せます。ルートも Console コマンドも、この一本を `import` します。ファイルごとに `new` すると、送信が、すでに接続している人と合いません。

まだ `src/ws.ts` が無ければ、このファイルを新規作成し、下のブロックを丸ごと貼ってください。

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({ // [!code focus:7]
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  path: '/ws',
  transport: new WsTransport(),
  mount: [channels('./src/channels')],
});
```

`logger`、`language`、`transport` はどれも必須で、抜けるとコンパイラが止めます。`mount` は、ミドルウェアや Channel をアプリに載せる仕組みです。ここでの `channels('./src/channels')` は、`src/channels` ディレクトリの各 Channel ファイルを載せます。Channel はイベント名ごとにメッセージを処理するコードです。書き方は次の節です。

`src/ws.ts` のモジュール先頭で `ws.attach(...)` を書かないでください。Console コマンドもこの `ws` を import します。import しただけで attach すると、Console プロセスも HTTP のアップグレードを取りに行き、送信が合いません。attach は HTTP 入口にだけ書きます。

## pong を返す Channel を書く

アプリだけでは足りません。クライアントが送ってきたイベントを、誰かが処理する必要があります。対応する Channel が無いと、既定では未知のイベントを黙って捨て、コンソールには何も出ません。

ディレクトリ `src/channels` を新規作成し（まだ無ければ）、続けて `src/channels/ping.channel.ts` を作ります。

```typescript
// src/channels/ping.channel.ts
import { Channel } from '@aomex/websocket';

export const channel = new Channel();

channel.on('ping', {
  action: async (ctx) => {
    await ctx.send('pong', { at: Date.now() });
  },
});
```

ファイル名は `*.channel.ts` を勧め、`export const channel` してください。`channels('./src/channels')` はこのディレクトリを走査し、`Channel` インスタンスだけを集めます。入室やチャットのより詳しい書き方は [イベントルーティング](/ja/websocket/channel) です。

## HTTP ポートに載せる

WebSocket は、自分でもう一つのポートを待ちません。Web の HTTP Server を借りてプロトコルをアップグレードします。ブラウザは先に普通の HTTP を歩き、そのあと WebSocket に替えます。だからプロセス入口は、もう `app.listen(3000)` 一本で済ませず、次のように変えます。

1. `app.http({})` で、まだポート待ちを始めていない Server を取る
2. `ws.attach(app, server)` を呼び、アップグレードを載せる
3. それから `server.listen(3000)`

`src/web.ts`（またはプロジェクトで本当に HTTP を起動しているファイル）を開き、下のように変えてください。元の `mount` やミドルウェアは残して構いません。消す行はマイナス、足す行はプラスで示します。

```typescript
// src/web.ts —— 本当に HTTP を起動する入口
import { routers, WebApp } from '@aomex/web';
import { ws } from '@/ws'; // [!code ++]
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.on('exit', (code) => {
  process.exit(code);
});

if (import.meta.main) {
  app.listen(3000, () => { // [!code --]
    console.log('HTTP サーバーを起動しました'); // [!code --]
  }); // [!code --]
  const server = app.http({}); // [!code ++]
  ws.attach(app, server); // [!code ++]
  server.listen(3000, () => { // [!code ++]
    console.log('HTTP + WebSocket を起動しました'); // [!code ++]
  }); // [!code ++]
}
```

`attach` は `listen` の**前**でなければなりません。同じ `ws` は attach を一度だけできます。もう一度呼ぶと例外になり、文言は「WebsocketApp は既に attach されています」のようなものです。実際の文言は `language` に従います。

`app.http({})` は Server を作るだけで、まだポートを占有しません。`listen` して初めて外に出ます。Web 入口の `listen` / `http` のほかのオプションは [Web アプリケーション入口](/ja/web/) を見てください。

`import.meta.main` は、ほかのファイルが `src/web.ts` を import したときに、副作用でサーバーが起きてポートを取るのを避けるためです。この入口ファイルを直接実行すると条件が真になり、サービスはこれまでどおり起きます。

プロセスが停止シグナルを受け取ると、フレームワークは HTTP を閉じ、WebSocket 接続も切って片付け、最後に `exit` を発火します。自分でもう一式の掃除を書く必要はありません。

## 起動し、ブラウザでつなぐ

プロジェクトルートで起動します。

```bash
node --import tsx/esm --watch src/web.ts
```

スキャフォールドで `pnpm start` がすでに用意されていれば、プロジェクト自身の起動コマンドでも構いません。ターミナルには「HTTP + WebSocket を起動しました」のような文が出るはずです。

任意のページ（たとえば `http://localhost:3000`）を開き、F12 で開発者ツールを出し、Console に切り替え、下のスクリプトを貼って Enter します。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  console.log('接続しました');
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
socket.onmessage = (ev) => {
  console.log('受信', ev.data);
};
socket.onerror = () => {
  console.log('接続に失敗しました。パス、ポート、attach 済みかを確認してください');
};
```

できたときは二行見えます。先に「接続しました」、続けて `受信 {"event":"pong","data":{"at":1730000000000}}` のような行です。`at` はサーバーの現在時刻で、数字は毎回違います。

設定を間違えたときのよくある現象です。

| 見えるもの | だいたいの原因 |
| --- | --- |
| コンソールが WebSocket 接続失敗と出す | 起動していない、ポートが違う、`path` を変えたのに住所を変えていない、または `attach` を忘れている |
| 接続できたのに `ping` を送っても返事が無い | Channel が載っていない、イベント名が `ping` ではない、またはフレームが `{ event, data }` という JSON ではない |
| ブラウザが握手拒否を出す | `verify` が `false` かステータスコードを返した。後の「握手のときに先に止める」を見てください |

標準 WebSocket の約束：各フレームは JSON で、文字列の `event` が必ずあり、`data` がこの回のペイロードです。イベント名は `channel.on('ping', ...)` と一字一句同じである必要があります。

## クライアントはどこへつなぐか、フレームはどんな形か

`path` が、ブラウザの接続先を決めます。既定は `/ws` です。変えたら、接続住所も一緒に変えます。

```typescript
path: '/realtime',
```

このときブラウザは `new WebSocket('ws://localhost:3000/realtime')` と書きます。パスを直し忘れると、握手は合わず、接続は起きません。

あとで Socket.IO 転送に替えると、ブラウザは原生の `WebSocket` を使えず、Socket.IO クライアントに替えます。[転送層](/ja/websocket/transport) を見てください。

## 必須項目：ログ、言語、転送

この三つを書き漏らすと、TypeScript がすぐにエラーになります。

**`logger`**：Web / Console と同じ `Logger` を渡します。転送の初期化失敗、ルームへメッセージを送るときのエラーは、ここへ書きます。HTTP と Console が二つのプロセスなら、それぞれのアプリを作るときに、そのプロセスの logger を渡します。

**`language`**：この接続上のフレームワーク文言を担当します。握手失敗、不正なフレームのクローズ理由、検証失敗やレート制限のときに返す言葉も含みます。管理画面、社内、言語が一つだけのときは、`fixed` がいちばん手間が少ないです。

```typescript
language: { mode: 'fixed', language: 'ja-JP' },
```

複数のクライアントへ公開し、握手のリクエストヘッダーで言語を選びたいときは `dynamic` にし、合わないときの `fallback` を付けます。

```typescript
language: {
  mode: 'dynamic', // [!code highlight]
  header: 'accept-language',
  fallback: 'ja-JP',
},
```

`header` の既定は `accept-language`（`q` で並べ替え）です。アプリ独自のヘッダーなら `x-language` と書けます。言語コードは `ja-JP`、`en-US` のようにハイフン付きで書きます。

**HTTP ルート**の中で `ws.room().send()` を呼ぶときは、その回の HTTP リクエストの言語に従います。ある長い接続が握手したときの言語ではありません。

**`transport`**：握手のアップグレードと、各フレームの送受信を担当します。入門では `new WsTransport()` で足ります。Socket.IO に替えるときはこの一行だけ替え、Channel の業務は動かしません。

## 転送とルームは別々に担当する

二つのことを分けて設定します。

- `transport` は必須。クライアントがどのプロトコルでつなぐか、フレームをどう符号化するか。
- `hub` は省略可。誰がどのルームにいるか、ブロードキャストをどう扇状に出すか。

`hub` を渡さないときは、既定がメモリ実装です。ルームとブロードキャストは**いまのこの Node プロセス**の中だけで効き、単機の開発では十分です。複数レプリカに乗る、または Console プロセスも、Web 上でまだつながっている人へ送りたい、というときに Redis Hub へ替えます。[複数マシン Hub](/ja/websocket/hub) を見てください。

転送を替えても Hub は替えなくて構いません。複数マシンにするときだけ Hub を替えます。Socket.IO を使っていても、Socket.IO 付属の Redis adapter は載せないでください。ルームは aomex の Hub だけを見ます。

## 握手のときに先に止める

接続がアップグレードしようとするとき、`verify` で粗い門を置けます。引数は普通の Web リクエストオブジェクトで、Cookie、リクエストヘッダー、IP を読めます。

- `true` を返す：通す
- `false` を返す：拒否、HTTP 403
- ステータスコード（たとえば `401`）を返す：そのコードで拒否

あるイベントに権限が要るか、という細かさは、Channel の mount に置くほうが向きます。`verify` は、つながれるかどうかだけを止めます。

このブロックを `src/ws.ts` の `new WebsocketApp({ ... })` に足してください。

```typescript
export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  transport: new WsTransport(),
  verify: (request) => { // [!code focus:3]
    return request.cookies['sid'] ? true : 401;
  },
  mount: [channels('./src/channels')],
});
```

`sid` Cookie が無いと、ブラウザのコンソールに接続失敗が見えます。手元の切り分けでまだログインを作っていないときは、先に `verify` を載せないでください。そうしないと、attach の書き方が悪いと勘違いします。

`verify` は Promise も返せます。先にセッションを調べてから通すかを決められます。

```typescript
verify: async (request) => {
  const sid = request.cookies['sid'];
  if (!sid) {
    return 401;
  }
  return true;
},
```

## グローバル mount：先にミドルウェア、最後に Channel

`mount` は `WebApp.mount` と同じで、順に実行するキューです。通常は最後に `channels('./src/channels')` を載せ、その前にアクセスログ、レート制限、不正利用の検査を載せられます。ここには WebSocket 用のミドルウェアだけを載せ、HTTP 専用のミドルウェアは入れないでください。

```typescript
mount: [
  // アクセスログ、レート制限、不正利用対策
  channels('./src/channels'),
],
```

対応するページ：

- [アクセスログ](/ja/websocket/access-log)
- [リクエストレート制限](/ja/websocket/rate-limit)
- [不正利用対策](/ja/websocket/abuse)

## つなぎ込みのときは未知イベントの案内を出す

クライアントが、登録していないイベント名を送ってきたとき、既定は `unknownEvent: 'ignore'` で、黙って捨て、コンソールには何も出ません。つなぎ込みの段階では `'error'` にできます。フレームワークが `event: 'error'` のフレームを返すので、イベント名の打ち間違いにすぐ気づけます。公開後は、多くのプロジェクトが `ignore` のままです。

`src/ws.ts` に足します。

```typescript
unknownEvent: 'error',
```

このとき `{ "event": "pingg", "data": {} }` を送ると、コンソールは `{"event":"error","data":{"message":"未知のイベント：pingg"}}` のようなフレームを受け取ります。文言は `language` に従います。

## 一フレームの大きさ

`maxPayload` は一フレームの最大バイト数で、既定は `1048576`（1MiB）です。上限を超えると、接続は切れます。大きな JSON や、スクリーンショットの base64 を送るときに大きくします。多くのチャット本文は既定のままで足ります。少し締めたいときは次のように書けます。

```typescript
maxPayload: 256 * 1024,
```

`0`、負の数、有効な数字でない値を書くと、既定の 1MiB に戻り、変えたのに効いていないように見えます。

## オンライン人数と処理時間を見る

人数が変わったとき、受信処理が終わったときにすぐ知りたいなら、`onMetric` を載せます。変化があったときだけコールバックします。コールバックの中で例外が出ても、警告ログが一行出るだけで、送受信には影響しません。

```typescript
export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  transport: new WsTransport(),
  mount: [channels('./src/channels')],
  onMetric: (e) => { // [!code focus:8]
    if (e.type === 'online') {
      console.log('いまのオンライン', e.online);
    }
    if (e.type === 'inbound') {
      console.log('受信処理', e.ok, e.durationMs);
    }
  },
});
```

`onMetric` は、次の手元イベントも受け取れます。数字はどれも現在のプロセスのもので、クラスタ全体の合計ではありません。

| `e.type` | いつ出るか | 何に使えるか |
| --- | --- | --- |
| `online` | 誰かがつながるか切断した | 手元のオンライン数 `e.online` を見る |
| `inbound` | 受信メッセージ一件の処理が終わった | `e.ok` が false なら処理関数が例外を出した。`e.durationMs` は所要時間 |
| `fanout` | ルームまたは全員への送信が終わった | `e.targets` は実際に送った接続数、`e.failed` は書き出せなかった数 |
| `publish` | Redis Hub のときだけ | Redis への publish の成功または失敗 |
| `subscribe` / `unsubscribe` | Redis Hub のときだけ | 手元があるルームのマシン間メッセージを受け始める、または止める |

自分で定期的に手元のスナップショットを取ることもできます。これも単機のデータです。

```typescript
setInterval(async () => {
  const s = await ws.stats();
  console.log(s.online, s.rooms, s.subscribedRooms);
}, 10_000);
```

`online` は手元の現在の接続数、`rooms` は手元の空でないルーム数です。`subscribedRooms` は、既定のメモリ Hub ではずっと `0` です。Redis Hub に替えて初めて、手元が実際に購読しているルームチャンネルの数になります。

## HTTP ルートでメッセージを送る

いちばんよくある使い方です。API が先に書き込み、そのあとまだオンラインの人へ送り、HTTP はこれまでどおり返します。

接続ができた直後、フレームワークは `client.id` という名前のルームにだけ自動で入れます。この一本の接続だけに送るためです。業務のルーム（ロビー、注文番号）は Channel の中で自分で `join` しないと、`ws.room('lobby').send(...)` を受け取れる人がいません。入室の書き方は [イベントルーティング](/ja/websocket/channel) です。

HTTP ルートを開くか新規作成します。たとえば `src/routers/order.router.ts`：

```typescript
// src/routers/order.router.ts
import { Router } from '@aomex/web';
import { ws } from '@/ws';

export const router = new Router();

router.post('/orders', {
  action: async (ctx) => {
    const order = { id: '1001', status: 'paid' };
    await ws.room(`order:${order.id}`).send('order.updated', order); // [!code highlight]
    ctx.send(order);
  },
});
```

上では、先に送信を動かせるように、注文データを固定のオブジェクトにしています。自分のプロジェクトでは、ここを本当の書き込み結果に差し替えてください。

送り方はいくつかあります。

```typescript
await ws.all.send('system.notice', { text: '5 分メンテナンスします' });

await ws.room(clientId).send('dm', { text: 'hi' });

await ws.all.send('notice', { text: '...' }, { except: clientId });
```

- `ws.all.send`：いま届く範囲の、オンラインのすべての接続へ送る
- `ws.room(clientId)`：一人対一人。各人がつながると、自分の id ルームにいるから
- `except`：`id` を持つ接続オブジェクトでも、id の文字列そのものでも渡せる

ルーム名は空文字列にできず、見えない空白文字も含められません。そうしないとすぐに例外になります。

## Console では import だけ、attach しない

Console は別のプロセスで、コマンドを実行すると終わります。メッセージを送りたいときも、同じく `import { ws } from '@/ws'` し、`await ws.room(...).send(...)` します。Console 入口で `ws.attach` を呼ばないでください。送信のために `src/web.ts` を import もしないでください。

```typescript
// src/commanders/notify.cmd.ts の action
import { ws } from '@/ws';

await ws.room('lobby').send('system.notice', { text: 'バックエンドで処理しました' });
```

既定のメモリ Hub はプロセスを越えられません。Console と Web が同じ Node プロセスでないと、両方で `ws` を import しても、ブラウザは受け取れません。両方を同じ Redis Hub に替えます。[複数マシン Hub](/ja/websocket/hub) を見てください。手元で Web と Console を二つのプロセスとして走らせるとき、いちばん「送信が壊れた」と誤判定しやすい原因です。

## Web、Console と並べて見る

| | Web | WebSocket | Console |
| --- | --- | --- | --- |
| どう照合するか | メソッド + パス | イベント名 | コマンド名 |
| 入力をどう検証するか | query / body / params | `payload()` | `options()` |
| 出口をどう宣言するか | `response()` | `emit()` | — |
| プロセスはどう生きるか | listen がずっと残る | 同じ Server に attach | `run` が終わると終了 |

DB 照会、メール送信は引き続き [サービス層](/ja/core/service) に置きます。リアルタイムの出入りは Channel に置きます。書き込みが成功したあとにもう一度送るのは、ルートまたは Console コマンドの中で `ws.room` を呼びます。

入室、受信の検証、転送の切り替えは、それぞれ [イベントルーティング Channel](/ja/websocket/channel)、[受信 payload](/ja/websocket/payload)、[転送層](/ja/websocket/transport) を見てください。
