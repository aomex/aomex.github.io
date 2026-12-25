---
outline: deep
---

# 移行ガイドの概要

プロジェクトが Express、Koa、NestJS、Fastify、Hono、Egg で書かれているなら、このページは aomex へ移す手伝いをします。データベース、料金計算、外部サービスの呼び出しのような純粋な業務は、たいていそのまま運べます。替えるのは、アプリの起動、ルートの登録、入力の先の検査、応答の書き出しです。

全リポジトリを止めて書き直す必要はありません。よくあるやり方は、スキャフォールドで新しいプロジェクトを作り、先に読み取り専用の API を一本移し、次にログインと書き込みの API を移し、最後にトラフィックを切り替えることです。古いサービスはしばらく並存できます。各元フレームワークの行ごとの対照は、下の子ページにあります。まだ aomex のプロジェクトがないときは、先に [クイックインストール](/ja/starting/installation) で作り、ブラウザで `Hello World` が開けることを確認してください。手元には Node.js `>=26.13.0` が必要で、Docker も動いている必要があります。

## 先に古い言葉を新しい言葉に合わせる

移すときは、古い習慣で Module や `app.use(express.json())` のような入口を探さないでください。先にこの表を見てください。

| 慣れ親しんだもの | aomex では | 詳しく読む |
| --- | --- | --- |
| `app.listen` / `NestFactory` / 規約どおりの起動 | `new WebApp({ logger, language, proxyIP, mount })` のあと `listen` | [Web アプリのエントリ](/ja/web/) |
| `app.get` / `@Controller` / `router.get` | `new Router()` し、`routers('./src/routers')` で載せる | [API ルート](/ja/web/router) |
| DTO、手書きの parse、Zod、JSON Schema | `src/schemas/*.schema.ts` にまとめ、`query()` / `body()` / `params()` を載せる | [schema](/ja/validators/schema) · [バリデータ](/ja/validators/) |
| グローバルな `app.use`、Guard、プラグイン | `WebApp` の `mount`、`Router({ mount })`、一本のルートの `mount` | [ミドルウェア](/ja/core/middleware) |
| Service の注入 / `ctx.service` | `combineServices` で登録し、業務では `import { services }` | [サービス層](/ja/core/service) |
| `res.json` / `ctx.body =` / `c.json` | 成功は `ctx.send`、業務上の拒否は `ctx.throw` | [レスポンスの制約](/ja/web/response) |
| 揃ったエラー JSON | `formatError` を routers の外側に載せる | [エラー形式](/ja/web/errors) |
| 応答を `{ code, data }` で包む | アプリ側の `envelope` | [レスポンスのエンベロープ](/ja/web/envelope) |

初めて見る言葉:

- **mount**: ミドルウェアやルートをアプリに載せる。配列の前にあるほど、先にリクエストに触れる。
- **Router**: 一組の HTTP パスの登録先。ドメインごとに、普通は一つの `*.router.ts` ファイル。
- **action**: このリクエストを本当に処理する関数。
- **ctx**: 今回のリクエストのコンテキスト。パラメータの読み、応答の書きは、これを通す。

同じミドルウェアは [Console](/ja/console/) にも載せられます。HTTP を移し終えたら、「キャッシュの洗い、データの書き出し」をコマンドにすると、別の独立したスクリプトを増やすより分かりやすいことが多いです。ルートに検証を載せると、業務コードのフィールド型が絞られます。載せ忘れると、信頼できる `ctx.query` はありません。同じ検証規則は汚れたデータを止め、[OpenAPI の生成](/ja/openapi/) にも参加します。

## ディレクトリの置き方

スキャフォールドで生成したあと、移行に関係するディレクトリはだいたい次のとおりです。

```text
src/
  web.ts                 # WebApp のエントリ（listen）
  cli.ts                 # Console のエントリ（コマンド / Cron）
  ws.ts                  # WebSocket のエントリ（websocket を選んだとき）
  routers/               # *.router.ts。各ファイルに Router が一つ
  channels/              # *.channel.ts（websocket があるとき）
  commanders/            # *.cmd.ts
  schemas/               # 再利用する query/body のフィールド表
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts。そのあと mount に載せる
  configs/               # 環境の設定
  models/                # *.model.ts（Drizzle / Mongoose）
  generated/             # Prisma の生成物
```

