---
outline: deep
---

# ETag

ブラウザやゲートウェイが同じ内容を取りに来るとき、毎回フルの body を送る必要はありません。[ETag](https://developer.mozilla.org/ja/docs/Web/HTTP/Reference/Headers/ETag) は応答に付く「内容の指紋」です。クライアントは次回 `If-None-Match` を付けます。指紋が変わっていなければサーバーは **304** だけ返し、body は付けないので帯域を節約できます。

`@aomex/etag` の `etag()` は、成功した GET / HEAD / QUERY 応答に自動で `ETag` を書きます。業務はこれまでどおり `ctx.send` します。公開設定やバージョン情報のように、しばらくほとんど変わらない API 向きです。ユーザーごとに違う注文一覧では、指紋を計算してもあまり効かないことが多いです。すでに動く [Web アプリ](/ja/web/) と GET ルートが 1 本ある前提です。グローバルミドルウェアは `src/web.ts` の `mount` に置きます。不慣れなら先に [ミドルウェア](/ja/core/middleware) を見てください。サイト全体で [応答のエンベロープ](/ja/web/envelope) を開いているなら、後述の「エンベロープは ETag を外す」を先に読んでください。

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/etag
```

## 載せたあと、2 回目のリクエストは 304 になるはず

`etag()` を `routers` の前に載せます。ルートが応答を書き終わるのを待ち、`ETag` を足すか、304 に変えるかを決めます。

```typescript
// src/web.ts
import { etag } from '@aomex/etag';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    etag(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

ほとんど変わらない API を用意します。`src/routers/config.router.ts` を開くか、新しく作ります：

```typescript
// src/routers/config.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/api/config', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send({ app: 'demo', version: '1.0.0' });
  },
});
```

プロジェクトのルートで `pnpm start` を実行します（このスクリプトが無いときは [Web アプリの入口](/ja/web/) の起動コマンドを使います）。一度叩き、応答ヘッダの `ETag` を控えます（内容が変わると値も変わるので、手元のマシンで見えた値を使います）：

```bash
curl -i http://localhost:3000/api/config
```

成功時はだいたい次のとおりです：

```http
HTTP/1.1 200 OK
ETag: "d~xxxxxxxx"
```

控えた指紋を付けて再送します：

```bash
curl -i -H 'If-None-Match: "前回の ETag をそのまま貼る"' http://localhost:3000/api/config
```

内容が変わっていなければ、ステータスは **304**、body は空です。ブラウザは再読み込み時にも `If-None-Match` を付けるので、ローカルでデバッグしていると Network パネルに 304 だけ出て JSON が見えないことがあります。そのときはハードリフレッシュするか、いったん `etag()` を外します。

`etag()` は `ctx` にフィールドを足しません。次の場合は応答を**書き換えません**：

- ステータスが 2xx ではない
- メソッドが GET、HEAD、QUERY ではない（データを変える POST はフルの body を返す）
- body が無い
- ルートがすでに `ETag` を書いている（書いた値を残し、304 もその指紋で判定する）
- body がディスクパスを持たない普通のストリーム（安定した指紋が出せない）

ディスクから読んだファイルストリームには弱い検証の指紋が付きます（値の先頭が `W/`）。

`etag()` を `routers` の**後ろ**に載せると、ルートはすでに終わっていて指紋が付かず、`curl` に `ETag` は見えません。

## エンベロープは ETag を外す

サイト全体で [応答のエンベロープ](/ja/web/envelope) を開いていると、エンベロープが body を書き換え、外側のステータスを 200 にします。body は当初の内容ではなくなっているので、フレームワークは**元の ETag を外し**、クライアントが古い指紋で新しい外側と照合しないようにします。

条件付きキャッシュが必要な API では、指紋がエンベロープ**後**の最終 body で計算されているか確認するか、その出口ではエンベロープを飛ばします。業務ルートは `response({ skipEnvelope: true })` を優先してください。詳細はエンベロープのページと [応答の制約](/ja/web/response) にあります。ここを飛ばすと、`etag()` は載せたのに応答に `ETag` が無く、いつまでも 304 になりません。

## 弱い検証：`weak`

`weak` は指紋を「強い検証」にするか「弱い検証」にするかを決めます。弱い検証の `ETag` は `W/` で始まります。弱い検証は「意味が同じなら変わっていないとみなす」ことで、1 バイト単位の一致は求めません。`etag()` のオプションはこれだけです。

- 既定：`false`（強い検証）。ディスクから読んだファイルストリームは例外で、その応答は既定で弱い検証です。
- 動的に組み立てた JSON でも意味が変わらなければ 304 にしたいとき、またはサイト全体を弱い検証にしたいときに開きます。
- 1 バイトでも違えば 304 にしてはいけないときは、既定のままにします。

```typescript
// src/web.ts の mount
mount: [
  etag({ weak: true }), // [!code highlight]
  routers('./src/routers'),
],
```

もう一度 `/api/config` を `curl -i` すると、`ETag` は `W/` で始まるはずです。例えば `W/"d~xxxxxxxx"`。この値を `If-None-Match` に入れ、内容が変わっていなければやはり 304 になるはずです。

`weak: true` にしても POST が ETag を書き始めることはなく、404 に指紋が付くこともありません。個性的な API にサイト全体で ETag を強制すると、CPU だけ増えて 304 のヒット率は低いままです。

## 圧縮・静的ファイルと並べる

静的ディレクトリ、圧縮、ETag はよく一緒に出ます。圧縮は body を書き換え、静的ファイルは自分のキャッシュヘッダをすでに持っていることがあります。載せる順番が、「指紋がどの body に対して計算されるか」に効きます。変えたあとは実リクエストで確認します。1 回目に `ETag` があるか、2 回目に `If-None-Match` を付けて 304 になるか、サイズが想定どおりか。

よくある並べ方は、先に `etag()`、そのあと圧縮と静的ファイルです（`curl` で見えた 304 とサイズを正とします）。`compress` と `serveStatic` は別途インストールします。[圧縮](/ja/web/middleware/compress) と [静的ファイル](/ja/web/middleware/serve-static) を参照してください：

```typescript
// src/web.ts の mount 例
import { compress } from '@aomex/compress';
import { etag } from '@aomex/etag';
import { serveStatic } from '@aomex/serve-static';
import { routers } from '@aomex/web';

mount: [
  etag(), // [!code highlight]
  compress(),
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
],
```

ローカルで JSON デバッグがいつも 304 に阻まれるなら、本番だけ ETag を載せます（`process.env` はブラケット）：

```typescript
mount: [
  ...(process.env['NODE_ENV'] === 'production' ? [etag()] : []),
  routers('./src/routers'),
],
```

流量が大きいときはキャッシュを CDN に任せてもよいです。アプリ内の ETag は、304 の意味を自分で制御したいときに向きます。本番では静的・半静的な API で開くのがおすすめです。高度にパーソナライズされた API はサイト全体に載せる必要はありません。ローカルデバッグが 304 に阻まれるときは載せないか、ハードリフレッシュしてから JSON を見ます。
