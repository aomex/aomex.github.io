---
outline: deep
---

# 静的リソース

フロントをビルドしたあとの `dist`、サイト上の `public` の画像、ユーザーに渡すインストーラは、どれもディスク上のファイルです。静的リソースのミドルウェアは、あるディレクトリを HTTP に対応付けます。ブラウザが `/hello.txt` を要求すると、そのディレクトリから対応するファイルを探して送ります。パスがどのファイルにも当たらないときはエラーにせず、後ろの API ルートへ渡します。

`@aomex/serve-static` の `serveStatic()` は、指定したルートディレクトリだけを配信します。ルートディレクトリをプロジェクトルートや `node_modules` に向けないでください。ソースや依存がダウンロードされることがあります。すでに動く [Web アプリ](/ja/web/) がある前提です。静的ミドルウェアは業務ルートの**前**に載せるのが普通です。先にファイルを試し、無ければ API へ入ります。

公開ファイルだけを置くディレクトリがまだ無ければ、プロジェクトのルートに `public` フォルダを新しく作ります。以下ではまずこれを使います。

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/serve-static
```

## 先にファイルを 1 つ送る

`public` にテキストを置きます。例えば `public/hello.txt` に `world` と書きます。

`src/web.ts` を開き、静的ミドルウェアを `routers` の前に載せます。`root` は必須で、さっきのディレクトリを指します：

```typescript
// src/web.ts
import { serveStatic } from '@aomex/serve-static';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    serveStatic({ root: './public' }), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

プロジェクトのルートで `pnpm start` を実行し、続けて：

```bash
curl -i http://localhost:3000/hello.txt
```

成功時はステータス 200、body は `world` です。応答ヘッダにはたいてい `Content-Type`、`Content-Length`、`Last-Modified`、それに既定の `Cache-Control: public, max-age=0` もあります。ブラウザで同じアドレスを開いても `world` が見えるはずです。

存在しない名前、例えば `/no-such.txt` をリクエストすると、静的ミドルウェアはヒットせず、リクエストはルートへ入ります。ルートにもこのパスが無ければ、静的ミドルウェアが作ったページではなく、アプリの 404 が見えます。

ファイルを探すのは **GET** と **HEAD** だけです。`/hello.txt` に POST すると静的層を飛ばし、後ろのルートへ渡します。

ミドルウェアは明らかに安全でないパスを拒否します。`..` で `root` の外へ出ようとするもの、エンコードされた `..`、パス中の空バイト、パス中のドットファイル（`/.env`、`/.git/config` など）。これらのリクエストは未ヒット扱いで後ろへ進み、ファイル内容は送りません。

`root: '.'`、または `node_modules` や `.env` を含むディレクトリを指すと、公開してはいけないファイルを HTTP に載せることになります。`root` は `public`、`dist`、または専用のダウンロードディレクトリだけを指します。

`serveStatic` を `routers` の**後ろ**に載せると、ある API がすでに 404 を出していれば、静的ファイルまで永遠に回らないことがあります。静的ディレクトリを前、API を後ろにします。

## ルートディレクトリ：`root`

`root` はディスク上の起点ディレクトリです。リクエストパスをこのディレクトリの下に繋いでファイルを探します。

- 既定値は無く、必ず書きます。
- 相対パスは**プロセスの現在の作業ディレクトリ**基準です（普通は起動コマンドを実行したプロジェクトルート）。`'./public'` と書くときは、プロジェクトルートで起動してください。
- ディレクトリを間違えると、`/hello.txt` は 404 になるか API へ入ります。プロジェクトルートを指すと、ダウンロードしてはいけないファイルを送ることがあります。

```typescript
serveStatic({
  root: './dist',
}),
```

フロントのビルド成果物が `dist` にあるときは、`root` を `'./dist'` に変え、`/index.html` や `/` をリクエストします。

## ディレクトリにアクセスしたときのトップ：`indexFile`

ブラウザが `/` や `/docs/` を開くとき、パスが指すのはファイルではなくフォルダです。このときミドルウェアはトップのファイル名をもう一段繋ぎます。

- 既定：`'index.html'`。
- 入口が `app.html` ならここを変えます。
- `false` にする：トップを自動では探しません。ディレクトリへのアクセスは未ヒット扱いで、後ろのルートへ渡します。ダウンロードディレクトリではよくこれを使い、`index.html` を誤って送らないようにします。

入口が `index.html` でないとき：

```typescript
serveStatic({
  root: './public',
  indexFile: 'app.html',
}),
```

続けて `http://localhost:3000/` をリクエストすると、`app.html` の内容が見えるはずです。ファイルが無いときは、このリクエストは未ヒットです。

ダウンロードディレクトリにトップは不要：

