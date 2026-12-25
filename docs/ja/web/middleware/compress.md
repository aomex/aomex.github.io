---
outline: deep
---

# 応答の圧縮

API が一度に大きな JSON、帳票、テキストを返すとき、応答本体を小さくしてからブラウザへ送ると帯域を節約でき、弱い回線でも早く結果が見えます。ブラウザはリクエストに `Accept-Encoding` を付け、自分が解けるアルゴリズムを宣言します。サーバーは一つ選んで圧縮し、応答ヘッダに `Content-Encoding` を書きます。

`@aomex/compress` の `compress()` がその仕事をします。よくあるアルゴリズムは gzip、Brotli（応答ヘッダでは `br`）、zstd、deflate です。クライアントがすべて対応しているとき、優先順は **zstd → br → gzip → deflate** です。

**本番では Nginx や CDN での圧縮を優先**します（Nginx のよくある書き方は `gzip on;`。Brotli は別モジュールが必要です）。圧縮は CPU を食うので、ゲートウェイに置く方が向いています。本機から Node に直結して前段にリバースプロキシが無いとき、またはゲートウェイがあるエンコーディングをまだ圧縮できないときだけ、アプリに `compress()` を載せます。アプリとゲートウェイで同じ応答を二重に圧縮しないでください。すでに動く [Web アプリ](/ja/web/) と、JSON を返すルートがある前提です。`mount` はミドルウェアを順番に `WebApp` へ載せることで、不慣れなら先に [ミドルウェア](/ja/core/middleware) を見てください。

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/compress
```

## 先に載せ、大きな JSON で応答ヘッダを見る

エッジが**同じ応答を圧縮していない**ことを確認してから、`compress()` を `src/web.ts` の `mount` に載せます。ミドルウェアは後ろのルートが body を書き終わるのを待ち、`Accept-Encoding` で圧縮するかを決めます。業務はこれまでどおり `ctx.send` し、action で gzip を判定する必要はありません。

```typescript
// src/web.ts
import { compress } from '@aomex/compress';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    compress(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

おすすめの順番：アクセスログ、[応答時間](/ja/web/middleware/response-time) を前に置く。`compress()` はルートの近くに置き、最終的な body が見えるようにします。`routers` の**後ろ**に載せると、ルートがすでに応答を出しているので圧縮まで回らず、応答ヘッダに `Content-Encoding` は出ません。

既定では約 1024 バイト未満の body は圧縮しません。検証のため、ルートで明らかに 1KB を超える JSON を返します。`src/routers/demo.router.ts` を開くか、新しく作ります：

```typescript
// src/routers/demo.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/demo/large', { // [!code focus:8]
  action: async (ctx) => {
    const items = Array.from({ length: 80 }, (_, i) => {
      return { id: i, name: `item-${i}`, note: 'compress-demo-padding' };
    });
    ctx.send({ items });
  },
});
```

アプリを起動したあと（スキャフォールドではよく `pnpm start`）：

```bash
curl -i -H 'Accept-Encoding: gzip' http://localhost:3000/demo/large
```

成功時、応答ヘッダに次があります：

```http
Content-Encoding: gzip
Vary: Accept-Encoding
```

`curl` は既定では gzip を宣言しないことがあるので、上のコマンドでは `Accept-Encoding` を付けています。クライアントがどのエンコーディングも受け付けないとき、body が大きくても圧縮せず、このときは `Vary: Accept-Encoding` が見えます。ブラウザの Network パネルでは、同じリクエストの Size 列が、圧縮後は未圧縮より小さくなるのが普通です。

`compress()` を載せると、後ろのルートで `ctx.needCompress` を書けます。`true` はこの応答で圧縮を強制的に試し、`false` はこの応答を圧縮しません。書かなければ閾値、型、クライアントの能力で自動判定します。

次の場合は圧縮**しません**（応答ヘッダに `Content-Encoding` が無い、またはもともと書いたエンコーディングのまま）：

- body が無い、またはステータス自体に本文が無い（例えば 204）
- HEAD リクエスト
- 応答がすでに `Content-Encoding` を持っている（例えば静的ファイルが事前圧縮済みを出した）
- `Cache-Control` に `no-transform` がある
- Content-Type が `text/event-stream`（[SSE](/ja/web/sse)）。`ctx.needCompress = true` と書いても圧縮せず、イベントストリームを一塊に溜めてから送らないようにします

画像（例えば `image/png`）は既定で圧縮しません。バイナリのダウンロードで Content-Type が `application/octet-stream` のとき、既定の圧縮可能判定は圧縮できるとみなします。圧縮したくないときは後述の `filter` を使うか、そのルートで `ctx.needCompress = false` と書きます。

Nginx / CDN がすでに gzip や Brotli をしているときにアプリでも `compress()` を載せると、サイズは必ずしも小さくならず、CPU と遅延は二重にかかることがあります。どちらか一方だけ残します。

## 小さい応答は圧縮しない：`threshold`

`threshold` は「body が少なくともこの大きさなら圧縮する」です。小さすぎる JSON は圧縮すると逆に大きくなるか、ほとんど節約できず、CPU だけ無駄になります。

- 既定：`1024`。数字、または単位なしの文字列は、単位がすべて **byte** です。`'4kb'`、`'23kb'`、`'1mb'` とも書けます。
- エクスポートや大きな一覧では大きくしてよいです。小さい応答も圧縮する価値があると確認してから小さくします（まれです）。
- 体積を見るのは**非ストリーム**の body だけです。ファイルストリームや長さ不明のストリームはこの門を通りません。
- `ctx.needCompress = true` のとき、この門は飛ばされます。

`src/web.ts` を開き、すでに載せた `compress()` に閾値を足します：

```typescript
compress(), // [!code --]
compress({ // [!code ++]
  threshold: '4kb', // [!code ++]
}), // [!code ++]
```

だいたい 2KB の API をもう一度叩きます。`Content-Encoding` は出ないはずです。閾値を既定か `'1kb'` に戻すと、同じリクエストで圧縮ヘッダが再び出るはずです。

閾値を大きくしすぎる（例えば `'10mb'`）と、日常の一覧 API はいつまでも圧縮されません。解析できない単位を書くと、起動時や最初の圧縮で失敗することがあるので、型のヒントに従って `'4kb'` のような書き方に戻します。

## ある種の応答だけ圧縮する：`filter`

`filter` は応答の Content-Type で圧縮するかを決めます。`true` を返したときだけ続けます。

- 既定：[compressible](https://www.npmjs.com/package/compressible) で判定します（テキスト、JSON、JavaScript などは圧縮可。よくある画像、動画は圧縮不可）。
- JSON だけ圧縮してほかのテキストは通したいとき、または既定では `application/octet-stream` を圧縮可とみなすが、自分のダウンロード API は圧縮したくないときに、自分の関数を書きます。
- `ctx.needCompress = true` のときは、`filter` を**もう聞きません**。`ctx.needCompress = false` なら応答ごと飛ばし、`filter` も聞きません。

```typescript
compress({
  threshold: '2kb',
  filter: (contentType) => { // [!code highlight]
    return contentType.includes('json') || contentType.startsWith('text/');
  },
}),
```

JSON を返す大きな API には、やはり `Content-Encoding` が付くはずです。あるルートが型を `application/javascript` にすると、上の関数では圧縮しません。`filter` を逆に書く（圧縮すべきなのに `false` を返す）と、Network の Size は小さくならず、`Content-Encoding` もありません。

## 1 本のルートだけ強制オン / オフ

サイト全体の規則では届かない出口は、**action の中で**この 1 本だけ変えます。1 本のためにサイト全体の `filter` を変えないでください。

強制圧縮（`threshold` に届いていなくても）。`src/routers/demo.router.ts` を開き、追記します：

```typescript
router.get('/demo/small-but-compress', {
  action: async (ctx) => {
    ctx.needCompress = true; // [!code highlight]
    ctx.send({ ok: true, note: 'short body' });
  },
});
```

補完に `needCompress` が出ないときは、まず `compress()` が本当にグローバル `mount` に載っているか、[アプリの入口](/ja/web/) に沿って `WebApp.Infer` をしたかを確認します。それでも型が無いときは、こう書けます：

```typescript
import type { CompressProps } from '@aomex/compress';

(ctx as typeof ctx & CompressProps).needCompress = true;
```

あるダウンロードや独自ストリームは圧縮しない：

```typescript
router.get('/demo/raw', {
  action: async (ctx) => {
    ctx.needCompress = false; // [!code highlight]
    ctx.send({ items: ['still-json-but-do-not-compress'] });
  },
});
```

`needCompress = false` のあと、body が大きくクライアントが gzip に対応していても、`Content-Encoding` は出ないはずです。`true` と書いたのにまだ圧縮されないときは、SSE か、HEAD か、すでにエンコーディングがあるか、クライアントが対応アルゴリズムを宣言していないかを先に見てください。

SSE は既定ですでに飛ばすので、普通は `needCompress` を重ねて書く必要はありません。ほかの長接続でフレームを分け、溜め込みたくないストリームは、そのルートで `false` にするのがおすすめです。

## あるアルゴリズムを切る、または圧縮パラメータを変える

`zstd`、`br`、`gzip`、`deflate` の 4 オプションが、それぞれ一つのアルゴリズムを担当します：

- 書かない：有効にし、そのアルゴリズムの既定パラメータを使う（Brotli の既定品質は速めにして、CPU を使い切らない）。
- `false` と書く：このアルゴリズムを無効にする。クライアントがあなたが切ったアルゴリズムしか受け付けないとき、まだ対応している次の種類に切り替えます。一つも残らなければ圧縮しません。
- オブジェクトを書く：パラメータを Node の圧縮実装に渡します。フィールドは [Node.js zlib](https://nodejs.org/api/zlib.html) と同じです。自信が無ければ既定のままにし、まず「あるアルゴリズムを切る」で大半の問題を解決します。

エッジがすでに Brotli をしていて Node では gzip だけ残したいとき、またはあるクライアントがあるアルゴリズムでバグるときに切ります。CPU やサイズに明確な目標があるときだけ、少しずつパラメータを変えます。品質を上げすぎると、応答が遅くなります。

gzip だけ残し、Brotli と zstd を切る：

```typescript
compress({
  threshold: '4kb',
  br: false, // [!code highlight]
  zstd: false, // [!code highlight]
}),
```

このときリクエストヘッダが `Accept-Encoding: br, gzip` でも、`br` ではなく `Content-Encoding: gzip` が見えるはずです。

gzip のレベルを少し変えたいとき（数字が大きいほど普通は小さく遅く、具体的な範囲は Node のドキュメントに従う）：

```typescript
import zlib from 'node:zlib';
import { compress } from '@aomex/compress';

compress({
  gzip: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

Brotli の品質は `params` に書きます。こちらも先に Node のドキュメントを見てから変えます：

```typescript
import zlib from 'node:zlib';

compress({
  br: { // [!code focus:5]
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
    },
  },
}),
```

zstd、deflate のスイッチも同じ書き方です：`zstd: false`、`deflate: false`。オブジェクトにするときはそのアルゴリズムの既定パラメータを使い、Node のドキュメントに沿ってフィールドを変えます：

```typescript
compress({
  zstd: false,
  deflate: false,
}),
```

```typescript
import zlib from 'node:zlib';

compress({
  zstd: {},
  deflate: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

4 つのアルゴリズムをすべて `false` にすると、ミドルウェアは `Vary: Accept-Encoding` は書きますが、`Content-Encoding` は永遠に出ません。「compress を載せていない」とは違いますが、流量を節約する目的は同じく達しません。

## ETag、静的ファイルと一緒に使う

[静的ファイル](/ja/web/middleware/serve-static) がディレクトリ内の `.gz` / `.br` をすでに出したとき、応答には `Content-Encoding` が付き、アプリ層の `compress()` は飛ばして二重圧縮を避けます。

[ETag](/ja/web/middleware/etag) と重ねるとき、圧縮は body を書き換えます。載せ順を変えたあと、実リクエストで二つを見ます。`If-None-Match` を付けても 304 になるか、サイズが小さくなったか。

ローカルで Node に直結するときは `compress()` を載せてよいです。本番に Nginx / CDN があるときはエッジ圧縮を優先し、アプリ層では載せません。エッジがまだ圧縮できないときにアプリ内圧縮を考え、ゲートウェイ側の同類モジュールは切ります。
