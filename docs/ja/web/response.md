---
outline: deep
---

# レスポンスの制約

API の処理が終わったら、結果をクライアントに書き戻します。成功は `ctx.send`、業務上の拒否は `ctx.throw`、リダイレクトは `ctx.redirect`、ファイルのダウンロードは `ctx.download` です。

さらに TypeScript と OpenAPI で「この API はどのステータスコードを返しうるか、成功時の body はどんな形か」をはっきり書きたいときは、ルートの mount に `response()` を載せます。実行時に、あなたが send した内容をもう一度検査することは**ありません**。ただし上のメソッドの型を絞り、API ドキュメントに書き込みます。200 だけと宣言したのに、action で `send(201, ...)` すると、コンパイラがエラーを出します。これは意図した動きです。

サービスがまだ上がっていない、またはルートがまだないときは、先に [Web アプリのエントリ](/ja/web/) と [API ルート](/ja/web/router) を見てください。`response()` は `@aomex/web` から import し、成功時のボディのフィールド規則には `@aomex/common` の `rule` を使います。入力の検証は [クエリ文字列](/ja/web/query)、[パスパラメータ](/ja/web/params)、[リクエストボディ](/ja/web/body) を見てください。エラー JSON を `{ code, message }` に揃えるかどうかは [エラー形式](/ja/web/errors) です。サイト全体でもう一層包むのは [レスポンスのエンベロープ](/ja/web/envelope) です。

`response()` を載せなくても `ctx.send` できます。本番の前に、成功ステータスとよくある 404 / 422 を足しておくことを勧めます。そうしないと、OpenAPI と型の応答が空です。

## まず結果を書き戻す

ステータスコードを省略すると、`ctx.send` の既定は **200** です。201、204 などは、1 つ目の引数に明示的に書きます。

業務上の拒否は `ctx.throw` で、ステータスコードは **4xx / 5xx** だけです。`throw new Error(...)` で代わりにしないでください。未処理のサーバーエラーとして扱われやすくなります。`if (!user)` のあとでも `user` を使うときは `return ctx.throw(...)` と書き、そのあとの型が「ユーザーは必ず存在する」として扱えるようにします。

リダイレクトは `ctx.redirect` です。恒久的なリダイレクトは **301**、一時的なリダイレクトはよく **302** です（行き先だけ渡し、ステータスコードを書かないときの既定は 302）。

先に次の数本を `src/routers/demo.router.ts` に登録し、ステータスコードごとの送り方を対照します。先に動かすため、demo ではメモリ上のデータを使っています。

```typescript
// src/routers/demo.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/ping', {
  action: async (ctx) => {
    ctx.send('plain text');
  },
});

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.delete('/sessions/current', {
  action: async (ctx) => {
    ctx.send(204);
  },
});

router.get('/users/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const id = ctx.params.id;
    if (id !== 1) {
      return ctx.throw(404);
    }
    ctx.send({ id, name: 'Ada' });
  },
});

router.get('/old-profile', {
  action: async (ctx) => {
    ctx.redirect(301, '/profile');
  },
});
```

起動したあと:

```bash
curl -i http://localhost:3000/ping
curl -i -X POST http://localhost:3000/users
curl -i -X DELETE http://localhost:3000/sessions/current
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/2
curl -i http://localhost:3000/old-profile
```

対照: `/ping` は 200 のプレーンテキスト、POST `/users` は **201**、DELETE は **204** で JSON がない、`/users/1` は 200、`/users/2` は **404**、`/old-profile` は **301** で `Location` が付きます。

| 欲しい結果 | 書き方 |
| --- | --- |
| 200 + body | `ctx.send(body)` または `ctx.send(200, body)` |
| ほかの 2xx | `ctx.send(ステータスコード, body)` |
| 204 など body がない | `ctx.send(ステータスコード)` |
| 3xx のリダイレクト | `ctx.redirect(ステータスコード, アドレス)`。ステータスコードを省略すると既定は 302 |
| 4xx / 5xx | `ctx.throw(ステータスコード, …)` |

リソースがないときは `throw(404)`、成功は `send` です。失敗を表すために `send(404, ...)` と書かないでください。`response()` を載せたあと、404 は `throw` に対応します。

`ctx.throw` には文言や業務コードも付けられます。詳細は [エラー形式](/ja/web/errors) を見てください。例: `ctx.throw(403, { code: 'FORBIDDEN' })`。

## ディスク上のファイルをクライアントに渡す

`ctx.download(ファイルパス)` は、ディスク上のファイルをストリームでクライアントに書きます。既定は添付としてダウンロードします（`Content-Disposition: attachment`）。2 つ目の引数に `'inline'` を渡すと、ブラウザはダウンロードを出さず、直接開こうとします。

