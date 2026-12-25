---
outline: deep
---

# OpenAPI を生成

[OpenAPI](https://spec.openapis.org/oas/latest.html) は HTTP インターフェースを記述する JSON（または YAML）の契約です。どのパスがあるか、何のパラメータを渡すか、成功と失敗がどんな形か。フロント、テスト、SDK、ドキュメントサイトはどれもこのファイルを読みます。aomex は規範全体を手書きさせません——ルート上で `query` / `body` / `params` / `response` / `docs` を宣言し、`@aomex/openapi-generator` で OpenAPI に走査します。

生成結果はメモリに残し、スクリプトやドキュメント UI に渡せます。Console の `openapi()` で `openapi.json` に**書き出す**こともでき、CI や SDK 向けです。ドキュメント UI はこの契約を読むだけです。選び方と掛け方は [ドキュメント UI の選び方](/ja/openapi/choose-ui) を見てください。

先にルートへ契約を足し、本番と同じ `app` を export して `openapi.json` を生成します。このファイルを開くと、いま宣言したパスが見えるはずです。`query` / `body` / `response` を掛けていないルートは、ドキュメント上の対応段も空です——実行時は動きますが、契約は不完全です。`send` / `throw` の型の狭めは [レスポンスの制約](/ja/web/response) を見てください。

まだ起動できる Web プロジェクトがないときは、先に [クイックインストール](/ja/starting/installation) を進めてください。少なくとも1件のルートが必要で、書き方は [HTTP ルート](/ja/web/router) を見てください。プロジェクトに `src/web.ts`（または自分の Web 入口）があり、あとで `WebApp` インスタンスを `export` します。Console の書き出しには [Console アプリケーションのエントリ](/ja/console/) も必要です。`package.json` にはたいてい `"aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"` があります。

## 生成器を入れる

**プロジェクト根**で実行します：

```bash
pnpm add @aomex/openapi-generator
```

Console の書き出しには、プロジェクトにすでに `@aomex/console` がある必要があります。スクリプトの中で `generateOpenapi` だけ呼ぶなら、当面 CLI は走らせなくて構いません。

## 先にルート上で契約を書き切る

契約はルート上の宣言から来ます。生成器が推測するものではありません：

- `query` / `body` / `params`：入力
- `response()`：各ステータスコードの出口
- `docs`：`summary`、`tags`、長い説明

グループの付け方は [Tags によるグループ分け](/ja/openapi/tags) を見てください。`info.description` とルートの長い説明の Markdown は [Markdown 記述](/ja/openapi/markdown) を見てください。

`src/routers/user.router.ts` を開くか新規作成します：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, query, response, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: 'ユーザー一覧' },
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({
      statusCode: 200,
      content: rule.array(rule.object({ id: rule.int(), name: rule.string() })),
    }),
  ],
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', { // [!code focus:15]
  docs: { summary: 'ユーザー詳細' },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: 'ユーザーが見つかった',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: '存在しない' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

