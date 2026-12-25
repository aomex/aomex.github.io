---
outline: deep
---

# 移行ガイド概要

Express、Koa、NestJS、Fastify、Hono、Egg などから aomex へ移すとき：DB 照会・価格計算・サードパーティ呼び出しといった**純業務**は多くそのまま持ち込める。変えるのは**アプリの起動、ルートの登録、入力の先検証、レスポンスの書き出し**だ。このページで全フレームワーク共通の心構えを作り、続けて各フレームワークの子ページでコードを合わせる。

::: tip
「止めて倉庫ごと書き直す」必要はない。よくある進め方は：スキャフォールドで新プロジェクト → まず読み取り専用 API を1本 → 次に認証と書き込み → 最後にトラフィックを切る。旧サービスはしばらく併存してよい。
:::

## 移行すると得られること

- **型は mount に付いてくる**：ルートに `query()` / `body()` / `params()` を掛けると、action 内のフィールド型が狭まる。掛け忘れなら信頼できる `ctx.query` はない。
- **検証と OpenAPI が同源**：同じ `rule` が汚いデータを止め、[OpenAPI を生成](/ja/openapi/)にも乗る。Swagger デコレータや手書き JSON Schema を二重に持たなくてよい。
- **Web と Console で同じサービス**：HTTP・コマンド・Cron が [サービス層](/ja/core/service) とバリデータを共有する。移行スクリプト用に別 DI を立てなくてよい。

## 先に揃える心構え

元フレームワークの概念を aomex に対応させ、「Module」や `app.use(express.json())` を旧習で探さないようにする：

| 慣れているもの                                               | aomex では                                                                    | 詳しく読む                                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `app.listen` / `NestFactory` / 規約起動                      | `new WebApp({ logger, language, proxyIP, mount })`                            | [Web アプリケーション入口](/ja/web/)                            |
| `app.get` / `@Controller` / `router.get`                     | `new Router()` + `routers('./src/routers')`                                   | [HTTP ルート](/ja/web/router)                                   |
| DTO、手書き parse、Zod、class-validator、JSON Schema         | `src/schemas/*.schema.ts` + ルート mount の `query()` / `body()` / `params()` | [schema](/ja/validators/schema) · [バリデータ](/ja/validators/) |
| グローバル `app.use`、Guard、プラグイン、Egg middleware 一覧 | `WebApp.mount` / `Router({ mount })` / 単一路ートの `mount`                   | [ミドルウェア](/ja/core/middleware)                             |
| Service / Provider / `ctx.service` の注入                    | `combineServices` の遅延袋；業務では `import { services }`                    | [サービス層](/ja/core/service)                                  |
| `res.json` / `ctx.body =` / `c.json` / `reply.send`          | `ctx.send`；業務拒否は `ctx.throw`                                            | [レスポンスの制約](/ja/web/response)                            |
| 統一エラー JSON / Exception Filter                           | `formatError` を routers の外側に掛ける                                       | [エラー形式](/ja/web/errors)                                    |
| レスポンス外殻 `{ code, data }`                              | アプリ級 `envelope`                                                           | [レスポンスのエンベロープ](/ja/web/envelope)                    |

同じミドルウェアモデルは [Console](/ja/console/)（コマンド、Cron、OpenAPI 落とし）にも掛けられる。HTTP は舞台のひとつ——Web を終えたら「キャッシュ掃除・データ出力」を commander にすると、別の Express スクリプトを足すよりきれいなことが多い。

## 推奨ディレクトリ

スキャフォールド後、移行に関わる配置はおおよそ次のとおり：

```text
src/
  web.ts                 # WebApp 入口（listen）
  cli.ts                 # Console 入口（コマンド / Cron）
  ws.ts                  # WebSocket 入口（websocket を選んだとき）
  routers/               # *.router.ts、1 ファイル 1 Router（Controller / ルートモジュール相当）
  channels/              # *.channel.ts、1 ファイル 1 Channel（websocket があるとき）
  commanders/            # *.cmd.ts、1 ファイル 1 Commander
  schemas/               # 再利用する query/body フィールド表、*.schema.ts
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts、その後 mount へ
  configs/               # 環境設定
  models/                # *.model.ts（Drizzle / Mongoose）
  generated/             # Prisma 生成物
```

