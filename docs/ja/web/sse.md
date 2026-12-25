---
outline: deep
---

# サーバー送信 SSE

[SSE](https://developer.mozilla.org/ja/docs/Web/API/Server-sent_events)（Server-Sent Events、サーバー送信イベント）は HTTP の API の一種です。接続が張られたあと、**サーバーはブラウザへメッセージを送り続けられ**、ブラウザが繰り返し聞きに行く必要はありません。ページでは `EventSource` で受けます。通知、進捗バー、相場の更新向きです。双方が頻繁に送り合い、メッセージの種類も多いなら、[WebSocket](/ja/websocket/) を検討してください。

aomex では、ルートの action の中で `ctx.sse()` を呼んでこのストリームを開き、`send` または `stream` でイベントを外へ出します。`ctx.sse` は Web コンテキストに付いているメソッドで、別パッケージは不要です。サービスがまだ上がっていないときは、先に [Web アプリのエントリ](/ja/web/) と [API ルート](/ja/web/router) を見てください。ブラウザの `EventSource` は **GET しか送れません**。クロスオリジンが必要なら [CORS](/ja/web/middleware/cors) を設定します。圧縮ミドルウェアは普通イベントストリームを飛ばします。[レスポンス圧縮](/ja/web/middleware/compress) を見てください。

SSE は応答全体を占有します。開いたあと、同じルートの末尾でさらに JSON を `ctx.send` しないでください。開く時点では、**まだクライアントへ応答を書き始めていない**必要があります。そうでないとエラーになります。開いたあとのステータスコードは **200**、`Content-Type` は `text/event-stream` です。

## まず固定のイベントを二本送る

`src/routers/events.router.ts` を新しく作ります。

```typescript
// src/routers/events.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/events', { // [!code focus:8]
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 });
    sse.send({ event: 'ready', data: { ok: true } });
    sse.send({ event: 'tick', data: { n: 1 } });
    sse.close();
  },
});
```

`ctx.sse()` と `ctx.response.sse()` は同じメソッドです。`retry: 3_000` はブラウザに、切断したら 3000 ミリ秒後に再接続する、と伝えます。`data` がオブジェクトなら、自動で JSON テキストになります。

起動したあと:

```bash
curl -N http://localhost:3000/events
```

`-N` はバッファしない意味で、すぐプッシュを見やすくします。次のような内容が順に見えるはずです。

```
retry: 3000

event: ready
data: {"ok":true}

event: tick
data: {"n":1}
```

ブラウザのコンソールで `new EventSource('/events')` を実行しても構いません（ページが API と同じオリジンか、CORS を設定済みであること）。

接続がすでに閉じている、または書き込めないとき、`send` はそのまま無視し、**相手が必ず受け取る保証はありません**。大事なデータはやはり保存し、クライアントが再接続したら普通の HTTP で状態を補ってください。

## ハートビートと再接続の間隔

`ctx.sse({ ... })` には次を書けます。

| オプション | 何をするか | 既定 | いつ変えるか |
| --- | --- | --- | --- |
| `heartbeat` | 何ミリ秒ごとにコメント行を送り、途中のプロキシが空き接続を切らないようにする。単位はミリ秒 | `15000`（15 秒） | 本番で Nginx / CDN を通すときは開けたまま。ローカルで業務イベントだけ見たい、ログがうるさいときは閉じてもよい |
| `retry` | ストリームの先頭に書き、切断したら何ミリ秒後に再接続するかをクライアントに勧める。単位はミリ秒 | 書かなければこのフィールドは送らない | 通知系の長い接続ではよく `3000` |

ハートビートを閉じるには、`heartbeat: false` または `0` を渡します。

```typescript
const sse = ctx.sse({
  heartbeat: 10_000,
  retry: 3_000,
});
```

::: warning
長い接続が Nginx などのリバースプロキシを通るとき、フレームワークはプロキシのバッファを切るヘッダを付けますが、ハートビートの間隔とプロキシ自身のタイムアウトは合わせておく必要があります。そうしないと、接続が空きとみなされて切れやすいです。
:::

## 一本のイベントに入るフィールド

毎回の `send` には次のフィールドを付けられます。

| フィールド | 何をするか |
| --- | --- |
| `data` | ペイロード。文字列はそのまま送り、オブジェクトは先に JSON にする。省略してよい |
| `event` | イベント名。書かないとき、ブラウザは既定の `message` イベントとして扱う |
| `id` | イベント番号。ブラウザは最後の id を覚え、再接続時に戻してくるので、次の一本から続きを送りやすい |
| `retry` | この一本以降の再接続間隔だけを変える（ミリ秒） |

複数のイベントが同時にあるとき（たとえば `job` / `progress` / `ready`）、フロントはイベント名ごとに別々に聞き分けます。

```typescript
sse.send({ data: { hello: 'world' } });
sse.send({ event: 'ready' });
sse.send({
  id: '42', // [!code highlight]
  event: 'job',
  retry: 5_000,
  data: { step: 1 },
});
```

切断後の続き送りをするなら、イベントに安定した `id` を付けてください。そうしないと再接続時に対応が取れず、最初から送るしかありません。

## データ源に合わせて送り、切れたら止める

よりよく使う書き方は `stream` です。非同期関数を渡すと、フレームワークが `emit`（一本送る）と `signal`（接続が切れたときにキャンセル済みと印が付く）を渡してくれます。関数が終わるかクライアントが切れたら、この SSE は自動で閉じます。優先して使い、タイマーと close を手で並べるのを減らしてください。

`sse.lastEventId` は、ブラウザが再接続時に戻してきた番号です。最初の接続、またはイベントに一度も `id` を書いていないときは `undefined` です。`sse.onClose` は接続が閉じたときにやる後始末を登録します。登録時点ですでに閉じていれば、コールバックはすぐ実行されます。タスクを送り切ったら、自分で `sse.close()` しても構いません（`stream` が終わると自動で閉じます）。

`sse.signal` と `stream` の 2 つ目の引数は同じキャンセル信号で、購読やキューの待ち受けに渡せます。クライアントが去ったとき、上流の読み取りも止まります。

ルートを継続して送る形に変えます（`watchTicks` は自分のデータ源に置き換えてください。下ではタイマーで模擬しています）。

```typescript
// src/routers/events.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/events', {
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000, heartbeat: 10_000 });
    await sse.stream(async (emit, signal) => { // [!code focus:15]
      let n = Number(sse.lastEventId ?? '0');
      const timer = setInterval(() => {
        n += 1;
        emit({ id: String(n), event: 'tick', data: { n } });
      }, 1000);
      sse.onClose(() => {
        clearInterval(timer);
      });
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => {
          resolve();
        });
      });
    });
  },
});
```

```bash
curl -N http://localhost:3000/events
```

およそ 1 秒ごとに `tick` が一本見えるはずです。Ctrl+C で curl を切ったあと、サーバー上のタイマーは消えるはずです（この接続のためにプロセスが送り続けるべきではありません）。前回の番号を付けて再接続します。

```bash
curl -N -H 'Last-Event-ID: 5' http://localhost:3000/events
```

次の一本は `6` から始まるはずです（上の例は `lastEventId` を起点にしています）。

## response() でイベントの形を絞る

`response({ contentType: 'sse', ... })` を載せると、二つのことがあります。OpenAPI がこれをイベントストリームだと知ること。さらに `content` を書くと、「イベント名 → data の規則」で `ctx.sse().send` を絞ること。略記の `'sse'` でも、完全な `'text/event-stream'` でも構いません。SSE は `statusCode: 200` だけを許します（ブラウザの EventSource は 200 以外に出会うと切断します）。普通の JSON 応答の宣言は [レスポンスの制約](/ja/web/response) を見てください。

これは型とドキュメントだけを縛り、action の `ctx.sse()` の**代わりにはなりません**。実際に接続へイベントを書くのは、やはり自分で `send` / `stream` する必要があります。

`content` は**空でないオブジェクト**でなければなりません。配列も `{}` も渡さないでください。各イベントの形をまだ縛らないなら、`content` は省略します。キー名 `message` は「既定のイベント」を意味し、送るときに `event` を書かなくても、明示的に `event: 'message'` と書いても構いません。

```typescript
// src/routers/events.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/events', { // [!code focus:25]
  mount: [
    response({
      statusCode: 200,
      contentType: 'sse',
      content: {
        ready: {
          ok: rule.boolean(),
          message: rule.string().optional(),
        },
        tick: rule.object({ n: rule.number() }),
        message: rule.string(),
      },
      description: 'SSE イベントストリーム',
    }),
    response({ statusCode: 403 }),
  ],
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 });
    sse.send({ event: 'ready', data: { ok: true } });
    sse.send({ event: 'tick', data: { n: 1 } });
    sse.send({ data: 'plain' });
    sse.close();
  },
});
```

```bash
curl -N -i http://localhost:3000/events
```

`Content-Type: text/event-stream` と、`ready` / `tick` イベントが見えるはずです。

イベント表を載せたあと、`send({ event: 'tick', data: { n: 1, x: 1 } })` は型でエラーになります（フィールドが多い）。`tick` では `event` を省略できません。`message` の一本は `send({ data: 'plain' })` と書けます。

同じルートに 403 などのエラー宣言も載せられます。このとき型は「SSE を開ける」に「throw できる」が付き、普通の `ctx.send` JSON は提供されません。失敗は `ctx.sse()` を呼ぶ**前**に起きなければなりません（たとえば先に認証する）。そうでないとストリームがすでに開いており、JSON のエラー本体には変えられません。

OpenAPI はイベント表を `text/event-stream` に書き込みます。サイト全体で [レスポンスのエンベロープ](/ja/web/envelope) を開けていても、SSE は JSON に包まれません。
