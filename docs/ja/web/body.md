---
outline: deep
---

# リクエストボディ

POST / PUT / PATCH が送る内容は、よく JSON やフォームで、リクエストボディ（body とも呼びます）です。リクエストボディを持つ [HTTP QUERY](/ja/web/router#http-メソッド) も同じ仕組みを通ります。

ルートの mount に `body()` を載せ、[バリデータ](/ja/validators/) でフィールドを書きます。通れば `ctx.body` の型が絞られます。フィールドの形が違うと **422**、全体が大きすぎると **413** を返します（上限は [Web アプリのエントリ](/ja/web/#body) の `body.payload` / `body.formData` で変え、JSON の既定上限は `'2mb'`）。アップロードの解析に失敗したときのステータスはよく **400** か **413** で、フィールド検証の 422 とは分かれます。QUERY リクエストに `Content-Type` がないときも **400** です。

サービスがまだ上がっていないときは、先に [Web アプリのエントリ](/ja/web/) と [API ルート](/ja/web/router) を見てください。`body()` は `@aomex/web` から、`rule` は `@aomex/common` から import します。ファイルのアップロードは [ファイルアップロード](/ja/web/attach) を見てください。このページでは先に JSON を扱います。JSON を読むために `body-parser` のようなパッケージを追加する必要はありません。生のリクエストストリームを自分で読んで `JSON.parse` しないでください。すでに解析済みの内容と衝突しやすく、サイズ上限も揃いません。

よく見る Content-Type: `application/json`、`application/x-www-form-urlencoded`、`text/*`。フィールドに `rule.file()` が出てきたら、`multipart/form-data` として解析します。

## JSON でユーザーを作る

`src/routers/user.router.ts` を新しく作ります。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:12]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      age: rule.int().min(0).max(150).optional(),
    }),
  ],
  action: async (ctx) => {
    const { username, age } = ctx.body;
    ctx.send(201, { username, age });
  },
});
```

`username` は必須で、長さは 2 から 32 です。`age` は省略できます。送る場合は 0 から 150 の整数でなければなりません。通ったあと、`ctx.body.username` は string、`age` は `number | undefined` です。

起動したあと:

```bash
curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"ada","age":20}'

curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"a"}'
```

1 本目の HTTP ステータスは **201** で、body は `{ "username": "ada", "age": 20 }` のような形です。2 本目は `username` が短すぎて **422** です。

body() を載せていないときは、`ctx.body` をすでに検査済みの入力として使わないでください。クライアントが `Content-Type: application/json` を付け忘れると、フレームワークは JSON フィールドを読めず、必須項目が 422 になるか、空のオブジェクトのように見えることがあります。

JSON 全体がアプリ側の `payload.maxSize` を超えると、フィールド検証の前に **413** になります。フィールド規則が見るのは「形が合っているか」で、「包みが大きすぎて解析しきれない」までは止めきれません。

## サイト全体の JSON 上限を 1mb にする

公開する API や webhook で、大きすぎる JSON がメモリを使い切るのが心配なら、`src/web.ts` で全体の上限を締めます。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:3]
    payload: { maxSize: '1mb' },
  },
  mount: [routers('./src/routers')],
});
```

1mb を超える JSON は **413** になります。各子プロパティの既定値と formData の上限は [Web アプリのエントリ · body](/ja/web/#body) を見てください。1mb を超える `too-big.json` を用意してから:

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d @./too-big.json
```

**413** が見えるはずです。正当な短い JSON は、前の節のフィールド規則どおりに進みます。

## ルートを配列そのままで送る

一部のクライアントは JSON のルートを配列にします（id のまとまり、イベント一覧）。`{ items: [...] }` ではありません。`body()` に `rule.array(...)` を渡すと、通ったあと `ctx.body` は配列です。

次のルートを `src/routers/user.router.ts` に足します。

```typescript
router.post('/batch-delete', {
  mount: [body(rule.array(rule.int()))], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ deleted: ctx.body.length });
  },
});
```

```bash
curl -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '[1,2,3]'

