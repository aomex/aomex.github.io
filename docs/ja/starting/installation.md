---
outline: deep
---

# クイックインストール

ゼロから動く aomex プロジェクトを立ち上げます：HTTP にアクセスでき、ターミナルでもコマンドが動きます。脚手架は logger / language / シャットダウンなど必須項目を揃え、手から組むより楽です。脚手架は **Node.js `>=26.13.0`** が必要です。

どのコマンドで起動したかでパッケージマネージャが自動選択されます（`--pm` で上書き可）。

```bash
pnpm create aomex
yarn create aomex
npm create aomex
```

対話で ORM、認証、ミドルウェアなどを選びます。生成後ディレクトリに入って起動：

```bash
cd <project>
pnpm start   # 或 yarn start / npm start
```

プロジェクトルートに `AGENTS.md` → `aomex-skill.md` があり、AI が規約どおり拡張するための参考になります。

起動後、ブラウザでヘルスチェックやトップを叩いてください（ポートはテンプレートの PORT）。ターミナル側（`package.json` の `aomex` スクリプトは `@aomex/console/bin` を指す。[Console アプリケーション入口](/ja/console/)）：

```bash
pnpm aomex -h
```

## 非対話パラメータ

すべての選択肢は CLI 引数で対話をスキップできます（スクリプト / CI 向け）。渡さなかった項目だけ対話します。

| パラメータ | 説明 | 例 |
| --- | --- | --- |
| `--project` | プロジェクトディレクトリ名 | `--project=my-api` |
| `--node` | Node バージョン（未指定時は LTS を対話選択、≥26.13.0） | `--node=26.13.0` |
| `--pm` | パッケージマネージャ（既定は create コマンドに従う） | `--pm=pnpm` \| `yarn` \| `npm` |
| `--orm` | ORM | `--orm=prisma` \| `mongoose` \| `none` |
| `--db` | Prisma DB（`--orm=prisma` のみ） | `--db=mysql` \| `postgresql` \| … |
| `--auth` | 認証戦略、カンマ複数；`none` はなし | `--auth=bearer,jwt` \| `--auth=none` |
| `--web-plugins` | 任意 Web ミドルウェア（`cors` / `etag` / `helmet` / `response-time` は常にインストール） | `--web-plugins=access-log,async-trace` |
| `--docs` | ドキュメント UI | `--docs=swagger` \| `redoc` \| `scalar` \| `none` |
| `--logger` | ログ出力先、カンマ複数 | `--logger=console,file` |
| `--console-middlewares` | Console プラグイン；`cron` は常に、追加分 | `--console-middlewares=openapi` |
| `--lang` | デフォルト言語（BCP 47） | `--lang=zh-CN` |
| `--docker` | Docker 本番デプロイ成果物を生成するか | `--docker=true` \| `false` |
| `--tz` / `--timezone` | プロセスのタイムゾーン | `--tz=Asia/Shanghai` |
| `--cluster` | クラスタ方式（重ねない） | `--cluster=none` \| `cluster-listen` \| `pm2` |

CI / 非対話ワンショット例（全部渡すと対話なし）：

```bash
pnpm create aomex -- \
  --project=HelloAomex \
  --node=26.13.0 \
  --pm=pnpm \
  --orm=prisma \
  --db=mysql \
  --auth=bearer \
  --web-plugins=access-log,async-trace \
  --docs=swagger \
  --logger=console,file \
  --console-middlewares=openapi \
  --lang=zh-CN \
  --docker=true \
  --tz=Asia/Shanghai \
  --cluster=none
```

## ディレクトリ構造

脚手架はだいたい次の形です（バージョンで微調整あり）。まず三線を押さえます：`src/web.ts` が HTTP、`src/cli.ts` がターミナル / Cron / OpenAPI 落盤、`src/routers/` と `src/commanders/` がそれぞれ API とコマンド；認証、エラー形式、アクセスログなどの共通ミドルウェアは `src/middleware/`、DB・キャッシュは `src/services/` にまとめ、**両方で共有**します。

| ファイル / ディレクトリ | ここでやること |
| --- | --- |
| `src/web.ts` | HTTP を起動 |
| `src/cli.ts` | ターミナルコマンド / Cron / OpenAPI 落盤 |
| `src/routers/` | API を書く |
| `src/commanders/` | CLI コマンドを書く |
| `src/middleware/` | 認証、formatError、アクセスログ、Swagger などを共通化し `web.ts` / ルート mount に載せる |
| `src/services/` | DB、キャッシュ、メール——業務 SQL はルート `action` に入れない |
| `src/schemas/` | 再利用する検証、`xxx.schema.ts`（OpenAPI と CLI で同じ） |

使わないもの（prisma、i18n…）は削除してよく、飾りとして残す必要はありません。CORS、認証、OpenAPI などは独立パッケージで、必要になったら足します。

## インターフェースを 1 本いじる

スキャフォールドにはすでに `src/routers/` があります。新ファイルは `*.router.ts` にし、`export const router = new Router()` とすれば `routers('./src/routers')` がスキャンします。検証してから action へ：

```typescript
// src/routers/hello.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', {
  mount: [
    query({ name: rule.string().default('world') }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.send({ message: `hello, ${ctx.query.name}` });
  },
});
```

`pnpm start` のあと `/hello?name=ada` にアクセスすると、`ctx.query.name` はすでに string です。

## コマンドを 1 本試す

Console と Web は **同じ** services / schemas を共有します。`src/commanders/` を編集するか、スキャフォールド付属をそのまま実行：

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

Cron、OpenAPI 落盤も `src/cli.ts` 経由です。[Cron](/ja/plugins/cron) · [OpenAPI の生成](/ja/openapi/) 参照。

## 次のステップ

1. [Web アプリケーション入口](/ja/web/) — `WebApp` 必須項目、language、シャットダウン  
2. [HTTP ルート](/ja/web/router) — mount、docs、disabled  
3. [検証器](/ja/validators/) — フィールドの検証と型の絞り込み  
4. [サービス層](/ja/core/service) — DB・キャッシュの置き場所  
5. [Console アプリケーション入口](/ja/console/) — コマンドと Cron