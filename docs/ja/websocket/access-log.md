---
outline: deep
---

# アクセスログ

リアルタイム通路には、「URL + ステータスコード」という HTTP ログがありません。それでも知りたいのは、どの IP、どの接続、いま何のイベントを処理したか、どれだけかかったかです。`@aomex/access-log` の WebSocket の使い方はこうです。**受信メッセージ**一件ごとに、処理チェーンが終わったあと（例外も含む）一行書きます。

このページは、`WebsocketApp` に載せる書き方だけを扱います。HTTP リクエストのログは [アクセスログ（Web）](/ja/web/middleware/access-log) です。二系統を同じ mount に混ぜないでください。

先に [アプリケーション入口](/ja/websocket/) で接続と、少なくとも一つの Channel イベントを動かしてください。プロジェクトにはすでに `logger` があります。アクセスログのミドルウェア自身も、指定した出力先へ書きます。アプリ級のエラーは、作るときに渡した `logger` を通ります。

## インストール

プロジェクトルートで：

```bash
pnpm add @aomex/access-log
```

WebSocket の使い方はサブパスから import します。`@aomex/access-log/websocket`。パッケージのメイン入口から `websocketAccessLog` を探さないでください。

## channels の前に載せる

`websocketAccessLog()` を `src/ws.ts` の `mount` に入れ、`channels('./src/channels')` の**前**に置きます。こうすると、業務が終わったあと（または途中で失敗したあと）に、この一行が出ます。Channel の後ろに載せると、見たい処理結果がログに残りません。

```typescript
// src/ws.ts
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  transport: new WsTransport(),
  mount: [
    websocketAccessLog(), // [!code highlight]
    channels('./src/channels'),
  ],
});
```

何も設定しないとき、既定はコンソールへ出し、形式は IP、接続 id、イベント名、所要時間です。HTTP 入口を起動し、ブラウザは [アプリケーション入口](/ja/websocket/) の方法でつなぎ、`ping` を送ります。ターミナルには次のような行が出ます。

```text
127.0.0.1  <長い接続id>  ping  2ms
```

具体的な所要時間は毎回違います。色コードは、一部のターミナルでは灰色 / 太字に見えます。ファイルへリダイレクトするとエスケープが見えることがあり、これはコンソール出力のスタイルです。

`channels()` の**後ろ**に載せると、多くのメッセージはすでに処理が終わってからログの番になり、所要時間と業務に入ったかどうかが合いません。

## 形式を変える

`format` は一行のテンプレートです。プレースホルダは `WebsocketAccessLogToken` を使い、打ち間違いやすい括弧を手書きしないでください。使えるプレースホルダ：

| トークン | 出る内容 |
| --- | --- |
| `WebsocketAccessLogToken.ip` | 握手時のクライアント IP |
| `WebsocketAccessLogToken.clientId` | この接続の id |
| `WebsocketAccessLogToken.event` | 受信イベント名 |
| `WebsocketAccessLogToken.duration` | このメッセージの処理時間 |

引き続き `src/ws.ts` に書きます。

```typescript
import {
  WebsocketAccessLogToken,
  websocketAccessLog,
} from '@aomex/access-log/websocket';

websocketAccessLog({
  format: [
    WebsocketAccessLogToken.event, // [!code highlight]
    WebsocketAccessLogToken.clientId,
    WebsocketAccessLogToken.duration,
  ].join(' '),
}),
```

もう一度 `ping` を送ると、ターミナルの行は「イベント名、接続 id、所要時間」になり、IP では始まりません。

## ファイルに書く

既定はコンソールだけです。ファイルへ落とすときは `transports` を渡します。`FileTransport` は `@aomex/logger` から来て、ディレクトリが無ければ自動で作ります。ほかの出力先は [ログ](/ja/core/logger) です。

```typescript
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { FileTransport } from '@aomex/logger';

websocketAccessLog({
  transports: [new FileTransport({ file: './logs/ws-access.log' })], // [!code highlight]
}),
```

イベントを数件送ったあと、プロジェクトルートの `logs/ws-access.log` を開くと、対応する行が見えるはずです。ファイルとターミナルの両方が要るなら、コンソールの出力先とファイルの出力先を配列に一緒に入れてください。

`file` は日付でファイルを分けることもできます。たとえば `'./logs/ws/{year}-{month}-{day}.log'`。

## 業務フィールドを足す

`customTokens` が受け取るのは、この受信メッセージのコンテキストです。`ctx.client.data` に以前しまったフィールドを読み、`format` に書けます。`format` では `[名前]` を使い、`customTokens` のキーと対応させます。

たとえばログイン後にルーム名を接続に覚え、ログに出す：

```typescript
import {
  WebsocketAccessLogToken,
  websocketAccessLog,
} from '@aomex/access-log/websocket';

websocketAccessLog({ // [!code focus:13]
  format: [
    WebsocketAccessLogToken.event,
    WebsocketAccessLogToken.clientId,
    '[room]',
    WebsocketAccessLogToken.duration,
  ].join(' '),
  customTokens: {
    room: (ctx) => {
      return String(ctx.client.data['room'] ?? '-');
    },
  },
}),
```

`client.data['room']` がまだ書かれていなければ、この列は `-` と出ます。入室に成功した Channel で `ctx.client.data['room']` に値を入れてください。そうしないと、ログは永遠に `-` です。

## 一時的に切る

前段にすでにゲートウェイのログがある、または手元でうるさいときは、次のどちらかを使います。ミドルウェアはそのまま通し、一行も書きません。

```typescript
websocketAccessLog({ disabled: true });
```

```typescript
websocketAccessLog({ transports: [] });
```

`disabled` の既定は `false` です。

## この一行が記録するのは受信メッセージ

記録するのは受信メッセージ一件ごとで、接続の成立や切断そのものではありません。つないだだけでイベントを一件も送らなければ、既定では業務イベントの行は増えません。処理関数が例外を出したときも、この一行は出るので、所要時間を合わせやすいです。イベントの分布と遅い処理を見るのに向きます。注文、権限変更のような操作を、この一行だけを監査にしないでください。それらは業務ログを別に書いてください。

本物の IP は、Web アプリケーション上の `proxyIP` に依存します。リバースプロキシの後ろで、すべてがゲートウェイの住所になっているなら、先に [Web アプリケーション入口](/ja/web/) のプロキシ IP を設定してください。

送りすぎるときは、続けて [リクエストレート制限](/ja/websocket/rate-limit) を見てください。