返る Promise は、転送が終わる（送り切るか接続が閉じる）まで完了しません。「ダウンロードが終わってから一時ファイルを消す」用途に向きます。

次のルートを `src/routers/demo.router.ts` に足します。

```typescript
router.get('/reports/today', {
  action: async (ctx) => {
    await ctx.download('./data/today.csv');
  },
});
```

先にプロジェクトに `./data/today.csv` を置いてください。ないとクライアントはエラー応答を見ます。

```bash
curl -i http://localhost:3000/reports/today
```

添付ダウンロードのヘッダが見えるはずです。ファイルがないときは、その CSV は得られません。イベントストリームを送り続けるのは [サーバー送信 SSE](/ja/web/sse) を見てください。download で SSE を送らないでください。

## /me に 200 と 404 を宣言する

次の `/me` は、ユーザーが見つかれば 200 で `{ id, name }` を返し、見つからなければ 404 です。二本の `response()` を両方載せてください。

```typescript
// src/routers/me.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

let loggedIn = true;

router.get('/me', { // [!code focus:18]
  mount: [
    response({
      statusCode: 200,
      content: {
        id: rule.int(),
        name: rule.string(),
      },
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (!loggedIn) {
      return ctx.throw(404, 'not found');
    }
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

起動したあと `/me` にアクセスすると、200 で `{ "id": 1, "name": "Ada" }` が見えるはずです。ファイルの `loggedIn` を `false` に変えてもう一度リクエストすると **404** になるはずです。

200 の `content` を載せたあと、`ctx.send({ id, name })` は宣言と一致していなければなりません。フィールドの不足、余分、型の違いがあると、エディタがエラーを出します。`response({ statusCode: 404 })` を宣言したあと、`ctx.throw(404, …)` がこのルートの型上許される失敗の出口です。

同じルートに `response()` を何度も載せ、成功と失敗をそれぞれ書けます。同じステータスコードを二回載せないでください。

**201** および 200 以外の成功ステータスは、`send` にステータスコードを書かなければなりません。**204** は `ctx.send(204)` とし、さらに `{}` を詰め込まないでください。**3xx** は `ctx.redirect` を使います。

## response() にほかに何の説明を書けるか

`statusCode` は必須です。残りはどれも省略でき、必要に応じて足します。

| オプション | 何をするか | いつ書くか |
| --- | --- | --- |
| `content` | 成功時の body の形 | `ctx.send` を絞り、OpenAPI にも書きたいとき |
| `contentType` | ドキュメント上のメディアタイプ。例: `'application/json'`、`'pdf'`、`'sse'` | 既定で推論される JSON / テキストではないとき。SSE は必須 |
| `description` | この状態のドキュメント上の説明文 | 連携する人向け |
| `example` | ドキュメント上の例の値 | Swagger で直接サンプルを見せたいとき |
| `headers` | 応答ヘッダの形（各ヘッダに rule を一つ） | ドキュメントで独自の応答ヘッダを宣言したいとき |
| `skipEnvelope` | サイト全体で包むとき、**このステータスコードだけ**そのまま書き出す | CSV、PDF のダウンロードなど。以下を見てください |

`contentType` を書かないとき: オブジェクトや配列は JSON、普通の文字列はテキストとして扱います。書ける略記には `'json'`、`'csv'`、`'pdf'` などがあり、型のヒントを正とします。

説明と例を付けた書き方:

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
  description: '現在ログインしているユーザー',
  example: { id: 1, name: 'Ada' },
  headers: {
    'X-Request-Id': rule.string(),
  },
}),
```

これらのフィールドは主に OpenAPI に入り、action での `send` の書き方は変えません。本当に `X-Request-Id` というヘッダを出すには、やはりミドルウェアか action で応答ヘッダを設定する必要があります。

## リソース作成時に 201 を宣言する

作成成功ではよく **201** を使い、body に新しいリソースの id を入れます。mount で `statusCode: 201` を宣言したら、action では必ず `ctx.send(201, body)` とします。

