---
outline: deep
---

# カスタムミドルウェア

[ミドルウェア](/ja/core/middleware) は、リクエストが入ってきたときに先に仕事をし、業務が終わったあとも後始末できる一段の関数です。日常の組み合わせは `middleware.mixin`、`.skip()`、`dependsOn` で足ります。実行時に仕事をし、OpenAPI や Console のヘルプを生成するときに契約へも一筆書く必要があることがあります。この二つを同じミドルウェアに書くと、一か所を直せば両方いっしょに変わります。

このページどおりにすると、各リクエストに `traceId` が付き、action から読めます。生成した Swagger には応答ヘッダ `X-Trace-Id` が見えます。先にミドルウェアを載せられるようにしておきます。[ミドルウェア](/ja/core/middleware) を見てください。Web プロジェクトには `src/web.ts` が必要です。

## 先に mixin、web、console を分ける

| 欲しい効果 | 使うもの |
| --- | --- |
| 実行時の `ctx` だけ変え、ドキュメントは気にしない | `middleware.mixin`（[ミドルウェア](/ja/core/middleware)） |
| Web：実行時 + OpenAPI を変える | `middleware.web({ fn, openapi })` |
| Console：実行時 + `--help` を変える | `middleware.console({ fn, help })` |

`middleware.web` は Web にだけ載せられます。`middleware.console` は Console にだけ載せられます。両方で同じロジックが必要なときは、先に普通の関数へ抜き、それぞれ一層包みます。

`middleware.web` には関数だけを渡すこともできます。`fn` だけ書き、ドキュメントは変えない、という意味です。

## まず各リクエストに traceId を付ける

目標：各リクエストで `traceId` を一つ作り、後ろの action が読めるようにする。

`middleware.web<{ readonly traceId: string }>` のジェネリックは、TypeScript に「このミドルウェアは ctx へ `traceId` を載せる」と伝えます。書いておくと、後ろのミドルウェアと、同じルートの action でこのフィールドが補完されます。代入だけしてジェネリックを書かないと、実行時には値があっても、型のうえでは存在しない扱いです。