| 古いプロジェクトでよくある場所 | 移す先の目安 |
| --- | --- |
| `routes/`、`controllers/` | `src/routers/*.router.ts` |
| DTO、Zod schema、検証クラス | `src/schemas/*.schema.ts`。そのあと `query` / `body` を載せる |
| `services/`、`providers/` | `src/services/*.service.ts` |
| グローバルな middleware ファイル | `src/middleware/`。そのあと `WebApp` の `mount` に載せる |
| 設定ファイルのミドルウェア名簿 | `src/web.ts` の `mount` 配列の順番 |

Prisma / Drizzle / Mongoose は、いまのテーブル構造のまま使えます。つなぎ方は [Prisma](/ja/orm/prisma) · [Drizzle](/ja/orm/drizzle) · [Mongoose](/ja/orm/mongoose) を見てください。フレームワークを替えるためにテーブルを書き直す必要はありません。

## この順で移す

各ステップには、目で見える確認点があります。飛ばすと、型にはないのに実行時にはある、または汚れたデータがすでに action に入っている、というのがよくある詰まりです。

### 1. 空のプロジェクトを作り、先にサービスを上げる

```bash
pnpm create aomex
cd <project>
pnpm start
```

ブラウザで `http://localhost:3000` を開くと `Hello World` が見えます。引数の説明は [クイックインストール](/ja/starting/installation) を見てください。

### 2. いちばん簡単な読み取り専用の API を一本移す

いま使っているフレームワークの子ページを開き、ログイン不要、複雑なリクエストボディもない GET を一本、`src/routers/xxx.router.ts` に書きます。先に戻り値を固定しても構いません。すぐデータベースにつなぐ必要はありません。

`src/web.ts` の `mount` に次があることを確認します。

```typescript
mount: [routers('./src/routers')],
```

パス、ステータスコード、JSON は古い API と一致するはずです。

### 3. 検証を mount に移す

このルートに `query()` / `params()` を載せ（POST があれば `body()` も）、action の `Number(...)`、`parseInt`、手書きの if を消します。

ルートファイルを新しく作るか直します。例:

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:10]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
  },
});
```

`/users` にアクセスすると、JSON の `page` は数字の `1` です。`/users?page=abc` にアクセスすると **422** になり、action には入らないはずです。

### 4. サービス層と書き込みの API をつなぐ

データベースの呼び出しを action から Service に移し、`combineServices` で登録します。それから POST / PATCH とログインを移します。一本の HTTP API と一本の Console コマンドが、同じ `services.xxx` メソッドを呼べるはずです。

### 5. ミドルウェア、認証、ドキュメント、シャットダウン

サイト全体の CORS、アクセスログは `WebApp` の `mount` に置きます。ログインが必要な一組の API は [`@aomex/auth`](/ja/web/auth/) の `auth.authenticate(...)` を使い、トークンを読むミドルウェアを手書きしないでください。外向けのドキュメントが必要なら、そのとき OpenAPI をつなぎます。本番の前に `proxyIP`、シャットダウン、マルチプロセスを確認します。[マルチプロセスとスケール](/ja/advanced/cluster) を見てください。

## ミドルウェアをどの層に載せるか

ミドルウェアを移すとき、ヘルスチェックまでログインの後ろに回してしまうのがいちばん起きやすいです。三層を覚えてください。

```typescript
// src/web.ts（mount の順番だけ示す。logger / language / proxyIP はスキャフォールドが書いてある）
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:4]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

| 層 | 何をするか | 例 |
| --- | --- | --- |
| `WebApp` の `mount` | どの HTTP も通る | CORS、アクセスログ、formatError、requestId |
| `Router({ mount })` | このグループの URL はどれも通る | `/admin` に `auth.authenticate('bearer')` を載せる |
| 一本のルートの `mount` | この一本だけ | この一本専用の `body()`、または `auth.authorize(...)` |

`routers(...)` は、「すでにルートに入った」ことに頼る処理の後ろに置きます。`formatError` は routers の外側に載せ、各ルートの `ctx.throw` を受け取れるようにします。細則は [ミドルウェア](/ja/core/middleware) · [エラー形式](/ja/web/errors) を見てください。ログインをサイト全体の `mount` のいちばん前に載せると、`/` とヘルスチェックも 401 になります。

