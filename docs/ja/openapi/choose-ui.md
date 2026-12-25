---
outline: deep
---

# ドキュメント UI の選び方

OpenAPI の契約を生成したあと、人が見るページがまだ必要です。aomex はドキュメントページ用のプラグインを3つ用意し、読むのは**同じ**契約です（書き出した `openapi.json` / YAML、または実行時の `generateOpenapi`）。違いは閲覧体験と、ページ内で試せるかどうかです。

3つは次のとおりです：

- [Swagger UI](https://swagger.io/tools/swagger-ui/)：古くからある操作台で、Try it out ができます。組み込みは [Swagger UI](/ja/openapi/swagger-ui)。
- [Redoc](https://redocly.com/docs/redoc)：長文の説明書で、ページ内では試せ**ません**。組み込みは [Redoc UI](/ja/openapi/redoc-ui)。
- [Scalar](https://github.com/scalar/scalar)：閲覧と試行を同じページに置きます。組み込みは [Scalar UI](/ja/openapi/scalar-ui)。

契約の作り方は [OpenAPI を生成](/ja/openapi/) を見てください。このページは1つ（またはいくつかの共存）を選ぶ手伝いをします。パッケージの導入、接頭辞の変更、本番で閉じる手順は、各 UI の専用ページにあります。まだ契約を生成していないなら、先に [OpenAPI を生成](/ja/openapi/) をしてください。でないとドキュメントページに読む内容がありません。

## 3つの違いはどこか

| | [Swagger UI](/ja/openapi/swagger-ui) | [Redoc UI](/ja/openapi/redoc-ui) | [Scalar UI](/ja/openapi/scalar-ui) |
| --- | --- | --- | --- |
| 既定の接頭辞 | `/swagger` | `/redoc` | `/scalar` |
| ページ内で試す | ある（Try it out） | ない | ある |
| 閲覧体験 | 操作台寄り、フィールドが密 | 左ナビ、長文に優しい | 現代的な組版。読むと試すを両立 |
| 典型的な読者 | 開発、QA の連携 | プロダクト、連携先、引き継ぎ文書 | 読みたいし、ついでにインターフェースも叩きたい |
| パッケージ名 | `@aomex/swagger-ui` | `@aomex/redoc-ui` | `@aomex/scalar-ui` |
| 公式入口 | [Swagger UI](https://swagger.io/tools/swagger-ui/) | [Redoc](https://redocly.com/docs/redoc) | [Scalar](https://github.com/scalar/scalar) |

3つとも普通の Web ミドルウェアです。掛けるとページが出て、業務ルート上の `ctx` の型は変えません。サイト全体で [レスポンスのエンベロープ](/ja/web/envelope) を開いているとき、ドキュメントページはエンベロープを飛ばします。

## いまやりたいことで選ぶ

| いま何をしているか | 優先して選ぶ | 理由 |
| --- | --- | --- |
| 手元 / 社内ネットワークで開いてすぐインターフェースを試す | Swagger または Scalar | ページ内で実リクエストを送れる。チームが Try it out に慣れていれば Swagger。もう少し新しい画面なら Scalar |
| 連携先に説明書の URL を渡す | Redoc | 長文で、フィールドの折りたたみがすっきりする。相手はページ内で試せない |
| 対外の印刷、またはスクロール閲覧の API 説明 | Redoc | 閲覧体験がよい |
| 新人が先に読んでから試す | Scalar、または Redoc + Swagger の共存 | 1つのページで読んでから試す。または「読む」と「試す」を二つのリンクに分ける |
| 既存プロジェクトの同僚が Swagger しか知らない | Swagger のまま | 見た目を替えるために作り直す必要はない |
| プロダクトは読み、開発は試す | 共存し、接頭辞を分ける | 同じ契約を複数の UI に渡す |

迷ったら、開発中は **Scalar** か **Swagger** のどちらかを掛ければ仕事になります。対外の説明にはさらに **Redoc** を足します。三択必須ではありません——契約は1つです。スキャフォールドの既定は Scalar です。

## まず1つを掛けて効果を見る

選んだら、対応する専用ページでインストールからブラウザを開くまで進めます。ここでは Scalar で最短経路を一度通し、「掛ければ開ける」ことを確認します。

プロジェクト根で：

```bash
pnpm add @aomex/scalar-ui
```

プロジェクト根にすでに `openapi.json` があることを確認します（なければ先に `pnpm aomex openapi`）。`src/web.ts` を開きます：

```typescript
import { scalarUI } from '@aomex/scalar-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

```bash
pnpm start
```

ブラウザで [http://localhost:3000/scalar](http://localhost:3000/scalar) を開きます。インターフェース一覧が見えれば、契約はすでに UI に読まれています。それから [Scalar UI](/ja/openapi/scalar-ui) で接頭辞をランダムな文字列に変え、環境に合わせて `enable` を足します。

Swagger または Redoc に替えるときは、パッケージを `@aomex/swagger-ui` / `@aomex/redoc-ui` にし、`/swagger` または `/redoc` を開きます。完全な手順は各専用ページに従ってください。

## 試すことと読むことは同じではない

**ページ内で試す**とは、ブラウザでパラメータを埋め、認証を付け、実（またはゲートウェイの後ろの）サービスへ打つことです。Swagger と Scalar にはあり、Redoc には**ありません**。

```typescript
mount: [
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718',
  }),
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  routers('./src/routers'),
],
```

::: warning
QA や連携先に、Redoc を Try it out できる Swagger だと思わせないでください。リンクを間違えると、相手は読めるだけで試せず、インターフェースが壊れたと誤解します。
:::

ほかに間違えやすいこと：

- ドキュメント UI は認証の仕組み**ではありません**。公開網に出すと API の地図を渡すのと同じで、試せる UI は試す入口も渡します。
- 既定の `/swagger`、`/redoc`、`/scalar` は推測しやすいです。`uriPrefix` にはランダムな文字列を付け、`enable`、社内ネットワーク、またはゲートウェイと組み合わせるのがおすすめです。詳細は各 UI の専用ページを見てください。
- 動的な `openapi: () => { return generateOpenapi(...) }` は、本番と一致する `app` を渡さなければなりません。認証とエンベロープが実環境と食い違わないためです。

## 同じサイトで共存する

3つ（または任意の2つ）は同じ `WebApp` に掛けられます。**接頭辞は必ず分け**、契約は一つのファイルを共有できます。

必要なパッケージを先に入れ、それから `src/web.ts` の `mount` を変えます：

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { redocUI } from '@aomex/redoc-ui';
import { scalarUI } from '@aomex/scalar-ui';

mount: [ // [!code focus:13]
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718',
  }),
  scalarUI({
    openapi: './openapi.json',
    uriPrefix: '/scalar-9f8e7d6c5b4a3210',
  }),
  routers('./src/routers'),
],
```

`pnpm start` のあと、三つの接頭辞をそれぞれ開きます。三ページとも同じ一群のインターフェースを出せるはずです。二つのプラグインを同じ `uriPrefix` にすると、あとから掛けたほうがルートを奪います。

本番で社内ネットワークだけに開く、または IP / token で切り替えるときは、3つの `enable` を同じ判断にできます（コピーするか関数に抜き出す）。どれか1つを閉じ忘れるのを防ぐためです。

## 契約はどこから来るか

| 契約の出所 | UI はどう読むのが向くか |
| --- | --- |
| CI が `pnpm aomex openapi` を実行して書き出す | 3つとも `openapi: './openapi.json'`（または yaml）。ルートを変えたらもう一度書き出す |
| 実行時の `generateOpenapi` | `openapi: () => { return generateOpenapi({ routers, app, docs }); }`。ファイルを省ける。同じ `app` を渡す必要がある |
| 連携先に静的サイトだけ渡す | たいてい Redoc + 書き出しファイルで足りる。試す入口は社内ネットワークに置く |

ドキュメントサイトを開くたびにサイト全体のルートを走査すると CPU を食います。本番の対外ページは**書き出し + UI がファイルを読む**ことが多く、開発中は動的生成のほうが手間が少ないです。完全な書き出し手順は [OpenAPI を生成](/ja/openapi/) を見てください。

## 選んだあと

| 問い | 答え |
| --- | --- |
| 一つだけで、試せること | Scalar または Swagger |
| 一つだけで、見やすい説明書 | Redoc |
| プロダクトは読み、開発は試す | Redoc +（Swagger または Scalar） |
| チームにすでに Swagger のブックマークや録画がある | 先に替えず、Redoc / Scalar を足せばよい |
| 公開網で走査されるのが心配 | ランダムな `uriPrefix` + `enable`。3つとも同じ扱い |

入れたあとの設定、本番の `enable`、ランダム接頭辞の例：

- [Swagger UI](/ja/openapi/swagger-ui)
- [Redoc UI](/ja/openapi/redoc-ui)
- [Scalar UI](/ja/openapi/scalar-ui)

グループと長い説明は [Tags によるグループ分け](/ja/openapi/tags) · [Markdown 記述](/ja/openapi/markdown) を見てください。
