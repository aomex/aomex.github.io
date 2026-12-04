---
outline: deep
---

# トランスポート層

トランスポート層が答えるのは一点だけ：**クライアントはどのプロトコルで接続し、フレームはどんな形か**。ルームやマシンをまたぐブロードキャストは管りません——それは [Hub](/ja/websocket/hub) の仕事です。業務 Channel を書いたあと、トランスポートを変えるのは多くの場合 `new WebsocketApp({ transport })` の一行だけです。

いまは二つの実装があり、最初は標準 WebSocket で十分です。

| 重視すること | 選ぶもの |
| --- | --- |
| ブラウザネイティブ `WebSocket`、ゲートウェイは upgrade を転送だけ、プロトコルはできるだけシンプル | `@aomex/websocket-ws-transport` |
| フロントがすでに Socket.IO、または自動再接続 / ロングポーリング降级が欲しい | `@aomex/websocket-socket-io-transport` |

## 標準 WebSocket（まずはこちらで通す）

```bash
pnpm add @aomex/websocket-ws-transport
```

`path`、フレーム最大サイズ、`verify` は `WebsocketApp` 側で設定し、**`WsTransport` には書きません**。コンストラクタ引数は主に下層 `ws` ライブラリへのパススルー；ハートビートを変えるときは `heartbeatInterval`（デフォルト 30 秒；`0` でオフ、単体テストでよく使います）：

```typescript
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  path: '/ws',
  transport: new WsTransport({ // [!code focus:5]
    perMessageDeflate: false,
    clientTracking: true,
    heartbeatInterval: 30_000,
  }),
  mount: [channels('./src/channels')],
});
```

ブラウザはネイティブ `WebSocket`、フレームは JSON です：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');

socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  // frame.event / frame.data
  console.log(frame.event, frame.data);
};

socket.send(JSON.stringify({ event: 'ping', data: {} }));
```

## Socket.IO に差し替え

フロントが `socket.io-client` に依存している、あるいは不安定な回線での降级が必要なときだけ差し替えます。**ルームは引き続き aomex の Hub**——`@socket.io/redis-adapter` は掛けないでください。二重ブロードキャストになり、調査がつらくなります。

```bash
pnpm add @aomex/websocket-socket-io-transport
```

こちらも `path`、最大バッファはアプリ注入です。フレームワークは namespace、ack、`volatile` を意図的に出しません——送出は Channel / `ws.room` の `send` に統一し、二つの頭の使い方を避けます。CORS や ping 間隔はコンストラクタで：

```typescript
import { SocketIoTransport } from '@aomex/websocket-socket-io-transport';

transport: new SocketIoTransport({ // [!code focus:4]
  cors: { origin: '*' },
  pingInterval: 25_000,
  pingTimeout: 20_000,
}),
```

ブラウザは Socket.IO クライアント必須（ネイティブ `WebSocket` では繋がりません）：

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', { path: '/ws' });
socket.emit('echo', { text: 'hi' });
socket.on('echo', (data) => {
  console.log(data);
});
```

## シャットダウン時

`ws.attach(app, server)` 時点で WebApp のシャットダウンフックに登録済みです：シグナル後に接続を切り、トランスポートを片付けますが、渡した `http.Server` 自体は閉じません（Server は WebApp が閉じます）。トランスポート用に `process.on('SIGTERM')` をもう一遍書く必要は通常ありません。

## 次のステップ

- [マルチノード Hub](/ja/websocket/hub) —— レプリカや Console からもプッシュ
- [アプリケーション入口](/ja/websocket/)
- [イベントルーティング](/ja/websocket/channel)