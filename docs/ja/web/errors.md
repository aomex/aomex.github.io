---
outline: deep
---

# エラー形式

API の中で `ctx.throw` を使ってリクエストを拒むとき、何も設定しなければ、クライアントが受け取るのは**プレーンテキスト**（たとえば `Not Found`）です。多くのフロントは、失敗時も JSON、たとえば `{ "code": "NOT_FOUND", "message": "..." }` を期待します。

`formatError` はそのためのミドルウェアです。mount に載せ、`handler` で最終的な JSON を決め、`content` でフィールドの形を固定し、OpenAPI でもこの形を借りられます。エラーの形を変えるときはここを直します。`app.on('error')` の中で応答ボディを変えないでください。その時点では、もう遅いことが多いです。

サービスがまだ上がっていない、またはルートでまだ `ctx.throw` を書いていないときは、先に [Web アプリのエントリ](/ja/web/)、[API ルート](/ja/web/router)、[レスポンスの制約](/ja/web/response) を見てください。`formatError` は `@aomex/web` から、`rule` は `@aomex/common` から import します。検証失敗時の案内文の言語は [WebApp.language](/ja/web/#language) に従います。成功と失敗をさらに同じ `{ success, data }` に包み、外側の HTTP を 200 に固定したいときは [レスポンスのエンベロープ](/ja/web/envelope) を見てください。包む前に、普通はこのページでエラーを JSON にまとめます。

スキャフォールドのプロジェクトには、たいてい `src/middleware/format-error.md.ts` があります。このページと照らし合わせてそのファイルを直すか、下の手順でゼロから `src/web.ts` に載せてください。

## まず何も設定しないときの様子を見る

失敗するルートを一本、たとえば:

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(404, 'user not found');
  },
});
```

起動したあと:

```bash
curl -i http://localhost:3000/users/0
```

formatError を**まだ載せていない**ときは、ステータスは 404、body はプレーンテキストです。載せたあとは、同じリクエストが JSON になります。

## サイト全体を `{ code, message }` にする

`src/web.ts` を開き、`formatError` を `routers(...)` の**前**に置きます。こうすると、どのルートで throw しても、先にこの層を通ります。

```typescript
// src/web.ts
import { rule } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web'; // [!code --]
import { formatError, routers, WebApp } from '@aomex/web'; // [!code ++]
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({ // [!code ++]
      content: { // [!code ++]
        code: rule.string(), // [!code ++]
        message: rule.string(), // [!code ++]
      }, // [!code ++]
      handler(err) { // [!code ++]
        return { // [!code ++]
          code: err.code ?? 'ERROR', // [!code ++]
          message: err.message, // [!code ++]
        }; // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

もう一度 `/users/0` をリクエストします。

```bash
curl -i http://localhost:3000/users/0
```

ステータスはまだ 404 で、body は `{ "code": "ERROR", "message": "user not found" }` のような形です。`ctx.throw(404, 'user not found')` は業務コードを渡していないので、`err.code` は空になり、あなたが書いた `'ERROR'` に落ちます。

`handler` が受け取る `err` で、よく使うフィールドは次のとおりです。

| フィールド | 意味 |
| --- | --- |
| `err.statusCode` | HTTP ステータスコード。例: 404、422 |
| `err.code` | 業務コード。`ctx.throw(403, { code: 'FORBIDDEN' })` のときに読める |
| `err.message` | ルールに沿って処理済みの文言。公開してよければあなたが渡した説明、そうでなければそのステータスの標準の短い句 |
| `err.expose` | 詳細をクライアントに出してよいか。4xx は既定で許可、5xx は既定で不許可 |

`handler` の戻り値は `content` と一致していなければなりません。フィールドを増やしたり減らしたりすると、TypeScript がエラーを出します。

::: warning
スタック、SQL、内部パスを `handler` の戻り値に入れないでください。ログが必要なら [logger](/ja/core/logger) を使い、内部の詳細はクライアントに返さないでください。
:::

## handler 以外に何を設定できるか

どれも `formatError({ ... })` の中に書きます。

| オプション | 必須 | 何をするか |
| --- | --- | --- |
| `handler` | はい | エラーから応答 body を作る |
| `content` | いいえ | body のフィールドの形。書いたあとは handler の戻り値がそれに合う必要がある。OpenAPI もこの形を借りられる |
| `statusCodes` | いいえ | 列挙した 4xx / 5xx だけ処理する。書かなければすべてのエラー状態を処理する |
| `contentType` | いいえ | ドキュメント上のメディアタイプ。書かず、オブジェクト型の `content` があるときは JSON として扱う |
| `description` | いいえ | ドキュメントに書く説明 |
| `example` | いいえ | ドキュメント上の例 |
| `headers` | いいえ | ドキュメントで宣言する応答ヘッダの形 |

`handler` は必須なので、上の最小例にはすでに含まれています。`content` は強く勧める値で、書かないと型もドキュメントも形を固定できません。

検証失敗（422）だけを処理し、ほかのエラーは外側に渡すときは `statusCodes` を使います。

```typescript
formatError({
  statusCodes: [422], // [!code highlight]
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  handler(err) {
    return {
      code: err.code ?? 'VALIDATION',
      message: err.message,
    };
  },
}),
```

リストにない状態（たとえば業務で `ctx.throw(403)`）は、より外側の formatError に渡されます。外側にもなければ、クライアントは既定のプレーンテキストを見るかもしれません。こうして確かめられます。あるルートで、検証失敗時は 422、業務では `ctx.throw(403)` とし、それぞれリクエストします。422 はこの JSON を通るはずです。403 は外側の formatError がなければ、まだプレーンテキストです。

ドキュメントに説明と例を足します。

```typescript
formatError({
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  description: '共通のエラー本体',
  example: { code: 'ERROR', message: 'user not found' },
  contentType: 'json',
  handler(err) {
    return {
      code: err.code ?? 'ERROR',
      message: err.message,
    };
  },
}),
```

エラー状態が OpenAPI に出るには、ルートに [response()](/ja/web/response) を書く必要があります。例: `response({ statusCode: 422 })`。formatError だけ載せて、ルートが 422 を宣言しなければ、生成されたドキュメントにこのエラー応答は勝手には現れません。成功状態（2xx）と 204 はエラーの形を借りません。認証ミドルウェアが宣言した 401 / 403 は、content を手で書いていないとき、ここの形を借りられます。[認証](/ja/web/auth/) を見てください。

## /admin だけフィールド名を変える

グローバルの formatError はサイト全体の既定の形を受け持ちます。`/admin` を `error` / `detail` に変えたいときは、対応する Router の mount にもう一層載せます。ルートに近い層が先に throw を受け取るので、`/admin` の下は内側の形、ほかのパスは外側のままです。

```typescript
// src/routers/admin.router.ts
import { rule } from '@aomex/common';
import { formatError, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [
    formatError({ // [!code focus:12]
      content: {
        error: rule.string(),
        detail: rule.string().optional(),
      },
      handler(err) {
        return {
          error: err.code ?? 'ADMIN_ERROR',
          detail: err.message,
        };
      },
    }),
  ],
});

router.get('/ping', {
  action: async (ctx) => {
    ctx.throw(403, { code: 'FORBIDDEN' });
  },
});
```

`/admin/ping` にアクセスすると `{ "error": "FORBIDDEN", "detail": "..." }` が見えるはずです。ほかのパスでの throw は、グローバルの `{ code, message }` のままです。

内側の formatError をグローバルの `routers` の**後ろ**に載せても効きません。リクエストはその層に入れません。グループ専用の形は、その Router に載せてください。

## ルートではどう throw するか

`ctx.throw` はいまのリクエストを終え、エラー処理に入ります。よく使う書き方:

```typescript
ctx.throw(404);
ctx.throw(400, 'name required');
ctx.throw(403, { code: 'FORBIDDEN' });
```

3 つ目は業務コードをオブジェクトに入れます。formatError の handler は `err.code` から読みます。

既定では、5xx はあなたが書いた説明の原文をクライアントに出しません（内部情報の漏れを避けるため）。この 5xx の説明を公開してよい場合:

```typescript
ctx.throw(500, 'payment gateway timeout', { expose: true });
```

`expose: true` のとき、応答にあなたが書いた message が現れます。SQL やディスク上のパスは入れないでください。

ついでに応答ヘッダも付けたいときは、3 つ目の引数の `headers` に入れます。クライアントに少し待ってから再試行してほしいときは、`Retry-After` を付けます。

```typescript
ctx.throw(429, 'too many requests', {
  headers: { 'Retry-After': '30' },
});
```

文字列の配列として書いてよいのは `Set-Cookie` だけで、ほかのヘッダは文字列か数字です。

`if (!user) { return ctx.throw(404); }` と書くと、そのあとのコードは `user` を必ず存在するとして扱えます。

formatError を `routers` の後ろに載せると、ルートの throw はそこに届かず、クライアントはまだプレーンテキストを見ます。`handler` が返すフィールドが `content` と合わないと、型チェックが失敗します。業務上の失敗なのに `ctx.send(404, ...)` と書くと、response() を載せたあと型が合わず、「失敗は throw」という約束とも合いません。

受け止めていない例外は、エントリに渡した logger に出ます。ログのために `app.on('error')` を聞く必要は普通ありません。**そこで応答ボディを変えないでください。** [アプリのエントリ · app.on('error')](/ja/web/#apponerror) を見てください。

成功と失敗が同じ外側を使い、外側の HTTP を 200 に固定するときは、続けて [レスポンスのエンベロープ](/ja/web/envelope) を見てください。
