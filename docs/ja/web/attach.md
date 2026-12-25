---
outline: deep
---

# ファイルアップロード

ブラウザでファイルを選ぶコントロールや、多くの App の画像選択は、`multipart/form-data` で送ります。同じフォームの中に、普通のテキストフィールドとファイルが一緒に入ります。これがファイルアップロードです。

aomex では、ルートの `body()` の中でファイルフィールドを [`rule.file()`](/ja/validators/rules/file) にします。検証が通ったら、`ctx.body` から一時ファイルのパスと要約を取り出し、**このリクエストが終わる前に**移します（オブジェクトストレージへ上げても、ローカルのディレクトリへコピーしてもよい）。`body()` を載せていない multipart のリクエストは、あなたのフィールドどおりにファイルを受け取りません。

先に [リクエストボディ](/ja/web/body) の `body()` が書けるようにしてください。`rule.file()` は `@aomex/web` が提供します。ルートファイルで `body` と `Router` を import すれば、型に `file()` が付きます。サイト全体のアップロード上限は [Web アプリのエントリ · body](/ja/web/#body) の `formData` にあり、既定では単一ファイル最大 50mb、1 回あたり最大 10 ファイルです。専用のメソッドは [rule.file()](/ja/validators/rules/file) を見てください。multer を別に入れる必要はありません。クライアントがそれしか送れない場合を除き、ファイルの API を JSON の Base64 受け取りに変えないでください。

## name と avatar を送る

`src/routers/avatar.router.ts` を新しく作ります。

```typescript
// src/routers/avatar.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/avatar', { // [!code focus:16]
  mount: [
    body({
      name: rule.string(),
      avatar: rule.file(),
    }),
  ],
  action: async (ctx) => {
    const { name, avatar } = ctx.body;
    ctx.send(201, {
      name,
      size: avatar.size,
      hash: avatar.hash,
    });
  },
});
```

クライアントは multipart で送る必要があります。`name` は普通のフィールド、`avatar` はファイルです。`Content-Type` を手で `application/json` にしないでください。

起動したあと、小さな画像を用意します。たとえばカレントの `./logo.png`:

```bash
curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada' \
  -F 'avatar=@./logo.png'
```

成功時のステータスは **201** で、JSON に `name`、`size`、`hash` があります。`avatar` を送り忘れると **422** です。

検証が通ったあと、ファイルオブジェクトでよく使うフィールドは次のとおりです。

| フィールド | 意味 |
| --- | --- |
| `filepath` | サーバ上の一時パス。ファイルを処理するときはここを読む |
| `size` | バイト数 |
| `mimetype` | 認識した種類 |
| `hash` | ファイルの要約 |
| `hashAlgorithm` | 要約のアルゴリズム。いまは `'md5'` |
| `originalFilename` | クライアント側の元のファイル名 |

業務では `filepath` と `hash` を一番よく使います。本番では、action の中でファイルをオブジェクトストレージへ上げるかコピーしてから返してください。

::: warning
応答を返す前に、ファイルを移すかアップロードし終えていないと、一時パスが次の瞬間も読める保証はありません。リクエストが終わると一時ファイルは削除されます。
:::

複数のファイルを同じフィールド名で送るときは、`rule.array(rule.file())` と書きます。このとき `ctx.body` の対応フィールドはファイルオブジェクトの配列です。以下を見てください。

## サイズと画像の種類を制限する

`rule.file().maxSize()` / `.mimeTypes()` は、検証の段階で大きすぎるファイルや種類の合わないファイルを止めます。action に入ってからもう一度ディスクを読む必要はありません。アプリ側の `formData` と同時にあるときは、**より厳しい方**を取ります。ルートだけ直して 413 が出たときは、両方の層を確認してください。

2mb を超えないファイルだけ受け取る:

```typescript
body({
  avatar: rule.file().maxSize('2mb'),
});
```

png だけ、またはすべての画像:

```typescript
body({
  avatar: rule.file().mimeTypes('.png', 'image/*'),
});
```

`maxSize` にはバイト数、または `'2mb'`、`'15KB'` のような文字列を書けます。`mimeTypes` には拡張子（`'.png'`）か MIME（`'image/jpeg'`、`'image/*'`）を書けます。ファイル内容から種類を判別できるときは、クライアントが申告した種類だけを信じず、ファイル内容を正とします。

プレーンテキスト、CSV、HTML、SVG などには、安定したファイルヘッダがないことが多いです。既定では、種類を判別できないと拒否します。こうしたファイルでは、さらに `fallbackToMimetype()` を呼び、クライアントが宣言した Content-Type と照らすようにします。

```typescript
rule.file().mimeTypes('image/svg+xml').fallbackToMimetype(),
```

::: warning
公開のアバターでは、`fallbackToMimetype()` を安易に開けないでください。開けると、クライアント自身が申告する種類により頼るので、社内などアップロード側を制御できる場面向きです。
:::

`mimeTypes` に識別できない値を書くと、設定の段階でエラーになり、種類を制限したつもりなのに実際は全部通ってしまう、という状態を避けます。

フィールド単位の `maxSize` は、このフィールドだけを狭めます。たとえばフィールドが 2mb を許し、アプリ側がまだ 50mb なら、2mb を超えると検証段階で失敗します（フィールド規則の失敗は **422**）。アプリ側の単一ファイル上限を超えたときは **413** です。

## 同じフィールドで一度に複数の添付を送る

HTML で同じ名前のファイルフィールドが複数あるとき、または一度に複数ファイルを選ぶときは、`rule.array(rule.file())` で配列として受け取ります。`.length({ max: n })` で、このフィールドが一度にいくつまでかを制限し、大きなファイルを詰め込みすぎないようにします。

`src/routers/ticket.router.ts` を新しく作ります。

```typescript
// src/routers/ticket.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/tickets', {
  mount: [
    body({
      title: rule.string(),
      attachments: rule.array(rule.file().maxSize('10mb')).length({ max: 5 }), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    ctx.send({
      title: ctx.body.title,
      count: ctx.body.attachments.length,
    });
  },
});
```

```bash
curl -X POST http://localhost:3000/tickets \
  -F 'title=hello' \
  -F 'attachments=@./a.png' \
  -F 'attachments=@./b.png'

curl -i -X POST http://localhost:3000/tickets \
  -F 'title=hello'
```

1 本目では `"count": 2` が見えるはずです。2 本目は `attachments` を送っていないので **422** です。先にカレントディレクトリに `a.png` と `b.png` を用意してください。同じリクエストのすべてのファイル合計は、アプリ側の `formData.maxFiles` にも制限され、ルート上の個数とより厳しい方を取ります。

## 先にサイト全体の formData 上限を変える

ファイルの制限は二層です。

| 層 | どこで変えるか | 何を見るか |
| --- | --- | --- |
| `WebApp.body.formData` | `src/web.ts` | サイト全体の既定: 単一ファイルのサイズ、ファイル数、フィールド合計 |
| `body()` + `rule.file()` | ルート | この API がどのフィールドを受け取るか、このフィールドの種類とサイズ |

大きなファイルを扱うサイトでは、先に全体の上限を調整し、具体的なフィールドでさらに締めます。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  body: {
    formData: { // [!code focus:5]
      maxFileSize: '20mb',
      maxFiles: 10,
      maxFields: 100,
    },
  },
  mount: [routers('./src/routers')],
});
```

| 子プロパティ | 既定 | 超えたとき |
| --- | --- | --- |
| `maxFileSize` | `50mb` | **413** |
| `maxFiles` | `10` | **413** |
| `maxFields` | `100`（テキストフィールドとファイルフィールドの合計） | **413** |

アップロードしたファイルは、全体をメモリに読み込まず、いったんディスクの一時ディレクトリに落ちます。あとからオブジェクトストレージへストリームで送りやすくなります。JSON のリクエストボディの上限は別の項目 `payload.maxSize` で、アップロードとは同じ枠ではありません。[リクエストボディ](/ja/web/body) を見てください。

`rule.file()` を入れ子のオブジェクトに書かないでください。例: `{ profile: { avatar: rule.file() } }`。multipart のフィールド名は平坦で、入れ子の名前とは合わず、ファイルを受け取れません。クライアントには平坦なフィールド名を使ってもらい、schema も平坦に書いてください。

JSON でファイルを送る、または curl で `-F` を忘れて `-d` を使うと、`rule.file()` と合わず 422 になります。ルート上の `maxSize('20mb')` だけ変え、アプリ側がまだより厳しいときは、より厳しい方が正です。action で `filepath` だけクライアントに返し、自分では移さないと、応答が終わったあとファイルはなくなり、クライアントもあなたのマシン上の一時パスには届きません。

JSON とフォームのフィールドの検証は [リクエストボディ](/ja/web/body) を見てください。