| 旧プロジェクトのよくある場所                     | 落とし先                                             |
| ------------------------------------------------ | ---------------------------------------------------- |
| `routes/`、`controllers/`、`*.controller.ts`     | `src/routers/*.router.ts`                            |
| DTO / `dto/`、Zod schema、class-validator クラス | `src/schemas/*.schema.ts`（さらに `query` / `body`） |
| `services/`、`providers/`                        | `src/services/*.service.ts`                          |
| グローバル middleware ファイル                   | `src/middleware/`、さらに `WebApp.mount` へ         |
| `config/config.default.js` のミドルウェア名簿    | `web.ts` の `mount` 配列順                           |

Prisma / Drizzle / Mongoose クライアント：既存 schema を継続してよい。つなぎ方は [Prisma](/ja/orm/prisma) · [Drizzle](/ja/orm/drizzle) · [Mongoose](/ja/orm/mongoose)。フレームワーク移行のために表構造を書き直す必要はない。

## 推奨移行順（一歩ずつ）

この順で進め、各ステップに実行可能なチェックポイントを置く。飛ばすと「型にないのに実行時にある」「検証が action の中」で詰まりやすい。

### 1. 空プロジェクトを引き、まず起動

```bash
pnpm create aomex
cd <project>
pnpm start
```

スキャフォールドは logger・language・シャットダウンなど必須項目を同梱するので、手書き `new WebApp` よりフィールド漏れが少ない。引数とオプションは [クイックインストール](/ja/starting/installation)。

チェックポイント：ブラウザまたは curl でスキャフォールド同梱のヘルスチェック / サンプルルートに届く。

### 2. いちばん単純な読み取り API を1本

元フレームワークの子ページを開き、**GET・無認証・複雑な body なし**の1本を `src/routers/xxx.router.ts` にし、`mount: [routers('./src/routers')]` が掛かっていることを確認する。

チェックポイント：パス・ステータス・JSON が旧 API と一致（先に戻り値を固定し、DB はまだ繋がなくてよい）。

### 3. 検証を mount へ移す

そのルートに `query()` / `params()`（POST なら `body()`）を掛け、action 内の `Number(req.query.page)`、`parseInt`、手書き if を消す。

チェックポイント：欠落や型違いで **422** になり action に入らない；正当なリクエストでは `ctx.query.page` が number。

### 4. サービス層と書き込み API

DB 照会を action から `Service` へ移し、`combineServices` で登録；次に POST/PATCH と認証。

チェックポイント：HTTP と Console コマンドの1本が同じ `services.xxx` メソッドを呼べる。

### 5. ミドルウェア、認証、ドキュメント、シャットダウン

サイト全体の CORS / アクセスログは `WebApp.mount`；一群の私有 API は [`@aomex/auth`](/ja/web/auth/) の `auth.authenticate(...)`（トークン読み取りミドルウェアを自作しない）；外部ドキュメントが要れば OpenAPI。本番では `proxyIP`、`shutdown`、クラスタを再確認——[マルチプロセスとスケールアウト](/ja/advanced/cluster)。

## 三層の掛け方——層を間違えない

