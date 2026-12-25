---
outline: deep
---

# 転送層

転送層が答えるのは一つだけです。クライアントがどのプロトコルでつなぎ、各フレームがどんな形か。誰がどのルームにいるか、マシンをまたいでどうブロードキャストするかは担当しません。それは [Hub](/ja/websocket/hub) の仕事です。

`WebsocketApp` の `transport` は必須です。業務の Channel を書いたあと、転送を替えるときは、だいたい `new WebsocketApp({ transport: ... })` の一箇所だけを変えます。`path`、一フレームの大きさ、握手の `verify` はアプリ側で設定し、転送のコンストラクタ引数にもう一度書かないでください。

いま用意されている実装は二つです。入門では先に標準 WebSocket を使います。

| 重視すること | 選ぶパッケージ | ブラウザのつなぎ方 |
| --- | --- | --- |
| 原生の `WebSocket`、プロトコルをできるだけ単純に、ゲートウェイはアップグレードだけ転送する | `@aomex/websocket-ws-transport` | `new WebSocket('ws://localhost:3000/ws')` |
| フロントがすでに Socket.IO、または自動再接続、ロングポーリングへの降格が要る | `@aomex/websocket-socket-io-transport` | `io('http://localhost:3000', { path: '/ws' })` |

まだ `src/ws.ts` が無く、`pong` を返す Channel も無いときは、先に [WebSocket アプリケーション入口](/ja/websocket/) を終わらせてください。HTTP 入口もすでに `attach` している必要があります。

## 標準 WebSocket：先にこの一式を動かす

標準 WebSocket はブラウザ内蔵の能力です。説明は [MDN](https://developer.mozilla.org/ja/docs/Web/API/WebSocket) を見てください。aomex 側の転送パッケージは内部で [ws](https://github.com/websockets/ws) を使います。設定するのは `WsTransport` で、普段は直接 `new WebSocketServer` しなくて構いません。

まだ入れていなければ：

```bash
pnpm add @aomex/websocket @aomex/websocket-ws-transport
```

`src/ws.ts` を開き、転送が `WsTransport` であることを確認します。

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  path: '/ws',
  transport: new WsTransport(), // [!code highlight]
  mount: [channels('./src/channels')],
});
```

HTTP 入口はこれまでどおりです。

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

起動したあと、ブラウザのコンソールで：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');

socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  console.log(frame.event, frame.data);
};

socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
```

できたときは `pong` と、対応する data が見えます。サーバーが送ってくるのも `{ event, data }` という JSON のテキストフレームです。

フレームが不正なとき（JSON ではない、文字列の `event` が無い、イベント名が空または 128 文字を超える）は、接続が切れ、クローズ理由は「無効な WebSocket フレーム」のようなものです。バイナリフレームは無視され、Channel には入りません。文言は `language` に従います。

## ハートビート：接続が死んだふりをしていると掃除される

ネットワークが切れても、ブラウザとサーバーの両方が、接続は生きていると思っていることがあります。転送層は既定で 30 秒ごとにクライアントへハートビートを送ります。前回応答が無かった接続は強制的に切れ、オンライン一覧からもその人が外れます。

いつ変えるか：

- 既定の 30 秒は多くの業務に合い、触らなくて構いません。
- 単体テスト、またはテストプロセスをタイマーに引き留められたくないときは、`0` と書いてハートビートを切ります。
- プロキシの空きタイムアウトが 30 秒より短いときは、間隔を小さくし、プロキシが先に接続を切らないようにします。

`src/ws.ts` の中で：

```typescript
transport: new WsTransport({
  heartbeatInterval: 30_000,
}),
```

`heartbeatInterval` の単位はミリ秒です。`30000` は 30 秒です。負の数や有効な数字でない値を書くと、既定の 30 秒に戻ります。

## 圧縮：帯域は減るが、CPU は使う