`src/web.ts` の `mount` に `routers('./src/routers')` があることを確認します。`pnpm start` のあと [http://localhost:3000/users](http://localhost:3000/users) にアクセスすると `[]` が見えます。この時点で実行時はもう使えます。OpenAPI は次の手順で生成します。

ルートに `body` / `query` / `params` を掛けると、action の中の `ctx.body`、`ctx.query` はすでに狭めた型で、ドキュメントの schema と同源です。`response({ statusCode, content })` を掛けると、`ctx.send` の本文は `content` に合わせる必要があります。200 を宣言したのに `send(201)` すると、たいてい型エラーになります。

## WebApp を export し、import.meta.main で listen を包む

`generateOpenapi` が要るのは **`WebApp` インスタンス**です（引数名 `app`）。生成器はこのインスタンスからグローバルな `mount` と [レスポンスのエンベロープ](/ja/web/envelope) を読みます。生成器へもう1つの `mount` 配列を手書きで渡さないでください——2つの設定はずっとずれやすいです。ドキュメントではログイン不要に見え、連携では 401 になります。

CLI、テスト、スクリプトは `import { app }` します。`app.listen()` を `if (import.meta.main) { … }` で包みます。このファイルを直接走らせたときだけ起動し、Console の書き出しが import したときはポートを奪いません。

`src/web.ts` を開き、`app` を export し、起動を包むように変えます：

```typescript
// src/web.ts
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({ // [!code --]
export const app = new WebApp({ // [!code ++]
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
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

app.on('exit', (code) => { // [!code --]
  process.exit(code); // [!code --]
}); // [!code --]
app.listen(3000); // [!code --]
if (import.meta.main) { // [!code ++]
  app.on('exit', (code) => { // [!code ++]
    process.exit(code); // [!code ++]
  }); // [!code ++]
  app.listen(3000); // [!code ++]
} // [!code ++]
```

`export const app` を書き忘れると、生成スクリプトの `import { app }` は失敗します。`import.meta.main` を書き忘れると、`pnpm aomex openapi` を走らせたときに HTTP も一緒に起き、ポートが占有されることがあります。

スキャフォールドのプロジェクトが `src/web.ts` で直接 `listen` しているなら、書き出し前に同じく `app` を export し、listen を「このファイルを直接実行したとき」に制限してください。

## generateOpenapi でメモリ上に生成する

スクリプトを一つ新規作成します。たとえば `scripts/generate-openapi.ts`（`scripts` ディレクトリがなければ先に作る）：

```typescript
// scripts/generate-openapi.ts
import { writeFile } from 'node:fs/promises';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '../src/web';

const document = await generateOpenapi({
  routers: './src/routers',
  app, // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: '対外 HTTP API。認証とページングの約束は各 tag の説明を見てください。',
      termsOfService: 'https://example.com/terms',
      contact: { name: 'API サポート', email: 'api@example.com' },
      license: { name: 'MIT', url: 'https://opensource.org/licenses/MIT' },
    },
  },
  fix: (doc) => {
    doc.servers = [{ url: 'https://api.example.com' }];
    return;
  },
});

await writeFile('openapi.json', JSON.stringify(document, null, 2));
```

プロジェクト根で走らせます（パス別名 `@/` にはプロジェクト自身の起動方法が必要です。スキャフォールドは既存の Node 設定が使えます）：

```bash
node --import tsx/esm --config-file=node.config.json scripts/generate-openapi.ts
```

プロジェクトに `tsx` がなければ、先に `pnpm add -D tsx` します。成功すると根に `openapi.json` が現れます。エディタで開くと `"openapi": "3.2.1"` と、`/users`、`/users/{id}` が見えるはずです。

`generateOpenapi` は **HTTP を起動せず**、ルートの代わりに検証もしません。宣言済みの契約だけを読みます。

### generateOpenapi のオプション

「先に最小で動かし、それからよく変える項目を足す」使い方です：

**`routers`**：必須。Web がルートを走査するのと同じパスで、一般には `'./src/routers'` です。ディレクトリを間違えると、生成結果の `paths` は空です。

**`app`**：必須。本番と同じ `WebApp` インスタンスを渡します。型上、渡し忘れるとコンパイルを通りません。別套の mount / envelope を渡すと、ドキュメント上の認証、エラー体、エンベロープが実環境と合いません。

**`docs`**：必須。そのうち **`docs.openapi` は必須**で、導出バージョンを選びます。推奨は `'3.2.1'`。対象ツールが互換しないときに `'3.2.0'`、`'3.1.2'`、`'3.1.1'`、`'3.1.0'` を選びます。`docs.openapi` を省略すると型チェックを通りません。`docs.info` は省略でき、省略時は `package.json` の `name` / `version` でタイトルとバージョンを埋めます。

**`fix`**：生成の末尾でもう一度ドキュメント全体を直します。たとえば `servers`、連絡先、ベンダー拡張を足す。1件のインターフェースの応答は、ルートの `response()` に書くのが優先で、`fix` の中で1件ずつ手直ししないでください。

`docs` には `tags`、`servers` など OpenAPI の最上位フィールドも書けます。`tags` の説明は [Tags によるグループ分け](/ja/openapi/tags) を見てください。

::: warning
`generateOpenapi` の `app` は本番と**同じ設定**でなければなりません（同じインスタンスがいちばん楽）。ドキュメント生成のために、もう1つ `new WebApp({ mount: [...] })` で簡略アプリを作らないでください。
:::

## response() 上の、ドキュメントに関係するフィールド

各出口に `response()` を一度掛けます。よく使うフィールド：

**`statusCode`**：この出口のステータスコード。例：200 / 201 / 204 / 404。

```typescript
response({ statusCode: 404, description: '存在しない' });
```

**`content`**：JSON の成功体。`ctx.send` を狭め、OpenAPI にも書き込みます。

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
});
```

**`contentType`**：CSV、HTML、バイナリなど、既定の JSON 以外。

```typescript
response({
  statusCode: 200,
  contentType: 'text/csv', // [!code highlight]
  content: rule.string(),
  description: 'CSV を書き出す',
});
```

**`headers` / `example`**：ドキュメントにだけ入り、実行時には影響しません。連携先に固定の例を出す、または `X-Request-Id` を示すときは、同じ `response()` に書きます：

```typescript
import { rule } from '@aomex/common';
import { response } from '@aomex/web';