## 入力を先に検証してから業務へ

どのフレームワークから来ても、移したあとはできるだけ次のようにします。mount で `query` / `body` / `params` を宣言する（アップロードは `attach`）。action では `ctx.query` / `ctx.body` / `ctx.params` だけを読み、検証していない `ctx.request.query` を業務の入力にしない。複数の API で共有するフィールドは `src/schemas/*.schema.ts` に抜き出す。

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { username: ctx.body.username });
  },
});
```

起動したあと自分で確かめる:

```bash
curl 'http://localhost:3000/users?page=2'
curl -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

フィールド検証の失敗は **422**、JSON の包みが大きすぎると **413** のことがあります（`WebApp` で `body.payload.maxSize` を調整）。[クエリ文字列](/ja/web/query) · [リクエストボディ](/ja/web/body) を見てください。

## 応答は明示的に書き出す

aomex は action の `return` を自動では応答ボディにしません。成功は `ctx.send`、業務上の拒否は `ctx.throw` です。

先に同じファイルに、貼れる検索関数を置き、手元で確かめやすくします（データベースにつないだら、本当の問い合わせに替えます）。

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

const findUser = async (id: number) => {
  if (id === 1) {
    return { id: 1, name: 'Ada' };
  }
  return null;
};

router.get('/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'ユーザーが見つかりません');
    }
    ctx.send(user);
  },
});
```

自分で確かめる:

```bash
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
```

それぞれ 200 + JSON、404、422 が見えるはずです。

| 場面 | 書き方 |
| --- | --- |
| 200 JSON | `ctx.send(data)` |
| 201 作成 | `ctx.send(201, data)` |
| 204 本文なし | `ctx.send(204)` |
| クライアント向けの 4xx / 5xx | `ctx.throw(status, message)` |
| リダイレクト | `ctx.redirect(url)`。ステータスコードを省略すると既定は 302 |

公開してよい 4xx は `ctx.throw` です。`if (!user)` のあとでも `user` を使うときは `return ctx.throw(...)` と書き、型が絞れるようにします。揃ったエラーの封筒は [formatError](/ja/web/errors) です。データだけ `return` して `ctx.send` を呼ばないと、クライアントは、もう返したつもりの JSON を受け取れません。

## 書き直さなくてよいもの、必ず替えるもの

データベースのモデルとマイグレーションスクリプトは残せます。つなぎ方と生成の流れを替えれば足ります。フレームワークに依存しない純粋な関数、ドメインの計算、外部 SDK を呼ぶ薄い包みも残せます。フロントとモバイルは、base URL やエラーコードの取り決めが変わったときだけ直します。

必ず替えるのは次です。すべての HTTP の入口とルートの登録方法。古いフレームワークの `req` / `res` / Context に頼るミドルウェア。処理関数に散らばった入力の解析。「戻り値が応答」を `ctx.send` に変えること。Nest の Module、Egg の規約ロードを、明示的なファイルと `mount` の順番に替えること。

## いま使っているフレームワークで章を選ぶ

| いま使っているもの | 子ページ | 特に広げる差 |
| --- | --- | --- |
| Express | [Express から移行](/ja/migrate/from-express) | `req` / `res` / `next(err)`、組み込み検証がない、外部ミドルウェアの替え方 |
| Koa | [Koa から移行](/ja/migrate/from-koa) | `ctx.body` を `ctx.send` に、`@koa/router` との対照 |
| NestJS | [NestJS から移行](/ja/migrate/from-nestjs) | Module / 依存注入、DTO を `*.schema.ts` に、Guard |
| Fastify | [Fastify から移行](/ja/migrate/from-fastify) | JSON Schema、`preHandler`、プラグイン |
| Hono | [Hono から移行](/ja/migrate/from-hono) | チェーン API、`c.json`、Node 上でしか動かない |
| Egg | [Egg から移行](/ja/migrate/from-egg) | 規約ディレクトリ、`router.js` + Controller、`ctx.service` |

子ページを選んだあと、認証、envelope、クラスタなどの固有の概念は、文中のリンクから既存の専用ページへ進んでください。
