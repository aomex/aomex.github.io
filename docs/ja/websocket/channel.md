---
outline: deep
---

# イベントルーティング Channel

Web はパスで API を分けます。たとえば `GET /users`。WebSocket はつながったあと、双方が同じ接続の上で話し続けるので、このメッセージが何をするかは**イベント名**で分けます。たとえば `ping`、`chat.send`。

**Channel** は、これらの処理関数を置くファイルです。`src/channels` の中で業務ごとにファイルを分け、各ファイルが一つの `Channel` を export し、`channel.on('イベント名', { ... })` で処理関数を登録します。最後に `WebsocketApp` 上で `channels('./src/channels')` を使い、一度に載せます。Web の `routers('./src/routers')` と同じ習慣です。

Channel は、コードを一つのファイルにまとめるだけです。ロビーや注文番号のような**ルーム**は、後の `join` と `room(...).send` に頼ります。一つの Channel ファイルで、複数のイベントを処理し、複数のルームに出入りして構いません。

まだリアルタイム通路を HTTP に載せていないなら、先に [WebSocket アプリケーション入口](/ja/websocket/) を終わらせてください。そのページではパッケージを入れ、`src/ws.ts` を書き、HTTP 入口で `attach` します。下にも最小で動く入口を用意し、照合できるようにします。

## クライアントはどう送り、サーバーはどう受けるか

標準 WebSocket のとき、ブラウザが送る各フレームは JSON です。

```json
{ "event": "chat.send", "data": { "roomId": "lobby", "text": "hi" } }
```

`event` は、`channel.on` に書いた文字列と一字一句同じである必要があります。`data` はこの回のペイロードです。正式な API では [payload](/ja/websocket/payload) で検証し、処理関数の中でフィールドの型を自分で推測しないでください。

転送層を Socket.IO に替えると、ブラウザ側は `socket.emit('chat.send', { ... })` になり、イベント名はやはり `channel.on` に対応します。[転送層](/ja/websocket/transport) を見てください。

イベント名は空文字列にできず、見えない空白文字も含められません。そうしないと登録時に例外になります。標準 WebSocket では、イベント名は最長 128 文字です。長すぎるか、フレームが正しい JSON でないと、接続は切れます。

## 入口がまだ載っていないときは、先にこの二ファイルを補う

`src/ws.ts`：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  path: '/ws',
  transport: new WsTransport(),
  mount: [channels('./src/channels')], // [!code highlight]
});
```

`src/web.ts` では、`listen` の前に attach します。

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

`channels('./src/channels')` は、そのディレクトリの `.ts` / `.js` ファイルを走査し、`Channel` インスタンスだけを集めます。だから各ファイルで `export const channel = new Channel()` してください。ファイルを拾えないと、どのイベントを送っても処理する人がいません。

単体テストや、ディレクトリを走査したくないときは、インスタンスを直接渡せます。

```typescript
mount: [channels([chatChannel, pingChannel])],
```

## まず ping / pong を書く

`src/channels/ping.channel.ts` を新規作成します。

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

HTTP 入口を起動したあと、ブラウザのコンソールで実行します。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

できたときは `{ event: 'pong', data: { at: ... } }` が見えます。

同じイベント名は二回登録できません。同じファイルでも、二つの Channel ファイルでもダメです。読み込み時に例外になり、二つの処理関数がどちらも載っているように見えて、実際には一つしか走らない、という状態を避けます。

クライアントが送ったイベント名を、どの Channel も引き受けないときは、外側へ渡します。既定では黙って捨てます。つなぎ込みのときは `src/ws.ts` に `unknownEvent: 'error'` と書け、フレームワークが `event: 'error'` を返します。

## ルームに入り、チャットを一通送る

ルーム（room）は、接続の名簿です。`ctx.client.join('lobby')` を呼ぶと、この接続は `lobby` という名前のルームに入ります。そのあと `ctx.room('lobby').send(...)` は、このルームの人へ送ります。

`src/channels/chat.channel.ts` を新規作成します。受信フィールドは先に `payload()` で宣言します。そうして初めて `ctx.payload` に型が付き、フィールドが足りないときも業務に入りません。詳細は [受信 payload](/ja/websocket/payload) です。

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('room.join', { // [!code focus:9]
  mount: [payload({ roomId: rule.string() })],
  action: async (ctx) => {
    await ctx.client.join(ctx.payload.roomId);
    await ctx.room(ctx.payload.roomId).send('room.joined', {
      id: ctx.client.id,
    });
  },
});

channel.on('chat.send', {
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
  },
});
```

保存したあと再起動します（またはホットリロードを待ちます）。ブラウザで**二つ**のタブを開き、それぞれ下のスクリプトを一度貼ります。二つ目のタブが入室したあと、一つ目のタブはコンソールで `room.joined` を見られるはずです。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'room.join', data: { roomId: 'lobby' } }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

