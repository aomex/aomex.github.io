---
outline: deep
---

# 送信 emit

HTTP では `response()` で、この API がどんな形を返すかを宣言します。WebSocket で対応するのは `emit()` です。この受信イベントを処理するとき、`send` してよいイベント名と、ペイロードの形を宣言します。

実行時にはほとんど何もしません。でたらめなオブジェクトを渡しても止めません。本当に役立つのは二つです。TypeScript が `ctx.send` / `ctx.room().send` / `ctx.all.send` を狭め、イベント名を打ち間違える、フィールドを足りなく渡す、といったときにエディタが赤くします。[AsyncAPI](/ja/asyncapi/) を生成するとき、送信 message もここから来ます。

まだ `channel.on` を書いたことがない、`payload()` も載せていないなら、先に [イベントルーティング](/ja/websocket/channel) と [受信 payload](/ja/websocket/payload) を見てください。`emit` は `@aomex/websocket` から export されるので、新しいパッケージは入れなくて構いません。

## 一つの受信イベントに送信の契約を載せる

`src/channels/chat.channel.ts` を開きます。`chat.send` のそばに `emit()` を二つ載せます。ルームのメッセージが一つ、送信確認が一つです。ペイロードが要らないときは `data` を省略します。`description` はドキュメントにだけ入り、実行には影響しません。

```typescript
// src/channels/chat.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:25]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
    emit({
      event: 'chat.message',
      description: 'ルーム内のチャットメッセージ',
      data: {
        from: rule.string(),
        text: rule.string(),
      },
    }),
    emit({ event: 'chat.ack', description: '送信確認' }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
    await ctx.send('chat.ack');
  },
});
```

`emit()` はいくつでも載せられ、契約は一つの表にまとまります。同じ送信イベント名を重ねて宣言したときは、後ろが勝ちます。ドキュメント生成も、書いた宣言どおりに集めます。

サービスを起動したあと、ブラウザはこうつなぎます。先に自分がすでに `lobby` に入っていることを確認してください（[イベントルーティング](/ja/websocket/channel)）。自分でも `chat.message` を見られるように、下の試し方ではいったん `action` の `{ except: ctx.client }` を外すか、もう一つタブを開いて同じルームに入ってください。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'room.join', data: { roomId: 'lobby' } }));
  socket.send(
    JSON.stringify({
      event: 'chat.send',
      data: { roomId: 'lobby', text: 'hello' },
    }),
  );
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

できたときは `chat.ack` が見えます。ルームにほかの人がいる、または `except` を外したなら、`chat.message` も見え、中に `from` と `text` があります。

`emit()` を載せたあと、`await ctx.send('chat.ackk')` と書くと、TypeScript がエラーにします。これはドキュメントと揃えるためのもので、実行時には止めません。

## data の省略、任意、必須の書き方

よくある三つの書き方です。

```typescript
emit({ event: 'chat.ack', description: '送信確認' });

emit({
  event: 'chat.notice',
  data: {
    text: rule.string().optional(),
  },
});

emit({
  event: 'chat.message',
  data: {
    from: rule.string(),
    text: rule.string(),
  },
});
```

- `data` を省略：この送信イベントはペイロードを持たず、呼ぶときは `await ctx.send('chat.ack')` と書きます。
- フィールドがすべて任意：呼ぶときに第二引数を渡さなくて構いません。
- 必須フィールドがある：呼ぶときはオブジェクトを揃えて渡し、フィールドが足りないとエディタがエラーにします。

`data` は `rule.object({ ... })` や `schema(...)` でも書け、`payload()` と同じバリデータです。フィールド表とオブジェクト規則が宣言するのは、同じペイロードです。

```typescript
import { emit } from '@aomex/websocket';
import { rule } from '@aomex/common';

emit({
  event: 'chat.message',
  data: rule.object({ // [!code highlight]
    from: rule.string(),
    text: rule.string(),
  }),
});
```

`from` や `text` を書き忘れると、エディタはやはり赤くします。実行時は、`send` に渡したオブジェクトを検査しません。

## 実行時は送信オブジェクトを検証しない

`emit()` は、実行時に `send` へ渡したオブジェクトが正しいかを検査しません。型は TypeScript、ドキュメントは生成器が宣言を読むことで担います。`emit` を載せ忘れると、`send` はまたイベント名を自由に書ける状態に戻り、AsyncAPI にもこの送信メッセージは出ません。

だから `emit({ event: 'chat.message', data: { from: rule.string(), text: rule.string() } })` を載せていても、型アサーションでフィールドが足りないオブジェクトを無理に `send` すると、クライアントは不完全なデータを受け取る可能性があります。送信内容は業務の中で自分で組み立ててください。

ルートや Console に書いた `await ws.room(...).send('order.updated', order)` は、ある Channel の `emit` 型を自動では被せません。それは別の呼び出し面です。送信本体とドキュメントを揃えたいなら、同じフィールドの形で組み立てれば足ります。この送信も AsyncAPI に出したいなら、ある Channel の `emit()` で同じ名前の送信イベントを宣言する必要があります。そうしないと生成器は拾えません。

## エラー時の error フレームは宣言するか

検証失敗、レート制限、未知のイベント（`'error'` モードを開いたとき）は、どれも `event: 'error'` を返します。これらのフレームは `action` の中の `send` が出したものではなく、`emit({ event: 'error' })` を載せなくてもサービスは動きます。失敗したときの形もドキュメントに書きたいなら、自分で一つ足せます。

```typescript
emit({
  event: 'error',
  description: '検証失敗または業務エラー',
  data: {
    message: rule.string(),
  },
});
```

フロントは、これまでどおり `error` をまとめて聞くことを勧めます。[受信 payload](/ja/websocket/payload) を見てください。

契約を書き切ったら、[AsyncAPI を生成](/ja/asyncapi/) で `payload` / `emit` をドキュメントに走査し、[AsyncAPI UI](/ja/asyncapi/asyncapi-ui) でブラウザからめくれます。