`src/middleware/trace-id.md.ts` を新規作成します（ミドルウェアファイルは慣習として `.md.ts` 接尾辞で、スキャフォールドと揃えます）。

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID(); // [!code highlight]
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
});
```

`next()` を呼ぶのを忘れないでください。呼ばないとリクエストは下へ進みません。ここでは `return next()` で、以降の流れを渡します。`next()` を忘れると、リクエストはこの層で止まります。

アプリに載せます。`src/web.ts` を開き、`traceId` を `mount` に入れ、`routers(...)` の前に置きます。

```typescript
import { routers, WebApp } from '@aomex/web';
import { traceId } from '@/middleware/trace-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    traceId,
    routers('./src/routers'),
  ],
});
```

グローバルミドルウェアが ctx へフィールドを載せたときは、入口ファイルでも宣言しないと、action で補完されません。スキャフォールドのプロジェクトには、だいたい同じような `declare module` があります。無ければ `src/web.ts` の末尾に足します（`app` はあなたのインスタンス名に替えます）。

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

任意のルートの action で、いま `ctx.traceId` を読めます。

```typescript
action: async (ctx) => {
  ctx.send({ ok: true, traceId: ctx.traceId });
};
```

サービスを起動したあと：

```bash
curl -i http://localhost:3000/
```

応答ヘッダに `X-Trace-Id` が見えるはずです。この時点では Swagger にこのヘッダの説明はまだ出ません。実行時とドキュメントは別々に書くからです。

ジェネリックを書き忘れると、action の `ctx.traceId` は補完されません。入口の `declare module` が漏れても同じです。`middleware.web` を Console に載せると型エラーになります。`middleware.console` に替えます。ヘルスチェックがまだ認証に止められているときは `.skip()` を使います。[ミドルウェア · skip](/ja/core/middleware#skip-である種のリクエストを迂回する) を見てください。

## OpenAPI のフックを補う

同じ `middleware.web` の引数オブジェクトに `openapi` を足します。ドキュメント生成がルートをスキャンするとき、これらのフックを呼び、現在の operation やドキュメント全体を変えられます。

フックはスキャン順に選び、全部書く必要はありません。

| フック | いつ使うか |
| --- | --- |
| `onDocument` | 具体的なパスをスキャンする前に、認証方式やグローバルな `components` を書く |
| `onPath` | ある path に入ったときに path オブジェクトを変える |
| `onMethod` | いまのこの operation にパラメータ、応答、security を足す |
| `postMethod` | 同じ operation で、ほかの注入が終わったあとに仕上げる |
| `postPath` | この path の仕上げ |
| `postDocument` | ドキュメント全体の仕上げ |

フックの中で構造を間違えても、サービス起動時には必ずしもエラーになりません。生成結果で確認します。生成手順は [OpenAPI を生成](/ja/openapi/)。

実行時には応答ヘッダがあるのに Swagger に無いときは、だいたい `fn` を書いて `openapi` を忘れているか、生成時にそのミドルウェアを載せたルートがスキャンされていない、です。

### onMethod：いまのこの API を変える

`traceId` を載せた各 API に、応答ヘッダの説明を足します。`src/middleware/trace-id.md.ts` を次に差し替えます。

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID();
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
  openapi: { // [!code ++]
    onMethod(methodItem) { // [!code ++]
      methodItem.responses ||= {}; // [!code ++]
      const ok = methodItem.responses['200']; // [!code ++]
      if (ok && typeof ok === 'object' && 'description' in ok) { // [!code ++]
        ok.headers ||= {}; // [!code ++]
        ok.headers['X-Trace-Id'] = { // [!code ++]
          schema: { type: 'string', format: 'uuid' }, // [!code ++]
          description: 'リクエスト追跡 ID', // [!code ++]
        }; // [!code ++]
      } // [!code ++]
    }, // [!code ++]
  }, // [!code ++]
});
```

生成をやり直すか、Swagger を開きます。このミドルウェアを載せ、かつ 200 応答を宣言した operation に、`X-Trace-Id` が見えるはずです。ルートが `response()` を書いていないと、200 のスロットがまだ無く、フックの中で先に構造があることを保証する必要があります。

`onMethod` の第二引数には `document`、`pathName`、`pathItem`、`methodName` があります。パスで分けたいときだけ使います。

### onDocument：仕様全体に触る

認証方式、グローバルな `components` など、すべての operation が共有する塊は、ルートをスキャンする前に `onDocument` で書きます。

```typescript
import { middleware } from '@aomex/common';

export const bearerOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    onDocument(document) { // [!code highlight]
      document.components ||= {};
      document.components.securitySchemes = {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      };
    },
  },
});
```

これを `WebApp.mount` に載せます。生成後のドキュメントに `bearerAuth` が出るはずです。トークンの本当の検証は、引き続き認証ミドルウェアです。[認証](/ja/web/auth/) を見てください。

### onPath：ある一つのパスを変える

一本の path（その下のすべてのメソッド）に説明を足したいときは `onPath` を使います。

```typescript
import { middleware } from '@aomex/common';

export const markAdminPath = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:7]
    onPath(pathItem, opts) {
      if (opts.pathName.startsWith('/admin')) {
        pathItem.summary = '管理画面の API';
      }
    },
  },
});
```

### postMethod：ほかが書き終わってから変える

`postMethod` は同じ operation で、ほかの注入（ルートの `response()`、エラー形式など）のあとに実行されます。フィールドを揃えて足すのに向きます。たとえば、まだ `security` を書いていない API に既定の方式を付ける。

```typescript
import { middleware } from '@aomex/common';

export const defaultBearerSecurity = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postMethod(methodItem) { // [!code highlight]
      if (!methodItem.security) {
        methodItem.security = [{ bearerAuth: [] }];
      }
    },
  },
});
```

グローバルな `mount` に載せると、スキャンされた各 operation で一度ずつ走ります。一部のルートだけに効かせたいときは、それらのルートの `mount` に載せ替えます。

