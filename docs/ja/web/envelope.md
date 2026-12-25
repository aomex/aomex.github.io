---
outline: deep
---

# レスポンスのエンベロープ

チームによっては、**成功も失敗も同じ JSON の外側**（たとえば `{ success, data, statusCode }`）を使い、外側の HTTP ステータスコードを **200** に固定したいことがあります。本当の業務ステータスは body に書きます。フロントはこの一つの構造だけ解析すればよく、API ごとの HTTP コードで分岐する必要はありません。

`WebApp` の `envelope` オプションがこれをします。応答をクライアントに渡す前に、元の body とステータスコードを、あなたが宣言した構造で一層包みます。ルートでは普段どおり `ctx.send(201, …)` / `ctx.throw(400, …)` と書けばよく、各 action で外側を手書きする必要はありません。

`envelope` を設定しないときは、HTTP ステータスコードはあなたが `send` / `throw` で書いたそのままで、body も包みません。サービスがまだ上がっていない、ルートでまだ `send` / `throw` を書いていないときは、先に [Web アプリのエントリ](/ja/web/) と [レスポンスの制約](/ja/web/response) を見てください。先に [エラー形式](/ja/web/errors) で `formatError` を載せておくと、失敗時の `data` がプレーンテキストではなく JSON になります。`envelope` は `@aomex/web` から import し、`WebApp` と同じ `src/web.ts` に書きます。OpenAPI を生成するときは、**envelope を設定した同じ** `app` を渡します。[OpenAPI を生成](/ja/openapi/) を見てください。

## エントリで包みを開ける

`src/web.ts` を開きます。`envelope.content` は、外側にどのキーがあるかを書きます。よくあるのは次の形です。`success` が成否、`statusCode` が元の HTTP コード、`data` が元の body です。

同時に `formatError` を `routers` の前に載せます。

```typescript
// src/web.ts
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:7]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
  },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

成功するルートと失敗するルートを二つ用意します（`src/routers/hello.router.ts` に書いて構いません）。

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(400, 'invalid id');
  },
});
```

起動したあと:

```bash
curl -i -X POST http://localhost:3000/users
curl -i http://localhost:3000/users/0
```

二回の応答の **HTTP ステータスはどちらも 200** です。一回目の body は次のような形です。

```json
{ "success": true, "statusCode": 201, "data": { "id": 1 } }
```

二回目は次のような形です。

```json
{
  "success": false,
  "statusCode": 400,
  "data": { "code": "ERROR", "message": "invalid id" }
}
```

クライアントは body の `success` / `statusCode` を見なければならず、**HTTP ステータスコードだけを見てはいけません**。リダイレクトと、body のない応答は例外です。以下の「どの応答がそのままか」を見てください。

envelope だけ開けて formatError を載せないと、失敗時の `data` はプレーンテキストの文字列になりがちです。クライアントがまだ「HTTP が 200 以外なら失敗」として書いていると、業務上の失敗を成功とみなします。

## content と description

| オプション | 必須 | 何をするか |
| --- | --- | --- |
| `content` | はい | 外側 JSON の構造 |
| `description` | いいえ | OpenAPI に書く、包んだあとの 200 応答の説明 |

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
  },
  description: '共通の業務用の外側',
},
```

`content` は普通のオブジェクトを入れ子にできます。各葉は、下の組み込みスロットか `envelope.slot(...)` だけです。`rule.string()` を直接書かないでください。その規則には「実行時にどこから値を取るか」がありません。

## 三つの組み込みスロット

| スロット | 実行時に入るもの |
| --- | --- |
| `envelope.success` | 元のステータスコードが 400 未満か。400 未満なら `true` |
| `envelope.payload` | 包む前の応答 body（JSON オブジェクト、文字列、または空） |
| `envelope.statusCode` | 包む前の HTTP ステータスコード。書き出したあと、外側はやはり 200 になる |

外側のキー名はあなたが決めます。`data` ではなく `result` と呼びたいなら、`envelope.payload` を `result` に載せます。

```typescript
envelope: {
  content: {
    ok: envelope.success,
    result: envelope.payload, // [!code highlight]
  },
},
```

## 外側にバージョン番号やいまのパスも付ける

外側にバージョン番号やいまのパスのような値も付けたいときは、`envelope.slot(規則, 値を取る関数)` を使います。1 つ目の引数は OpenAPI 用で、2 つ目の引数は実際に応答を書くときに呼ばれます。

値を取る関数の 1 つ目の引数は `{ success, payload, statusCode }`（上の三つの組み込みスロットと同じ）です。2 つ目の引数はいまのリクエストの ctx で、パスやリクエストヘッダなどを読めます。

定数だけ欲しいときは、この二つの引数を使わなくて構いません。

```typescript
import { rule } from '@aomex/common';
import { envelope } from '@aomex/web';

