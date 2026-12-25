---
outline: deep
---

# リクエストレート制限

誰かが WebSocket をつなぎっぱなしにし、短い時間にメッセージを狂ったように送るときは、回数で止める必要があります。ここで制限するのは**受信メッセージ一件ごと**で、接続を最大何本まで許すかではありません。

`@aomex/rate-limit` の WebSocket の使い方は `websocketRateLimit()` です。`channels()` の**前**に載せます。上限を超えると、いまの接続へ `event: 'error'` を一件返し、業務には入らず、接続は開いたままです。切らないのは、クライアントがすぐ再接続してまた一巡刷るのを避けるためです。

カウントは必須の [`Caching`](/ja/core/cache) に置きます。手元は memory。複数レプリカでは共有の Redis アダプタを使い、各プロセスが、互いに見える同じキャッシュを渡します。

このページは WebSocket の受信レート制限だけを扱います。HTTP インターフェースの制限は [リクエスト制限（Web）](/ja/web/security/rate-limit) です。

先に [アプリケーション入口](/ja/websocket/) で WebSocket を動かしてください。プロジェクトにはすでに `Caching` があります。スキャフォールドはだいたい `src/services/cache.service.ts` で `cache` を export します。まだ無ければ、先に [キャッシュ](/ja/core/cache) に沿って作ってください。

## インストール

```bash
pnpm add @aomex/rate-limit
```

キャッシュのパッケージも要ります。プロジェクトにはすでに入っていることが多いです。

```bash
pnpm add @aomex/cache
```

WebSocket の使い方はサブパスから import します。`@aomex/rate-limit/websocket`。

## まず連打を止める

`src/ws.ts` を開きます。`store` は必須で、組み立ての根にあるその `cache` を渡します。時間窓は `window`（ミリ秒の数字、または `'10s'` / `'1 minute'` のような読める長さ）、回数は `limit` です。

既定では、握手リクエストの IP で数えます。同じ IP が複数の接続を開いても、枠は共有です。握手のあと `ctx.client.request` が使えます。

```typescript
// src/ws.ts
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  transport: new WsTransport(),
  mount: [
    websocketRateLimit({ // [!code focus:5]
      store: cache,
      limit: 30,
      window: '10s',
    }),
    channels('./src/channels'),
  ],
});
```

`limit` / `window` を渡さないときの既定は、1 時間に 2500 件です。多くのチャット場面では緩く、スクリプトの連打は止められません。上のような「10 秒に 30 件」のほうが、先にボットを止めるのに向きます。業務に合わせて緩めるか締めてください。

起動したあと、ブラウザでつなぎ、コンソールで 30 件を超えて連続送信します。イベント名は何でも構いません。レート制限は Channel に入る前に起きます。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
socket.onopen = () => {
  for (let i = 0; i < 40; i++) {
    socket.send(JSON.stringify({ event: 'ping', data: {} }));
  }
};
```

最初の何件かは、まだ業務に入ることがあります（たとえば `pong` が返る）。窓の上限を超えたあとは `{ event: 'error', data: { message: 'リクエストが多すぎます' } }` が見えます。言語が日本語でないときは、文言はアプリの `language` に従います。接続はつながったままのはずで、窓が過ぎてからまた送れます。

`channels()` の**後ろ**に載せると、業務が終わってから制限するので、連打は止められません。

## 上限超過の文言

既定の文言は「リクエストが多すぎます」です。自分の文に替えるときは `errorMessage` を渡します。

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  errorMessage: '送信が頻繁すぎます。しばらくしてから試してください', // [!code highlight]
}),
```

もう一度連打すると、コンソールの `message` は書いたその文に変わるはずです。

## ログインユーザーで数える

会社の出口、キャンパス網では、多くの人が一つの IP を共用します。ログインのあとは、ユーザー id で数えるほうが妥当です。自分で `id` 関数を書きます。文字列を返せば、そのキーで数えます。`false` を返すと、このメッセージは制限しません。

ユーザー id は、先に Channel の中で `ctx.client.data` に書いておく必要があります。[イベントルーティング](/ja/websocket/channel) を見てください。まだログインしていないときは、IP に戻せます。

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => { // [!code focus:7]
    const userId = ctx.client.data['userId'];
    if (typeof userId === 'string') {
      return userId;
    }
    return ctx.client.request.ip;
  },
}),
```

`id` が `false` を返す典型的な使い方は、ヘルスチェック系のイベントが枠を使わないことです。

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  id: (ctx) => { // [!code focus:6]
    if (ctx.event === 'ping') {
      return false;
    }
    return ctx.client.request.ip;
  },
}),
```

## 許可リストと拒否リスト

- `allowList`：`true` を返すと、このメッセージは数えず、止めません。手元の切り分けに向きます。
- `denyList`：`true` を返すと、直接「拒否されました」を返し、後ろの処理に入らず、数えもしません。すでに封鎖した印に向きます。

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  allowList: (ctx) => {
    return ctx.client.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.client.data['banned'] === true;
  },
  errorMessage: '送信が頻繁すぎます。しばらくしてから試してください',
}),
```

手元の切り分けで `allowList` を通していると、40 件続けて送っても上限超過は見えません。これは想定どおりです。レート制限を確かめるときは、先に許可リストを外すか、`127.0.0.1` ではない方法でアクセスしてください。

`denyList` に当たったときの文言は固定で「拒否されました」（言語に従って変わる）で、`errorMessage` は使いません。`errorMessage` が覆うのは、回数超過の一種だけです。

二つの関数はどちらも Promise を返せます。先にキャッシュを調べてから決められます。

## 複数レプリカ：同じ Caching を共有する

手元では、組み立ての根の memory `Caching` で足ります。複数レプリカでは、各プロセスが読み書きできる Redis アダプタに替える必要があります。そうしないと各マシンが自分だけで数え、総上限はだいたい `limit × マシン数` になります。

HTTP のレート制限と同じ [`Caching`](/ja/core/cache) を渡せます。同じインスタンスでも、WebSocket のレート制限のキーと HTTP のレート制限のキーは違うので、両方の枠が互いを食い合うことはありません。

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { cache } from '@/services/cache.service';

websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
});
```

本物の IP は、Web アプリケーション上の `proxyIP` に依存します。握手リクエストと普通の HTTP は同じ一式を通ります。リバースプロキシの後ろで、みんながゲートウェイの IP になると、レート制限が一帯のユーザーを誤って傷つけます。

レート制限は柔らかい制限です。上限を超えても切断しません。相手があるべきでないイベント名を探っているなら、[不正利用対策](/ja/websocket/abuse) のほうが向きます。枠が満ちると IP を封鎖し、切断します。