`src/routers/user.router.ts` を新しく作ります。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, response, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:15]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1 }),
    }),
    response({
      statusCode: 201,
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send(201, { id: 1, name: ctx.body.name });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada"}'

curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":""}'
```

1 本目の成功は 201 です。2 本目は `name` が空で **422** です。201 を宣言したのに `ctx.send({ id, name })`（既定の 200）と書くと、型チェックが失敗します。

## 削除成功は 204 を使う

削除が成功し、JSON を返す必要がないときは **204** を使います。`response({ statusCode: 204 })` を宣言したあと、正しい書き方は `ctx.send(204)` です。

`src/routers/user.router.ts` を新しく作るか直します。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, response, Router } from '@aomex/web';

export const router = new Router();

router.delete('/users/:id', {
  mount: [
    params({ id: rule.int().min(1) }),
    response({ statusCode: 204 }), // [!code highlight]
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (ctx.params.id !== 1) {
      return ctx.throw(404);
    }
    ctx.send(204);
  },
});
```

```bash
curl -i -X DELETE http://localhost:3000/users/1
curl -i -X DELETE http://localhost:3000/users/99
```

1 本目は **204** で JSON がありません。2 本目は **404** です。204 の中でさらに `{}` を `send` しないでください。

## 短縮リンクと古いアドレスは 3xx を使う

短縮リンク、ログイン後のリダイレクト、古いアドレスを新しいアドレスへ移すときは 3xx を使います。業務では `ctx.redirect` と書き、自分で `Location` ヘッダを組み立てないでください。mount に対応する `response({ statusCode: 302 })`（またはほかの 3xx）を載せると、型のうえでも redirect が許される出口に入ります。

書けるステータスコードは **300 / 301 / 302 / 303 / 307 / 308** です。

`src/routers/go.router.ts` を新しく作ります。

```typescript
// src/routers/go.router.ts
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/go', {
  mount: [
    response({ statusCode: 302 }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.redirect(302, 'https://example.com');
  },
});
```

```bash
curl -i http://localhost:3000/go
```

302 と、`https://example.com` を指す `Location` が見えるはずです。

## 一覧は `{ total, items }` を返す

一覧は、むき出しの配列ではなく `{ total, items }` を返すことがよくあります。`response()` でこの形を宣言し、[query()](/ja/web/query) のページング入力と揃えると、フロントと OpenAPI が見る構造は同じになります。

`src/routers/user.router.ts` の一覧を次のように変えます。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:25]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(1).max(50).default(20),
    }),
    response({
      statusCode: 200,
      content: {
        total: rule.int(),
        items: rule.array({
          id: rule.int(),
          name: rule.string(),
        }),
      },
    }),
  ],
  action: async (ctx) => {
    const { page, size } = ctx.query;
    ctx.send({
      total: 1,
      items: [{ id: page, name: `page-${size}` }],
    });
  },
});
```

```bash
curl 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=0'
```

1 本目は 200 で、body に `total` と `items` があるはずです。2 本目の `page=0` は **422** になるはずです。

エラー状態が OpenAPI に出るには、ここで明示的に宣言する必要があります。ステータスコードだけ書き、`content` を書かないとき:

```typescript
response({ statusCode: 422 }),
```

グローバルで [formatError](/ja/web/errors) を載せていると、**4xx / 5xx** で `content` を書いていない宣言は、formatError のエラーの形を借ります。成功ステータスコードはエラーの封筒を借りません。formatError 自身はドキュメントにエラー状態を足しません。ルートが `response({ statusCode: 422 })` を書かなければ、生成されたドキュメントに 422 は勝手には現れません。

## プッシュの API でイベント表を宣言する

プッシュの API では `contentType` を `'sse'` または `'text/event-stream'` と書きます。`content` を「イベント名 → このイベントの data の規則」と書くと、`ctx.sse().send` が絞られます。`statusCode: 200` とだけ組み合わせられます。完全な demo は [サーバー送信 SSE](/ja/web/sse) を見てください。

```typescript
response({
  statusCode: 200,
  contentType: 'sse', // [!code highlight]
  content: {
    ready: { ok: rule.boolean() },
    tick: rule.object({ n: rule.number() }),
  },
}),
```

## サイト全体で包むとき、ある状態はまだそのまま返す

サイト全体で [envelope](/ja/web/envelope) を設定したあと、ある状態はまだ**外側を包まない**（たとえば PDF をそのまま返す）ときは、対応する `response()` に `skipEnvelope: true` を足します。影響するのはこの宣言の `statusCode` だけで、同じルートのほかの状態はまだ包みます。実行時と OpenAPI は、この登録に合わせて動きます。

`src/routers/report.router.ts` を新しく作ります。

```typescript
// src/routers/report.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/report.pdf', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'application/pdf',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    await ctx.download('./data/report.pdf', 'inline');
  },
});
```

先にプロジェクトに `./data/report.pdf` を置いてください。

ドキュメントページや、OpenAPI JSON をそのまま返すような基盤の応答では、action の中で `ctx.response.skipEnvelope = true` と書くこともでき、今回の応答は全部包みません。業務ルートでは上の `skipEnvelope` オプションを優先してください。ドキュメントが対応する状態に登録できます。

200 を宣言したのに action で `send(201)` すると、型がエラーになります。send のステータスコードを変えるか、`response()` の宣言を変えてください。`response()` は実行時に body を照合しないので、action の中では、調べたデータが宣言と一致することを自分で保証する必要があります。

失敗時にクライアントが受け取る JSON の形は [エラー形式](/ja/web/errors) を見てください。