ミドルウェア移行でいちばん多いのは「サイト全体認証がヘルスチェックまで塞ぐ」こと。三層を覚える：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(), // 全站
    withRequestId, // 全站
    routers('./src/routers'), // 路由入口，一般靠后
  ],
});
```

| 層                   | 役割              | 例                                                         |
| -------------------- | ----------------- | ---------------------------------------------------------- |
| `WebApp.mount`       | すべての HTTP     | CORS、アクセスログ、formatError、requestId                 |
| `Router({ mount })`  | この URL 群すべて | `/admin` に `auth.authenticate('bearer')`（`@aomex/auth`） |
| 単一路ートの `mount` | その1本だけ       | そのルート固有の `body()`、または `auth.authorize(...)`    |

`routers(...)` は「ルートに入った後」に依存するロジックの**後ろ**へ；`formatError` は routers の**外側**に包まないと各ルートの `ctx.throw` を受け取れない。詳細は [ミドルウェア](/ja/core/middleware) · [エラー形式](/ja/web/errors)。

## 入力：先に検証してから業務へ

どのフレームワークから来ても、移行後はできるだけ次を守る：

1. mount で `query` / `body` / `params`（またはアップロードの `attach`）を宣言する。
2. action では `ctx.query` / `ctx.body` / `ctx.params` だけを読み、未検証の `ctx.request.query` を業務入力にしない。
3. 複数 API で共有するフィールドは `src/schemas/*.schema.ts` へ抜く。

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:10]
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

誤設定時：検証失敗は **422**；JSON が大きすぎると **413**（アプリ級 `body.payload.maxSize`）になりうる。[クエリ文字列](/ja/web/query) · [リクエストボディ](/ja/web/body)。

## レスポンスとエラー：明示して書く

aomex は action の `return` を自動でレスポンスボディにしない（Nest / Fastify / Hono の一部書き方と違う）。成功は `ctx.send`、業務拒否は `ctx.throw`：

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router();

router.get('/users/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

| 場面                       | 書き方                       |
| -------------------------- | ---------------------------- |
| 200 JSON                   | `ctx.send(data)`             |
| 201 作成                   | `ctx.send(201, data)`        |
| 204 ボディなし             | `ctx.send(204)`              |
| 4xx / 5xx をクライアントへ | `ctx.throw(status, message)` |
| リダイレクト               | `ctx.redirect(url)`          |

公開の 4xx は `ctx.throw`。`throw new Error` は未処理 5xx として汚いログを増やす。分岐で throw のあと `ctx.send(user)` などがあるなら `return ctx.throw(...)`——型が `user` を「存在する」へ狭められる。`ctx.throw` だけで `return` しないと、後ろはまだ空の可能性として扱われがち。統一エラー封筒は [formatError](/ja/web/errors)。

## 通常書き換えなくてよいもの

- Prisma / Drizzle / Mongoose のモデルとマイグレーションスクリプト（つなぎ方と生成フローだけ換える）
- フレームワーク非依存の純関数、ドメイン計算、サードパーティ SDK の薄い包み
- フロントとモバイルクライアント（base URL / エラーコード規約を変えるときだけ触る）

## 必ず変えるもの

- すべての HTTP 入口とルート登録の仕方
- `req`/`res`/`@Req()`/`c.set` に依存するミドルウェア署名
- handler に散らばった入力 parse
- 「戻り値がそのままレスポンス」を `ctx.send` に直すこと
- Nest の Module 図、Egg の規約ロード——明示ファイルと `mount` 順へ

## フレームワーク別のページ

| いま使っている | 子ページ                                     | 特に深掘りする差                                                      |
| -------------- | -------------------------------------------- | --------------------------------------------------------------------- |
| Express        | [Express から移行](/ja/migrate/from-express) | `req`/`res`/`next(err)`、組み込み検証なし、サードパーティ MW の包み方 |
| Koa            | [Koa から移行](/ja/migrate/from-koa)         | `ctx.body` → `ctx.send`、Props ジェネリクス、`@koa/router` 対照       |
| NestJS         | [NestJS から移行](/ja/migrate/from-nestjs)   | Module/DI、DTO→`*.schema.ts`、Guard/Interceptor、Swagger              |
| Fastify        | [Fastify から移行](/ja/migrate/from-fastify) | JSON Schema、`preHandler`、プラグイン包み                             |
| Hono           | [Hono から移行](/ja/migrate/from-hono)       | チェーン API、`c.json`、エッジランタイムと Node の境界                |
| Egg            | [Egg から移行](/ja/migrate/from-egg)         | 規約ディレクトリ、`router.js`+Controller、`ctx.service`、config 名簿  |

子ページを選んだら、認証戦略・envelope・クラスタ・カスタムバリデータなど専門概念は本文リンクから既存の専門ページへ；この欄は「旧書き方をどう対応させるか」で、専門ページを丸ごと再掲しない。
