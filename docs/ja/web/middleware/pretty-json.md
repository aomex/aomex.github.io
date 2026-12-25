---
outline: deep
---

# JSON の整形

API が既定で返す JSON は、よく 1 行に詰まっています。開発中にブラウザや `curl` でその body を見ると、あるフィールドを探すのが難しいです。JSON の整形とは、同じデータをインデントと改行のあるテキストにすることです。Content-Type は JSON のまま、フィールドも一つも欠けません。

`@aomex/pretty-json` の `prettyJson()` は、ルートが応答を書いたあとに JSON body を読みやすいテキストへ整えます。本番ではサイト全体で既定オンにしないでください。インデントでサイズがはっきり大きくなります。公開 API が query パラメータひとつで応答を膨らませてもいけません。すでに動く [Web アプリ](/ja/web/) と、`ctx.send({ ... })` するルートがある前提です。ミドルウェアは `src/web.ts` の `mount` に置きます。不慣れなら先に [ミドルウェア](/ja/core/middleware) を見てください。

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/pretty-json
```

## 開発中に載せ、curl でインデントが見えるはず

`prettyJson()` に引数を渡さないとき、**既定で整形します**（`enable` の既定は `true`、段ごとのインデントは 2 スペース）。ローカルで手軽に済ませるなら、引数なしで載せてよいです。より安全なのは環境で開くことで、この設定がそのまま本番に入らないようにします。

`src/web.ts` を開きます：

```typescript
// src/web.ts
import { prettyJson } from '@aomex/pretty-json';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    prettyJson({ // [!code focus:4]
      enable: process.env['NODE_ENV'] !== 'production',
      query: 'pretty',
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

オブジェクトを返すルートを用意します。例えば `src/routers/demo.router.ts` を開くか、新しく作ります：

```typescript
// src/routers/demo.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/demo/user', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

プロジェクトのルートで `pnpm start` を実行します。`NODE_ENV` が `production` でないとき：

```bash
curl -s http://localhost:3000/demo/user
```

成功時はだいたい次のとおり見えるはずです：

```json
{
  "id": 1,
  "name": "Ada"
}
```

`{"id":1,"name":"Ada"}` ではありません。ブラウザでこのアドレスを直接開いても、ページはインデント付きのテキストです。

`prettyJson()` は `ctx` にフィールドを足しません。フレームワークが JSON だと判断した body だけが書き換わります。オブジェクトモードの読み取りストリームも整形されます。普通のバイトストリーム（すでに stringify したテキストをストリームで出すなど）は整形されません。値が `undefined` のフィールドは JSON ではもともと捨てられるので、整形後も現れません。

ミドルウェアを `routers` の**後ろ**に載せると、ルートはすでに詰まった JSON を出しており、body はもう書き換わらず、1 行のまま見えます。

`prettyJson()` は既定でオンです。本番で `enable` を閉じ忘れると、大きな一覧の応答が詰まった JSON の数倍になることがあります。公開前に `curl` で、本番設定の body がまた 1 行に戻っているか見てください。

## サイト全体のスイッチ：`enable`

`enable` は「query を見ないとき、整形するかどうか」を決めます。

- 既定：`true`。
- 自分のマシンだけで動かし、body が大きくなってもよいなら `true` のままでよいです。
- 本番、または他人がアクセスする環境では `false` にします。閉じたあとも、下の `query` で必要なら開けます。

本番でサイト全体の整形を閉じる：

```typescript
prettyJson({
  enable: false,
  query: 'pretty',
}),
```

再起動して `/demo/user` をまた `curl` すると、body は 1 行に戻るはずです。まだインデントがあるなら、プロセスの `NODE_ENV` がそもそも `production` になっていないか、`query` が誤って発火していないかを確認します。

## アドレスの後ろにパラメータを付けたときだけ整形：`query`

`query` はクエリ文字列の**パラメータ名**です。リクエストの query に**このキーがある**と、`enable` が `false` でも整形します。`?pretty=true` と書く必要はなく、`?pretty` で足ります。

- 既定：未設定。未設定のとき、アドレスの後ろに `?pretty` を付けても**効きません**。
- 本番ではサイト全体を閉じ、内部調査用にスイッチだけ残すときに設定します。例えば `/internal/debug/state?pretty` にアクセスする。
- 公開ルートをこのスイッチの正式な機能にしてはいけません。誰でもこのパラメータを付けて応答を膨らませられます。

```typescript
prettyJson({
  enable: false,
  query: 'pretty',
}),
```

```bash
curl -s "http://localhost:3000/demo/user"
curl -s "http://localhost:3000/demo/user?pretty"
```

1 本目は 1 行、2 本目はインデント付きのはずです。パラメータ名は `query` の値と完全に一致している必要があります。`'pretty'` と設定したのに `?Pretty` や `?format=pretty` と書くと効きません。

## インデントは何スペースか：`spaces`

`spaces` は段ごとのインデントに使うスペース数で、オブジェクトを JSON テキストにするときのインデント幅に対応します。

- 既定：`2`。
- チームの約束が 4 スペース、またはもっと詰める / 広げるときに変えます。
- 大きくしても body が長くなるだけで、フィールドは変わりません。

```typescript
prettyJson({
  enable: true,
  spaces: 4,
}),
```

もう一度 `/demo/user` をリクエストすると、`"id"` の前は 2 スペースではなく 4 スペースのはずです。`spaces: 0` だと整形の効果がほとんど見えないので、普通は 2 か 4 のままにします。

整形後の body は長くなります。[圧縮](/ja/web/middleware/compress) である程度は戻せますが、根っこは pretty がテキストを広げていることです。本番で「先に整形してから圧縮」を公開 API の既定の形にしないでください。ローカルは `enable: true`、またはサイト全体を閉じて `?pretty` だけ。本番は `enable: false`。JSON の業務の形は [応答の制約](/ja/web/response) を見てください。