```typescript
serveStatic({
  root: './downloads',
  indexFile: false,
}),
```

このとき `/` へのアクセスはある HTML を返さず、後ろのミドルウェアか 404 へ進むはずです。

## 隣にすでに `.br` / `.gz` がある：`useCompressedFile`

ビルドツールは `app.js` の隣に `app.js.br`、`app.js.gz` を生成することがあります。クライアントが対応するエンコーディングを解けると宣言していれば、これらの既存ファイルを直接送った方が、Node でその場で圧縮するより CPU を節約できます。

- 既定：`true`。
- 探す順：クライアントが `br` を受け付け、かつ `.br` があるときは Brotli。そうでなくクライアントが gzip を受け付け、かつ `.gz` があるときは gzip の事前圧縮ファイル。
- エッジ（Nginx / CDN）がすでに圧縮を担当しているとき、またはディレクトリにこれらの隣ファイルがそもそも無いときは切れます。切ったあとは元のファイルだけを送り、ディスク上の `.br` / `.gz` も見に行きません。

```typescript
serveStatic({
  root: './dist',
  useCompressedFile: false,
}),
```

検証：`dist` に `app.js` と `app.js.br` を置いたあと、既定の `true` のまま実行します：

```bash
curl -i -H 'Accept-Encoding: br' http://localhost:3000/app.js
```

`.br` にヒットすると、応答ヘッダに `Content-Encoding: br` があります。`.gz` だけがあり、クライアントが gzip を宣言していれば、`Content-Encoding: gz` が見えます。`useCompressedFile` を切ると、同じリクエストはエンコーディングヘッダ無しの元の `app.js` を返すはずです。

静的層がすでに `Content-Encoding` を付けているとき、後ろの [圧縮](/ja/web/middleware/compress) は飛ばし、二重に圧縮しません。

## キャッシュヘッダ：`cacheControl`

静的ファイルはブラウザにキャッシュさせるのが向いていますが、HTML の入口と hash 付き JS では方針が違います。`cacheControl` は応答ヘッダ `Cache-Control` を書くためのものです。説明は [MDN：Cache-Control](https://developer.mozilla.org/ja/docs/Web/HTTP/Reference/Headers/Cache-Control) を見てください。

`cacheControl` を書かないとき、応答にまだこのヘッダが無ければ既定値 `public, max-age=0` を付けます。前のミドルウェアがすでに `Cache-Control` を書いていれば、静的層は上書きしません。

### 公開か、今のユーザーだけか：`publicOrPrivate`

キャッシュが共有か、今のユーザーだけのものかを決めます。

- `'public'`：ブラウザや CDN などがこの応答を保存できます。
- `'private'`：ユーザー自身のブラウザだけがキャッシュでき、プロキシは保存しません。ログイン状態があり人によって違うファイルに使います。
- 既定：`'public'`。

```typescript
serveStatic({
  root: './public',
  cacheControl: {
    publicOrPrivate: 'private', // [!code highlight]
  },
}),
```

`curl -i` で `Cache-Control` を見ると、`private` で始まるはずです。公開の JS / CSS は既定の `public` のままでよいです。ユーザーがダウンロードする私有のエクスポートを `public` にすると、CDN が甲のファイルを乙にキャッシュすることがあります。

### どれだけキャッシュするか：`maxAge`

どれだけ経ったら期限切れとするか。単位は**ミリ秒**です。応答ヘッダに書くときは秒に換算します（`max-age`）。

- 既定：`0`。ブラウザは毎回サーバーに確認してよいです。
- ファイル名に内容 hash がある JS / CSS（例えば `app.a1b2c3.js`）は長くキャッシュできます。よくあるのは 1 日：`86_400_000` ミリ秒。
- `index.html` は 0 かごく小さく保ちます。入口を 1 年キャッシュすると、リリース後もユーザーは古い殻を開きます。

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    maxAge: 86_400_000, // [!code highlight]
    immutable: true,
  },
}),
```

`curl -i` では `max-age=86400` が見えるはずです（ミリ秒が秒に換算済み）。`index.html` にも同じ長いキャッシュを付けると、リリース後に「どう再読み込みしても古いページ」になります。

### 期限前はもう聞かない：`immutable`

ブラウザに伝えます。期限切れになるまでは、ユーザーが強制再読み込みしても、このファイルが変わったかをサーバーに聞かなくてよい。

- 既定：`false`。
- hash 付きの静的リソースで、すでに長めの `maxAge` を設定しているときに開きます。
- `index.html` には開きません。入口のファイル名は変わらず内容は変わるので、`immutable` にするとユーザーは新しい版を取りにくくなります。

上の demo はすでに `immutable: true` も書いています。成功時、`Cache-Control` の末尾に `immutable` があります。

### 保存してよいが、毎回先に検証：`noCache`

名前は誤解しやすいです。「まったくキャッシュしない」ではなく、「保存してよいが、使う前に毎回オリジンへ更新の有無を確認する」です。

- 既定：`false`。
- HTML の入口で、ブラウザに毎回検証してほしいときに開きます。
- `noStore` との違い：`noCache` はコピーの保存をまだ許します。`noStore` はそもそも保存しません。

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    noCache: true, // [!code highlight]
  },
}),
```