続けて、どちらかのタブでチャットを送ります。

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { roomId: 'lobby', text: 'hello' },
  }),
);
```

すでに `lobby` に入っているもう一方のタブは `chat.message` を見ます。送った側は `{ except: ctx.client }` を書いたので、自分がいま送った一通はもう一度受け取りません。

タブを一つだけ開き、さらに `except` を付けたときは、こちらのコンソールに新しいメッセージが何も出ないことがあります。これは想定どおりです。自分でもエコーを見たいなら、先に `except` を外してください。

`join` を忘れて `room('lobby').send` すると、ルームは空で、誰も受け取れません。接続ができた直後、フレームワークは `client.id` という名前のルームにだけ自動で入り、`lobby` には自動では入りません。

## 処理関数の ctx でできること

`ctx` は、この回の受信メッセージの作業台だと考えてください。切断すると、フレームワークはこの接続をすべてのルームから自動で外すので、掃除を手で書く必要はだいたいありません。

| したいこと | 書き方 |
| --- | --- |
| イベント名を見る | `ctx.event` |
| 生の data を見る（まだ検証していない） | `ctx.rawPayload` |
| 検証後のデータを見る | `ctx.payload`（先に `payload()` を載せる） |
| いまのこの接続だけに返す | `await ctx.send(...)` または `await ctx.client.send(...)` |
| ルームに入る / 出る | `await ctx.client.join(name)` / `await ctx.client.leave(name)` |
| 自分がどのルームにいるかを見る | `await ctx.client.getRooms()` |
| あるルームへ送る | `await ctx.room(name).send(...)`（既定では自分も含む） |
| オンライン全員へ送る | `await ctx.all.send(...)` |
| いまの接続を切る | `await ctx.client.close(code, reason)` |
| 握手時の Cookie / IP を読む | `ctx.client.request.cookies`、`ctx.client.request.ip` |
| ログを出す | `ctx.logger`（`WebsocketApp` を作るときに渡した一本） |

ルームへのブロードキャストは、既定では自分にも送ります。チャットで、自分がいま送った一通を受け取りたくないときは、`{ except: ctx.client }` を付けます。

```typescript
await ctx.room('lobby').send(
  'chat.message',
  { from: ctx.client.id, text: ctx.payload.text },
  { except: ctx.client }, // [!code highlight]
);
```

`except` には id の文字列そのものも渡せます。一人対一人なら `await ctx.room(相手の client.id).send(...)` です。

切断するとき、クローズコードはフロントと自分で決めます。標準 WebSocket は code / reason をブラウザへ渡せます。

```typescript
channel.on('session.kick', {
  action: async (ctx) => {
    await ctx.client.close(4000, 'kicked');
  },
});
```

## 接続に業務データを少し覚える

`ctx.client.data` は普通のオブジェクトで、この接続について回ります。ログインに成功したら `userId` を入れ、あとのイベントは直接読みます。接続が切れるとこのデータは消えるので、データベースだと思わないでください。

既定の型は緩めです。エディタの補完が要るときは、プロジェクトでモジュールを拡張できます。たとえば `src/types/websocket.d.ts` を新規作成します。

```typescript
channel.on('auth.ok', {
  mount: [payload({ userId: rule.string() })],
  action: async (ctx) => {
    ctx.client.data['userId'] = ctx.payload.userId; // [!code highlight]
    await ctx.send('auth.ok', { ok: true });
  },
});
```

```typescript
declare module '@aomex/websocket' {
  namespace WebsocketContext {
    interface Props {
      userId: string;
    }
  }
}
```

同じ接続上のメッセージは順に処理され、二通が同時に `client.data` を変えたり、同時にルームへ出入りしたりしないようにします。接続どうしは、これまでどおり並行です。

## Channel 全体で共用する mount

あるファイルのすべてのイベントが、先にログインを確認する必要があるなら、`new Channel({ mount })` に書くほうが、各 `on` にコピーするより楽です。イベント自身の `mount` には、引き続き `payload()` を載せられ、この一本だけに効きます。実行順は、先に Channel 上の mount、次にこのイベントの mount、最後に `action` です。

下の `requireLogin` は、名前の例にすぎません。自分で WebSocket ミドルウェアを書く必要があります。ログインしていなければ `ctx.client.send('error', ...)` して、後ろへ進まないようにします。ミドルウェアの書き方は [ミドルウェア](/ja/core/middleware) を見てください。

```typescript
export const channel = new Channel({
  mount: [requireLogin()], // [!code highlight]
});

channel.on('chat.send', {
  mount: [payload({ text: rule.string().length({ max: 2000 }) })],
  action: async (ctx) => {
    await ctx.room('lobby').send('chat.message', {
      from: ctx.client.id,
      text: ctx.payload.text,
    });
  },
});
```

あるデバッグ用イベントを一時的に切るには、`disabled` を使います。`true` のとき、このイベントはそもそも登録されません。本番でクライアントがこの名前を送っても、未知のイベントとして扱います。

```typescript
channel.on('debug.dump', {
  disabled: process.env.NODE_ENV === 'production', // [!code highlight]
  action: async (ctx) => {
    await ctx.send('debug.dump', ctx.client.data);
  },
});
```

受信フィールドの検証の仕方、送信イベントの宣言の仕方は、続けて [受信 payload](/ja/websocket/payload) と [送信 emit](/ja/websocket/emit) を見てください。