### postPath / postDocument

`postPath` は、この path のメソッドがすべて処理されたあとに呼ばれ、署名は `onPath` と同じです。`postDocument` はドキュメント全体の仕上げで呼ばれ、署名は `onDocument` と同じです。「前のフックがすべて書き終わってからまとめて変える」ときに使います。

```typescript
import { middleware } from '@aomex/common';

export const finishOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postDocument(document) {
      document.info.description = 'サンプル API';
    },
  },
});
```

ミドルウェアが実行時に何もせず、ドキュメントを変えるためだけなら、ルートの `docs` や生成器の設定に書けないかを先に見ます。空の層を走らせると、`mount` が読みにくくなります。

## Console：ヘルプに説明を書く

端末コマンドの `--help` に説明を足すときは、`middleware.console` と `help` を使います。`fn` は引き続き実行時のロジックです。`help` はヘルプ木を集めるときに呼ばれます。

ヘルプのフック：

| フック | いつ使うか |
| --- | --- |
| `onDocument` | ヘルプ全体の収集が始まるとき |
| `onCommandItem` | あるコマンドの summary、パラメータを変える |
| `postCommandItem` | そのコマンドのほかの注入が終わってから変える |
| `postDocument` | ヘルプ全体の仕上げ |

`onCommandItem` の `commandItem` では、次のフィールドを変えられます。`showInHelp`、`summary`、`description`、`parameters`。パラメータ項目のよくあるフィールド：`name`、`alias`、`description`、`required`、`deprecated`、`type`（`'array' | 'count' | 'boolean' | 'number' | 'string'`）、`defaultValue`。

`src/middleware/dry-run.md.ts` を新規作成します。

```typescript
// src/middleware/dry-run.md.ts
import { middleware } from '@aomex/common';

export const withDryRunFlag = middleware.console({
  fn: async (_ctx, next) => {
    return next();
  },
  help: { // [!code focus:14]
    onCommandItem(commandItem, opts) {
      if (opts.commandName !== 'migrate') {
        return;
      }
      commandItem.parameters ||= [];
      commandItem.parameters.push({
        name: 'dry-run',
        type: 'boolean',
        description: '実行予定の手順だけを表示し、DB は変えない',
      });
    },
  },
});
```

`withDryRunFlag` を、対応するコマンドまたは `ConsoleApp` の `mount` に載せます。入口は [Console アプリ入口](/ja/console/) を見てください。そのあとプロジェクトルートで実行します。

```bash
pnpm aomex migrate -h
```

ヘルプに `dry-run` の説明が出るはずです。実行時にこのパラメータを本当に認識するかは、コマンドの options でも宣言する必要があります。ヘルプのフックが変えるのはドキュメントの木だけです。`help` が載っていない、または `commandName` が実際のコマンド名と一致しないとき、`-h` に新しいパラメータは出ません。

`onDocument` はヘルプオブジェクト全体を変えられます（キーはコマンド名）。`opts.children` / `opts.collectCommand` は子ミドルウェアの収集を続けるためのもので、エディタの型ヒントどおり呼べば足ります。

## 両側で同じロジックを共有する

Web と Console の両方で `traceId` を作るときは、二通コピーしないでください。関数を抜き、包みます。

```typescript
import { middleware } from '@aomex/common';

const assignTraceId = (ctx: { traceId: string }) => { // [!code focus:3]
  ctx.traceId = crypto.randomUUID();
};

export const webTraceId = middleware.web<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
  openapi: {
    onMethod(methodItem) {
      methodItem.responses ||= {};
    },
  },
});

export const consoleTraceId = middleware.console<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
});
```

上の `onMethod` は位置を示すだけです。本当に応答ヘッダを足すときは、前の完全な書き方に従います。順序、`.skip()`、`dependsOn`、ctx のマージは [ミドルウェア](/ja/core/middleware)。既存プラグインは [アクセスログ](/ja/web/middleware/access-log)、[統一入口の Auth](/ja/web/auth/)。
