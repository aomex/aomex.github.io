---
outline: deep
---

# 受信 payload

クライアントがイベントと一緒に持ってくる `data` は、既定では信用できません。フィールドが足りない、型が違う、本文が長すぎる、ということがあり得ます。イベントの `mount` に `payload()` を載せ、すでに知っている [バリデータ](/ja/validators/) でフィールドを宣言します。通ったあと、処理関数では `ctx.payload` を直接使い、型も狭まっています。

通らないときは、フレームワークが**いまのこの接続**へ `{ event: 'error', data: { message } }` を送り、`action` には入りません。HTTP で body の検証に失敗してルートに入らないのと同じ考え方です。

まだ WebSocket につながっていない、`channel.on` も書けないなら、先に [アプリケーション入口](/ja/websocket/) と [イベントルーティング](/ja/websocket/channel) を見てください。プロジェクトで `import { rule } from '@aomex/common'` できる必要があります。バリデータの入門は [バリデータ](/ja/validators/) です。`payload` は `@aomex/websocket` から export されるので、新しいパッケージは入れなくて構いません。

## まずチャットの受信を一件検証する

`src/channels/chat.channel.ts` を開くか新規作成し、下のブロックを丸ごと貼ってください。ファイルに同じ名前のイベントがすでにあるなら、先に古い `chat.send` を消してください。そうしないと読み込み時に「イベントは既に登録されています」と出ます。文言は `language` に従います。

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:17]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    await ctx
      .room(ctx.payload.roomId)
      .send(
        'chat.message',
        { from: ctx.client.id, text: ctx.payload.text },
        { except: ctx.client },
      );
  },
});
```

`payload({ ... })` の書き方は、HTTP の `body()` / `query()` と同じです。フィールド表、`rule.object()`、単一のスカラー規則、または `schema(...)` を書けます。チェーン規則（任意、既定値、変換）は [共通チェーン](/ja/validators/chain) を見てください。

`src/ws.ts` に `channels('./src/channels')` が載っていること、HTTP 入口が `attach` して起動済みであることを確認します。ブラウザを先につなぎ、正しいメッセージを送ります。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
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

このチャットは、すでに `join('lobby')` した人へ送られます。まだ入室イベントを書いていないなら、先に `action` を一時的に `await ctx.send('chat.message', ...)` に変え、自分だけに返して、検証の経路が通ったことを確認できます。入室の書き方は [イベントルーティング](/ja/websocket/channel) です。

続けて、わざとフィールドが足りない一件を送ります。

```typescript
socket.send(JSON.stringify({ event: 'chat.send', data: { text: 'hello' } }));
```

`onmessage` では `{ event: 'error', data: { message: '...' } }` のようなフレームを受け取り、`action` は走りません。`text` が 2000 文字を超えたときも、業務には入りません。

`action` の中で、もう一度 `if (typeof raw.text !== 'string')` を手書きしないでください。検証の文言とも、あとの [AsyncAPI](/ja/asyncapi/) とも合いません。

`payload()` を載せていないとき、`ctx.payload` の型は `unknown` で、実行時にはそもそも値が入っていないこともあります。一時的な切り分けでは `ctx.rawPayload`（フレームの生の `data`）を読めます。正式な API では `payload()` を載せてください。

## 検証に失敗したとき、クライアントに何が見えるか

失敗フレームのイベント名は固定で `error`、ペイロードに `message` があります。フロントはまとめて聞けます。

```typescript
socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  if (frame.event === 'error') { // [!code highlight]
    console.log('エラー', frame.data.message);
    return;
  }
  console.log(frame);
};
```

接続は開いたままなので、フィールドを直してまた送れます。不正利用対策は違います。封鎖すると `error` を返したあと接続を切ります。[不正利用対策](/ja/websocket/abuse) を見てください。

処理関数自身が例外を出したときも、フレームワークはいまの接続へ `error` を返します。つなぎ込みで `error` を見たら、検証失敗か、未知のイベントか、業務コードが例外を出したかを先に見てください。

## 複数のイベントで同じフィールドを使う

たとえば各イベントが任意の `token` を持ち得るなら、`new Channel({ mount })` に載せられます。個々のイベントは、さらに自分の `payload()` で業務フィールドを足します。型のうえでは、あとから載せた同じ名前のフィールドが、前のものを覆います。

引き続き `src/channels/chat.channel.ts` に書きます。分け方に合わせて、二つの Channel ファイルを残しても構いません。

```typescript
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel({
  mount: [
    payload({
      token: rule.string().optional(),
    }),
  ],
});

channel.on('chat.send', { // [!code focus:12]
  mount: [
    payload({
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    ctx.payload.token; // string | undefined
    ctx.payload.text; // string
    await ctx.send('chat.echo', { text: ctx.payload.text });
  },
});
```

Channel 上の `payload()` が先に走ります。`token` を渡したが文字列でないとき、後ろのイベントの `payload()` も `action` も実行されません。

ブラウザではこう試せます。

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { token: 'abc', text: 'hello' },
  }),
);
```

できたときは `chat.echo` を受け取ります。

## ドキュメントとの関係

[AsyncAPI](/ja/asyncapi/) を生成するとき、ここでの宣言が受信 message に書かれます。`payload()` を載せ忘れると、ドキュメントのこの段は空で、実行時には `rawPayload` で業務を動かせてしまい、つなぎ込みで契約の欠けに気づきにくいです。フィールドを変えるときは `payload()` の一箇所だけ変え、検証、型、ドキュメントが一緒に変わります。

レート制限の発動、認証の失敗といった業務エラーも、習慣として `event: 'error'` を返すか、[emit](/ja/websocket/emit) で宣言した専用イベントを返します。フロントが少数の出口だけを聞けば、少し簡単になります。

送信イベント名とペイロードの宣言は [送信 emit](/ja/websocket/emit) です。これらの宣言をドキュメントに走査する方法は [AsyncAPI を生成](/ja/asyncapi/) です。