応答ヘッダに `no-cache` が出るはずです。意図は「キャッシュ禁止」なのに `noCache` だけ開いた場合、ブラウザはコピーを残すことがあり、毎回検証するだけです。

### そもそも保存しない：`noStore`

ブラウザもプロキシも、リクエストや応答の内容を保存しないよう求めます。

- 既定：`false`。
- 機微な情報を含むダウンロード、一度きりのファイルのときに開きます。
- 長い `maxAge` と一緒に開くと喧嘩します。片方は 1 日キャッシュと言い、もう片方は保存するなと言います。機微なファイルは `noStore` にし、長い `maxAge` は付けません。

```typescript
serveStatic({
  root: './downloads',
  cacheControl: {
    noStore: true, // [!code highlight]
    publicOrPrivate: 'private',
  },
}),
```

`Cache-Control` に `no-store` があるはずです。

同じディレクトリに `index.html` と hash 付き chunk があるとき、**同じ**長くて `immutable` な `cacheControl` をすべてのファイルに使わないでください。静的ミドルウェアを 2 回載せ、別の `root` を使うか、入口は後ろのルートで個別に送り、短いキャッシュを書きます。サイト全体で一つの長いキャッシュは、リリース後に「ユーザーがまだ古いページにいる」よくある原因です。

## URL とディスクパスが一致しない：`formatPath`

ゲートウェイやフロントが `/assets/app.js` を要求し、ファイルは `./dist/app.js` に直接置いてあることがあります。`formatPath` は探す前にパスを書き換えます。

- 既定：変えず、リクエストパスをそのまま使います。
- 関数の引数はパス文字列と完全な `ctx` です。新しいパスを返します。
- 書き換えたあとも `root` の外へは出られません。`..` を書いても拒否されます。

```typescript
serveStatic({
  root: './dist',
  formatPath: (pathname) => { // [!code highlight]
    const trimmed = pathname.replace(/^\/assets/, '');
    return trimmed || '/';
  },
}),
```

`/assets/app.js` をリクエストすると `dist/app.js` にヒットするはずです。`formatPath` の接頭辞を間違えると、静的層はすべて未ヒットになり、リクエストは API へ落ち、「静的ファイルのミドルウェアが載っていない」ように見えます。

## 単一ページアプリで深いリンクを再読み込み

フロントのルートが `/users/1` のようなパスのとき、ディスクに `users/1` というファイルはありません。`serveStatic` だけ載せると、深いリンクの再読み込みは API へ落ち、404 になります。やり方はこうです。静的ミドルウェアはルートの前に置いたまま、実在する JS / CSS を処理します。ルートがすべて未ヒットになったあと、もう一度 `index.html` を送ります。

同じパッケージは `send(ctx, options)` もエクスポートします。ファイルを見つけて送れたら `true`、そうでなければ `false` を返します。オプションは `serveStatic` と同じです。

```typescript
// src/web.ts（mount の抜粋）
import { middleware } from '@aomex/common';
import { send, serveStatic } from '@aomex/serve-static';
import { routers } from '@aomex/web';

mount: [
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
  middleware.web(async (ctx) => { // [!code focus:11]
    const ok = await send(ctx, {
      root: './dist',
      formatPath: () => {
        return '/index.html';
      },
    });
    if (!ok) {
      ctx.throw(404);
    }
  }),
],
```

先に `dist/index.html` とビルドした JS が揃っていることを確認します。ブラウザで `/` を開くとフロントのページが見えるはずです。続けて `/users/1` のようなフロントのルートを開いて再読み込みしても、API の 404 JSON ではなく、同じ `index.html` に戻るはずです。`send` が失敗したのに `ctx.throw(404)` を忘れると、リクエストは空の応答で終わります。

この受け皿は `routers` の**後ろ**に置きます。そうしないと、本当の API パスも `index.html` に奪われることがあります。

流量の大きい本番では、静的はよく CDN / Nginx に任せます。Node は受け皿や社内向きにまだ向いています。ローカルでは `serveStatic` をビルド成果物か `public` に向ければ足ります。条件付きキャッシュは [ETag](/ja/web/middleware/etag) を見てください。