response({
  statusCode: 200,
  description: '作成成功。Location は詳細を指す',
  content: { id: rule.int(), name: rule.string() },
  headers: { // [!code highlight]
    Location: rule.string(),
    'X-Request-Id': rule.string(),
  },
  example: { id: 42, name: 'Ada' }, // [!code highlight]
});
```

エラーのステータスコードをドキュメントに出すには、明示的に `response({ statusCode: 4xx/5xx })` します。グローバルの [エラー形式](/ja/web/errors) だけ掛け、ルートで 404 を宣言しないと、生成結果にこの1件は勝手に現れません。

## 検証器が合わない応答

バイナリストリームのような応答は、そのルートに `openapi.onMethod` 付きのミドルウェアを掛け、**生成結果だけ**を変えられます。たいてい `ctx.send` は狭めないので、実行時の型は自分で見てください。

```typescript
import { middleware } from '@aomex/common';

export const openapiBinaryFile = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:13]
    onMethod(methodItem) {
      methodItem.responses ||= {};
      methodItem.responses['200'] = {
        description: 'ファイル流',
        content: {
          'application/octet-stream': {
            schema: { type: 'string', format: 'binary' },
          },
        },
      };
    },
  },
});
```

`response()` を掛けられる出口は、優先して `response()` を使い、何でもこのフックに頼らないでください。

## 実行時に動的で規範を出す

ある環境では `GET /openapi.json` を出したくなります。ルートの中で同じ `generateOpenapi` を呼べます。JSON を出すそのルートはたいてい `docs.showInOpenapi: false` にし、ドキュメントが自分自身を記述しないようにします。

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { showInOpenapi: false },
  action: async (ctx) => {
    const document = await generateOpenapi({ // [!code focus:8]
      routers: './src/routers',
      app,
      docs: {
        openapi: '3.2.1',
        info: { title: 'My API', version: '1.0.0' },
      },
    });
    ctx.send(document);
  },
});
```

`pnpm start` のあと [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json) を開くと、JSON が見えるはずです。リクエストのたびにルートを走査します。アクセスが頻繁ならキャッシュを足すか、下の Console 書き出し + 静的ファイルに替えます。本番のドキュメントサイトは書き出しを使うことが多いです。

## Console でファイルに書き出す

HTTP プロセスは触らず、契約をファイルにしたいときは、`ConsoleApp` の `mount` に `openapi({ routers, app, … })` を掛け、`pnpm aomex openapi` を実行します。生成結果は HTTP 上で今生成したものと同じ契約で、バッチ処理でディスクへ書くだけです。CLI 入口は [Console アプリケーションのエントリ](/ja/console/) を見てください。

`src/cli.ts` を開き、`mount` に `openapi(...)` を足します。Web 入口から `import { app }` し、Web 入口がすでに `import.meta.main` で `listen` を包んでいることに注意してください。