curl -i -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '{"ids":[1,2,3]}'
```

1 本目では `{ "deleted": 3 }` が見えるはずです。2 本目はルートがオブジェクトで配列ではないので **422** です。

## 同じアドレスは一つの形だけ受け取る

同じ URL が `type` で分岐する JSON を受け取ることがありますが、一度に受けられるのはそのうち一つだけです。`rule.oneOf([...])` は、**ちょうど一つ**が通ることを求めます。二つとも通る、または一つも通らないと、どちらも **422** です。oneOf の詳細は [rule.oneOf](/ja/validators/rules/one-of) を見てください。

`src/routers/event.router.ts` を新しく作ります。

```typescript
// src/routers/event.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/events', {
  mount: [ // [!code focus:8]
    body(
      rule.oneOf([
        rule.object({ type: rule.literal('a'), a: rule.int() }),
        rule.object({ type: rule.literal('b'), b: rule.string() }),
      ]),
    ),
  ],
  action: async (ctx) => {
    ctx.send({ ok: true, body: ctx.body });
  },
});
```

```bash
curl -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","a":1}'

curl -i -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","b":"x"}'
```

1 本目は 200 になるはずです。2 本目はどの形にも合わず **422** です。

## 作成は完全なフィールド、PATCH は省略できる版

作成時はフィールドをだいたい全部埋め、部分更新ではクライアントは変えるキーだけ送ります。フィールドを `src/schemas/post.schema.ts` にまとめ、POST は完全な schema、PATCH は `.partial()` を使います。各フィールドが省略可になり、規則は同じ一組を共有します。

```typescript
// src/schemas/post.schema.ts
import { schema, rule } from '@aomex/common';

export const createPostSchema = schema({
  title: rule.string(),
  content: rule.string(),
});
```

```typescript
// src/routers/post.router.ts
import { body, Router } from '@aomex/web';
import { createPostSchema } from '@/schemas/post.schema';

export const router = new Router();

router.post('/posts', { // [!code focus:13]
  mount: [body(createPostSchema)],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});

router.patch('/posts/:id', {
  mount: [body(createPostSchema.partial())],
  action: async (ctx) => {
    ctx.send({ id: ctx.request.params['id'], patch: ctx.body });
  },
});
```

本当にデータベースを変えるときは、パス上の id にさらに [params()](/ja/web/params) を載せるべきです。上は先に動かすため、しばらく `ctx.request.params` から文字列を読んでいます。

```bash
curl -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello","content":"world"}'

curl -X PATCH http://localhost:3000/posts/1 \
  -H 'Content-Type: application/json' \
  -d '{"title":"new"}'

curl -i -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello"}'
```

前の二本はそれぞれ 201 と 200 になるはずです。三本目は `content` がなく、POST は **422** になるはずです。

::: warning
`partial()` のあと、空オブジェクト `{}` も検証を通ります。業務が「少なくとも一つのフィールドを変える」ことを求めるなら、action の中でもう一度判定してください。クライアントが Content-Type を付け忘れると、空の body が `{}` として扱われることがあります。フィールドがすべて省略可なら、「何も変えていない」ように見えて成功を返します。
:::

## リクエストにファイルを含める

アバターや添付は、body() の中でフィールドを `rule.file()` にします。通ったら `ctx.body` から一時ファイルの情報を取ります。手順の全体、サイズと種類の制限は [ファイルアップロード](/ja/web/attach) を見てください。

`src/routers/avatar.router.ts` を新しく作ります。

```typescript
// src/routers/avatar.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/avatar', {
  mount: [ // [!code focus:6]
    body({
      name: rule.string(),
      avatar: rule.file().maxSize('2mb').mimeTypes('image/*'),
    }),
  ],
  action: async (ctx) => {
    const { name, avatar } = ctx.body;
    ctx.send({ name, size: avatar.size });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada' \
  -F 'avatar=@./logo.png'

curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada'
```

1 本目は 200 で、JSON に `name` と `size` があるはずです。2 本目は `avatar` を送り忘れており **422** です。

| 書き方 | 結果 |
| --- | --- |
| `{ avatar: rule.file() }` | 単一ファイル。フィールド名はフォームの name と同じ |
| `{ photos: rule.array(rule.file()).length({ max: 5 }) }` | 同じ名前のフィールドで複数ファイル。最大 5 個 |
| 入れ子オブジェクトの中に `rule.file()` | multipart の平坦なフィールド名と合いにくいので、こう書かない |

フィールド上の `maxSize` とアプリ側の `formData.maxFileSize` は、**より厳しい方**を取ります。413 が出たら両方の層を確認してください。

長い絞り込み条件を POST + body() に変えるなら、ドキュメントとキャッシュの方針をはっきり書き、GET として外向けに約束しないでください。

検証失敗の案内文の言語は [WebApp.language](/ja/web/#language) に従います。成功時の応答の形を OpenAPI に書くなら、さらに [response()](/ja/web/response) を載せてください。