`path`、`maxPayload`、握手の検証は `WebsocketApp` が注入するので、`WsTransport` を作るときにこれらのフィールドをまた渡さないでください。残りのオプションは [ws](https://github.com/websockets/ws/blob/master/doc/ws.md) のサーバーへ渡ります。一覧は公式ドキュメントです。入門でいちばんよく当たるのは圧縮です。

```typescript
transport: new WsTransport({
  perMessageDeflate: false,
  heartbeatInterval: 30_000,
}),
```

`perMessageDeflate` をオンにすると、フレームが圧縮され、帯域は減りますが、CPU はより使います。高並行で、マシンの CPU がすでに逼迫しているときは切れます。スキャフォールドの例では、ときに明示的に `true` と書いてあります。マシンの様子で選んでください。

## Socket.IO に替える

[Socket.IO](https://socket.io/docs/v4/) は別のリアルタイムプロトコルです。WebSocket の上にイベント名、自動再接続を足し、必要なときはロングポーリングへ戻れます。フロントがすでに `socket.io-client` に依存しているとき、またはネットワークが悪く、その降格が要るときに替えます。

ルームは引き続き aomex の Hub を通ります。Socket.IO 公式の Redis adapter（`@socket.io/redis-adapter`）は載せないでください。ブロードキャストが二系統になり、問題が出たときに調べにくくなります。

転送パッケージを入れます。ブラウザ側にもクライアントが要ります。フロントのプロジェクトとバックエンドが同じリポジトリでないときは、クライアントはフロントに入れます。

```bash
pnpm add @aomex/websocket-socket-io-transport
pnpm add socket.io-client
```

`src/ws.ts` の転送を次に替えます。

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport'; // [!code --]
import { SocketIoTransport } from '@aomex/websocket-socket-io-transport'; // [!code ++]
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  path: '/ws',
  transport: new WsTransport(), // [!code --]
  transport: new SocketIoTransport(), // [!code ++]
  mount: [channels('./src/channels')],
});
```

Channel は変えません。これまでどおり `channel.on('ping', ...)` と `ctx.send('pong', ...)` です。

ブラウザは Socket.IO クライアントを使います。原生の `WebSocket` ではつながりません。

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', { path: '/ws' });
socket.on('connect', () => {
  socket.emit('ping', {});
});
socket.on('pong', (data) => {
  console.log(data);
});
```

できたときは、コンソールに pong の data が見えます。Socket.IO 側の `socket.on('pong', ...)` が受け取るのはペイロードそのもので、`{ event, data }` という外側の層はありません。

`path` は `WebsocketApp` の `path` と一致している必要があります。既定はどちらも `/ws` です。片方を直し忘れると、クライアントはつながりません。

## Socket.IO でよく変えるオプション

`path` と一フレームの大きさは、引き続きアプリが注入します。一フレームの上限は Socket.IO のバッファ上限に対応するので、作るときに重ねて渡さないでください。残りのオプションは Socket.IO サーバーに任せます。[Server options](https://socket.io/docs/v4/server-options/) を見てください。

フロントとバックが別オリジンのときは CORS を設定します。手元のフロントが別ポートなら、先にこう書けます。

```typescript
transport: new SocketIoTransport({
  cors: { origin: '*' }, // [!code highlight]
  pingInterval: 25_000,
  pingTimeout: 20_000,
}),
```

- `cors.origin: '*'` は手元のつなぎ込みだけに向きます。本番では自分のフロントのドメインに締め、Cookie 付きのクロスオリジンと安易に重ねないでください。
- `pingInterval` / `pingTimeout` の単位はミリ秒です。Socket.IO はこの組でハートビートします。既定値は Socket.IO のドキュメントが正です。切断の誤判定が無ければ変えなくて構いません。間隔を短くしすぎると、弱い回線のスマホが頻繁に再接続します。

フレームワークは Socket.IO の namespace、ack コールバック、`volatile` を提供しません。送信は Channel または `ws.room(...).send` に統一します。クライアントが `emit` の末尾に ack 関数を付けても、サーバーはそれを業務ペイロードとはみなしません。`ctx.client.close()` を呼ぶと Socket.IO は接続を切りますが、標準 WebSocket のようなクローズコードは無いので、フロントは `close` の code / reason に頼らないでください。

イベント名が 128 文字を超えると、接続はすぐに切れます。

## 停止するときに見えるもの

HTTP 入口がすでに `attach` している前提で、プロセスが終わろうとすると、フレームワークは新しい握手の受け付けを止め、既存の WebSocket 接続を切ります。HTTP Server は Web アプリケーション自身が閉じます。転送層のために `process.on('SIGTERM')` をもう一度書く必要はだいたいありません。

標準 WebSocket の停止では、クライアントは接続が閉じられたことを見ることがあり、よくあるクローズの意味はサーバーが去った、です。Socket.IO クライアントは切断を発火し、自分の方針で再接続することがあります。

複数レプリカ、または Console もメッセージを送るときは、続けて [複数マシン Hub](/ja/websocket/hub) を見てください。転送プロトコルは一緒に替える必要はありません。