```typescript
// src/cli.ts
import { openapi } from '@aomex/openapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { app } from '@/web';
import { logger } from '@/services/logger.service';

const cli = new ConsoleApp({
  logger,
  language: 'ja-JP',
  mount: [
    openapi({ // [!code focus:16]
      routers: './src/routers',
      app,
      saveToFile: 'openapi.json',
      docs: {
        openapi: '3.2.1',
        info: {
          title: 'My API',
          version: '1.0.0',
        },
      },
      fix: (doc) => {
        doc.servers = [{ url: 'https://api.example.com' }];
        return;
      },
    }),
    commanders('./src/commanders'),
  ],
});

const code = await cli.run();
await cli.exit(code);
```

プロジェクト根で：

```bash
pnpm aomex openapi
```

または：

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs openapi
```

成功すると、現在の作業ディレクトリ（または設定したパス）に契約ファイルが現れます。端末には生成と検証の過程が出ます。`openapi.json` を開き、自分のパスがあることを確認します。

`routers` / `app` / `docs` / `fix` は `generateOpenapi` と同じです。余分なオプション：

**`saveToFile`**：どのファイルへ書くか。既定は `openapi.json`。パスが `.yaml` / `.yml` で終わると YAML で保存します。CI の成果物ディレクトリと揃えないと、パイプラインがファイルを見つけられず、下流の SDK は古い契約を使い続けます。

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'artifacts/openapi.json', // [!code highlight]
  docs: {
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
  },
});
```

**`commandName`**：指令名。既定は `openapi`。既存の指令と名前がぶつかるときに変えます。

```typescript
openapi({
  commandName: 'docs:openapi', // [!code highlight]
  routers: './src/routers',
  app,
  docs: { openapi: '3.2.1' },
});
```

変えたあとは `pnpm aomex docs:openapi` を実行します。

**`fileMode`**：書き出したファイルのシステム権限。普通は変えません。デプロイ環境がファイル権限を要求するときに配ります。

```typescript
openapi({
  routers: './src/routers',
  app,
  saveToFile: 'openapi.json',
  fileMode: 0o644, // [!code highlight]
  docs: { openapi: '3.2.1' },
});
```

Console の書き出しも、スクリプト生成も、あなたの Web モジュールを `import` します。`import.meta.main` で `app.listen()` を包み、CLI を走らせた瞬間に HTTP が起きないようにします。ルートを変えた、または `app` の mount / envelope を変えたら、もう一度 `pnpm aomex openapi` を走らせてください。リポジトリの契約ファイルは自分では更新されません。

## 生成したあと、どう見るか

| いまやりたいこと | やり方 |
| --- | --- |
| CI のビルドごとに契約を保管する | `openapi()` + `pnpm aomex openapi` |
| ルートを変えたあとローカルでファイルを更新する | 同上。手動で一度走らせる |
| 実行時にリクエストごとに最新 JSON を出す | Web ルートで `generateOpenapi({ routers, app, docs })` を呼ぶ |
| 開発中に開いて試す | 先に [ドキュメント UI の選び方](/ja/openapi/choose-ui) を読み、[Swagger](/ja/openapi/swagger-ui) / [Redoc](/ja/openapi/redoc-ui) / [Scalar](/ja/openapi/scalar-ui) を掛ける |

書き出しと、実行時に動的で `/openapi.json` を出すのは別物です。高頻度でオンライン走査すると CPU を食います。

ルートに掛けられる `response()` は、できるだけそれで保守してください。`docs.summary` / tags を忘れても生成は使えますが、連携先がドキュメントを読むのが苦しくなります。

サイト全体で [レスポンスのエンベロープ](/ja/web/envelope) を開いているときは、同じ `app` を渡すと、生成結果に包んだあとの形が載ります。`skipEnvelope` のステータスコードは元のまま残ります。

グループと長い説明はそれぞれ [Tags によるグループ分け](/ja/openapi/tags) · [Markdown 記述](/ja/openapi/markdown) を見てください。
