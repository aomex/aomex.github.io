---
outline: deep
---

# サーバープッシュ SSE

「サーバーが継続的に押し、ブラウザが EventSource で聴く」GET API を一本作る。action で `ctx.sse()` を呼び、stream または send でイベントを出す。通知、進捗バー、相場更新向け。双方向で雑多なフレームなら WebSocket を検討。

```typescript
import { Router } from '@aomex/web';

export const router = new Router();

// [!code focus:13]
router.get('/events', {
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 }); // [!code highlight]
    await sse.stream(async (emit, signal) => {
      for await (const item of watchEvents({
        after: sse.lastEventId,
        signal,
      })) {
        emit({ id: String(item.id), event: 'item', data: item });
      }
    });
  },
});
```

優先は stream：クライアント切断で signal が abort、反復終了で自動後始末。close / タイマー掃除を減らせる。

`ctx.sse()` と `ctx.response.sse()` は等価。**まだ応答ヘッダーを書いていない**ときに呼ぶ。さもないとすぐ例外。SSE は応答全体を占有する。同じルート末尾でさらに `ctx.send` JSON しない。開いたあとステータス 200、Content-Type: `text/event-stream`。emit / send の data にオブジェクトを渡すと JSON シリアライズ。lastEventId はリクエストヘッダー由来で、初回接続はだいたい undefined。

## heartbeat と retry

ブラウザの長接続はリバプロにアイドルとみなされ切られやすい。`heartbeat` はコメント行を周期的に送って保活（よく約 15s；ローカル短測は `heartbeat: false`）。`retry` は切断後何ミリ秒で再接続するかの提案（通知ストリームはよく `3000`）。Nginx / CDN 経由の本番では両方を確認。

```typescript
const sse = ctx.sse({
  heartbeat: 10_000,
  retry: 3_000,
});
```

## 単発イベントのフィールド

毎回の `send` / `emit` に event 名、id、任意の単発 retry、data ペイロードを付けられる。オブジェクト data は自動 JSON シリアライズ。**id** を付けるとブラウザ再接続時に `Last-Event-ID` が付き、続きから送れる。複数イベント（`job` / `progress` / `ready`）が同居するときはフロントが `event` 名で聴く。

```typescript
sse.send({ data: { hello: 'world' } });
sse.send({ event: 'ready' });
sse.send({
  id: '42', // [!code highlight]
  event: 'job',
  retry: 5_000,
  data: 1,
});
```

## stream・再開・後始末

`stream` は「上流を読みながら emit」を一つのライフサイクルに包む。クライアント切断で **signal** が abort（Redis 購読やキュー watch に渡す）。反復終了で後始末し、手書きタイマーと close を省ける。`lastEventId` はリクエストヘッダー由来——あるイベントのあとから再開するのに使う。`onClose` で購読解除や監査。タスク終了で自ら `close()` してもよい（`stream` 終了時は自動呼び出し）。

```typescript
await sse.stream(async (emit, signal) => {
  // [!code focus:8]
  const after = sse.lastEventId;
  sse.onClose(() => {
    subscription.unsubscribe();
  });
  for await (const item of watchEvents({ after, signal })) {
    emit({ id: String(item.id), event: 'item', data: item });
  }
});
```

接続が閉じている／書き込み不可のとき、send は黙って無視する——「必ず届いた」と思わない。断線再開するならイベントに安定した id を付ける。でないと lastEventId が合わず、再接続は頭からになる。

::: warning
長接続が Nginx 等のリバプロ経由なら、フレームワークの X-Accel-Buffering: no に加え、ハートビートとプロキシのバッファ／タイムアウトも合わせる。さもないとアイドル切断されやすい。
:::

## response() でイベント表を宣言する

`response({ contentType: 'sse' | 'text/event-stream', ... })` を掛けると二点ある。OpenAPI が出口をイベントストリームと知る；`content` を**イベント名 → data 規則**にすると `ctx.sse().send` / `emit` が狭まり、`event` と `data` が一対一になる。簡略記法 `sse` は入口で `text/event-stream` に正規化。SSE は `statusCode: 200` のみ（EventSource は非 200 で接続失敗）。

これは型とドキュメントの制約だけで、action 内の `ctx.sse()` によるフレーム書き込みの**代わりにはならない**——フレームは自分で send / stream する。

```typescript
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/events', {
  // [!code focus:28]
  mount: [
    response({
      statusCode: 200,
      contentType: 'sse', // [!code highlight]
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
    // message キーは event を省略可（EventSource のデフォルトイベントに合わせる）
    sse.send({ data: 'plain' });
    await sse.stream(async (emit, signal) => {
      for await (const item of watchEvents({ signal })) {
        emit({ event: 'tick', data: { n: item.n } });
      }
    });
  },
});
```

イベント表を掛けたあと：`send({ event: 'tick', data: { n: 1, x: 1 } })` は型エラー（余剰キー）。`tick` で `event` は省略できない。キー `message` はデフォルトイベント——`send({ data: '...' })` でも明示の `event: 'message'` でもよい。

`content` は**空でないオブジェクト**必須（配列と `{}` は拒否）。イベント形状を縛らないなら `content` 自体を省略——メッセージは緩いまま。OpenAPI はイベント表を `text/event-stream` の `itemSchema` に書く（複数イベントは `oneOf`、各々に `event` const）。同ルートに 403 などエラー状態も掛けられる——型は `sse` + `throw` になり、`send` は注入されない。

圧縮ミドルウェアは通常 `text/event-stream` をスキップする。[Compress](/ja/web/middleware/compress) を参照。EventSource は GET のみ。クロスサイトで cookie を付けるなら [CORS](/ja/web/middleware/cors) を合わせる。

## 次のステップ

- [レスポンスの制約](/ja/web/response)（通常 JSON 出口と SSE イベント表の対照）
- [入出力の概要](/ja/web/)（他の Web ミドルウェアと一緒に掛ける）
- [Compress](/ja/web/middleware/compress)（イベントストリームを潰さない）