envelope: {
  content: {
    meta: {
      ok: envelope.success,
      code: envelope.statusCode,
      version: envelope.slot(rule.string(), () => { // [!code highlight]
        return '1.0';
      }),
    },
    result: envelope.payload,
  },
},
```

いまのリクエストから値を取るときは、2 つ目の引数 `ctx` を使います。

```typescript
envelope: {
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
    path: envelope.slot(rule.string(), (_vars, ctx) => { // [!code highlight]
      return ctx.request.pathname;
    }),
  },
},
```

値を取る関数の戻り値は、1 つ目の引数の規則に合っていなければなりません。フィールドを余分に返すと、型がエラーになります。

任意の API にアクセスすると、body に `"path": "/users"` のようなフィールドが増えるはずです。

## formatError、response() との組み合わせ

[formatError](/ja/web/errors) が先に `ctx.throw` を揃ったエラー JSON にし、それを `envelope.payload` として外側に入れます。一緒に設定することを勧めます。

[response()](/ja/web/response) は、**元の**ステータスコードのまま、成功 / 失敗の body の形を宣言します。包みは action での send / throw の書き方を変えず、最終的に書き出す外側だけを変えます。業務コードは続けて `send(201)`、`throw(404)` と書き、「いつも send 200」には変えないでください。

いくつかのステータスは包まないときは、対応する `response({ skipEnvelope: true })` に登録します。以下の「書き出しの API は包まない」を見てください。

あるミドルウェアがすでに JSON を文字列にし、Content-Type が `application/json` なら、包むときに先にオブジェクトへ戻してから `data` に入れ、`data` がエスケープだらけの一塊のテキストにならないようにします。

## どの応答がそのままか

次の応答は**そのまま書き出し**、外側を包まず、HTTP 200 にも変えません。

| 状況 | なぜか |
| --- | --- |
| **3xx** のリダイレクト | `Location` ヘッダで飛ばす必要があり、JSON の外側にできない |
| **204 / 205 / 304** など body のない状態 | そもそも body がない |
| **SSE**（`text/event-stream`） | イベントは一本ずつ送るので、一つの JSON にはまとめられない |
| ファイルストリーム、Buffer | ダウンロードやバイナリで、JSON に包むのに向かない |

普通の JSON、文字列、空の body（ルートにマッチしないときの既定の 404 を含む）は包みます。

同時に [ETag](/ja/web/middleware/etag) も載せていると、包みが body を書き換えたあと、元の ETag は外れます。検証値と包んだあとの内容が合わなくなるのを避けるためです。条件付きキャッシュが必要な API では、この点を確認するか、その出口では包みを飛ばしてください。

## 書き出しの API は包まない

サイト全体で envelope を開けたあと、個別の出口だけ元の応答が必要なとき（ダウンロード、古いクライアントとの互換、HTML のドキュメントページ）は、書き方が二つあります。

**業務ルートでは `response({ skipEnvelope: true })` を優先します。** この宣言のそのステータスコードだけを飛ばし、ほかのステータスコードはまだ包みます。ドキュメントもこれに合わせて登録します。

```typescript
// src/routers/export.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/export.csv', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'text/csv',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send('id,name\n1,Ada\n');
  },
});
```

上のルートでは、成功時は CSV テキストをそのまま返し、検証失敗で 422 に進んだときは、まだサイト全体の外側を包みます。

```bash
curl -i http://localhost:3000/export.csv
```

成功時は CSV の本文が見え、`{ success, data }` の外側は見えないはずです。

同じルートに `response()` を何度も載せ、それぞれ `skipEnvelope` するかを決められます。

ドキュメントページや、OpenAPI JSON をそのまま返すときは、action の中で `ctx.response.skipEnvelope = true` と書けます。この一回の応答は、最終的なステータスコードに関係なく包みません。業務 API では `response({ skipEnvelope: true })` を優先してください。ドキュメントが具体的なステータスに対応できます。

```typescript
action: async (ctx) => {
  ctx.response.skipEnvelope = true;
  ctx.send({ openapi: '3.2.0' });
},
```

## OpenAPI を生成するときは同じ app を渡す

`generateOpenapi` や Console の `openapi()` を呼ぶときは、**すでに envelope を設定した同じ** `WebApp`（`app`）を渡します。生成結果では、元の 2xx と 4xx / 5xx が HTTP **200** の下の外側構造にまとまります（成功と失敗はよく二本に分かれ、`success` はそれぞれ `true` / `false`）。3xx、204 のように包まない状態と、`skipEnvelope: true` で登録した状態は、そのまま残ります。

同じ API に「包みを飛ばす 200」と、包む必要のある成功 / 失敗が両方あると、ドキュメント上この 200 の JSON は二つの形を同時に並べます。`envelope.description` は、まとめたあとの 200 の説明に書かれます。

この `app` を渡し忘れると、ドキュメントはまだ「201 + 元の body」と書かれ、本番では「200 + 外側」になり、連携でつまずきます。詳しくは [OpenAPI を生成](/ja/openapi/) を見てください。
