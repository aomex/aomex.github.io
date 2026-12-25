# ミドルウェア

HTTP リクエストが入ってきても、すぐに業務関数へ入るとは限りません。先に requestId を記録したい、クロスオリジンをしたい、アクセスログを出したい、業務が終わってから処理時間を書きたい。こうした「リクエストが入ったときに仕事をし、後ろの処理が終わったら後始末できる」一段の関数を**ミドルウェア**と呼びます。

aomex では、ミドルウェアは関数です。引数は今のリクエストの `ctx` と `next` です。`next` は「後ろのミドルウェアとルートへ渡す」ことを意味します。呼ばないとリクエストは下へ進みません。呼ぶ前後に自分の処理を書けます。後ろの業務は、あなたが `ctx` に載せたフィールド、例えば `ctx.requestId` を読めます。

すでに動く [Web アプリ](/ja/web/) があり、入口は `src/web.ts`、ルートが少なくとも 1 本あります。例えば [API ルート](/ja/web/router) の `/users`。スキャフォールドのプロジェクトはすでに `@aomex/common` に依存しています。手で組み立てたなら、プロジェクトのルートで実行します：

```bash
pnpm add @aomex/common
```

Console のコマンド上のミドルウェアも書き方は同じで、舞台が [Console アプリ](/ja/console/) に変わるだけです。このページは Web で手順を通します。

## 先に requestId 付きのミドルウェアを書く

プロジェクトに `src/middleware/request-id.md.ts` を新しく作ります（スキャフォールドはミドルウェアを `src/middleware/` に置き、ファイル名は `.md.ts` で終わります）。`middleware.mixin` は「ある種類のアプリに縛らない」という意味で、Web も Console も載せられます。ジェネリックで `ctx` に足すフィールドを宣言します：

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{ // [!code focus:6]
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

`crypto.randomUUID()` は Node に付属しているので、別パッケージは不要です。リクエストのたびに新しい id が得られます。

後ろのミドルウェアと業務は、`await next()` があって初めて動きます。認証に失敗して打ち切りたいときは `next` を呼ばなくてよいですが、うっかり抜けないでください。必ず **`await next()`** です。`await` を書かないと、後ろの非同期エラーが誰も拾わない Promise になりやすく、リクエストの様子が調べにくくなります。

実行時だけ `ctx` に代入し、`middleware.mixin<{ ... }>` のジェネリックを書かないと、プログラムはまだ動くかもしれませんが、TypeScript は `ctx.requestId` が無いとみなし、エディタも補完しません。フィールド名を変えるときに漏れやすくなります。

## アプリ全体に載せる

`src/web.ts` を開きます。`mount` は配列の順でミドルウェアとルートを載せることです。配列の前にあるほど先にリクエストを受け、`await next()` の前後で後ろのルート全体を包めます。CORS、サイト全体の requestId、アクセスログのような「毎リクエスト必要な」ことは、`WebApp` の `mount` に置きます。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

グローバルの `mount` でミドルウェアが `ctx` にフィールドを載せたら、[アプリの入口](/ja/web/) のやり方で型推論を一度行い、業務側で安定して補完できるようにします：

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

そのあとルートの action でこのフィールドを読みます。`src/routers` の任意の GET を開きます。例えば：

```typescript
// src/routers/user.router.ts（抜粋）
import { logger } from '@/services/logger.service';

router.get('/users', { // [!code focus:6]
  action: async (ctx) => {
    logger.info(`リクエスト ${ctx.requestId}`);
    ctx.send({ ok: true });
  },
});
```

アプリを起動し、`/users` をリクエストします。`src/web.ts` を動かしている端末に、UUID 付きのログが出るはずです。もう一度リクエストすると、UUID は新しいものに変わるはずです。`ctx.requestId` が型エラーなら、戻って確認します。ミドルウェアが `mount` に載っているか、上の `declare module` を書いたか。

複数のミドルウェアがそれぞれ宣言したフィールドは、同じ `ctx` にまとまります。順番はやはり重要です。後ろのミドルウェアだけが、前が載せたフィールドを読めます。`withRequestId` を `routers` の**後ろ**に書くと、ルートが動く時点ではまだこのフィールドがありません。

`WebApp.mount` には既製の能力も載せられます。例えば [CORS](/ja/web/middleware/cors)、[アクセスログ](/ja/web/middleware/access-log)。これらもミドルウェアで、自分で関数を書く必要が無いだけです。

## 一群の URL で共有する：`Router.mount`

`/admin` 配下の API がすべて先にログイン必須なら、各ルートに認証を繰り返し載せる必要はなく、サイト全体の公開 API までログインを通す必要もありません。この `Router` に `prefix` と `mount` を付け、**このファイル**が登録するパスだけに効かせます。

以下では、[認証](/ja/web/auth/) に沿って `auth` インスタンスを作り、`@/middleware/auth.md` からエクスポート済みだとします（パスはプロジェクトに合わせます）：

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({ // [!code focus:4]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ users: 0 });
  },
});
```

token 無しで `GET /admin/stats` をリクエストすると、401 になるはずです。正当な token を付けると action に入るはずです。同じプロジェクトの公開 API は、認証 `mount` の無い**別の** Router に置き、同じ Router で認証チェーンに skip を並べないでください。

`prefix` はこのファイルの各パスの前に付くので、上のフルパスは `/admin/stats` です。

## 1 本のルートだけに効かせる

1 本のルートの `mount` は、その action の前だけ実行します。向いているのは、この 1 本だけ body / query を検証する、この 1 本だけより厳しい権限が要る、または公開 API と同じ Router に書いた例外です。

日常の検証は既製の `query()` / `body()` を優先し、あちこちでミドルウェアを手書きする必要はありません。`body()` の詳しい説明は [リクエストボディ](/ja/web/body) を見てください。

```typescript
// src/routers/auth.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/login', { // [!code focus:11]
  mount: [
    body({
      email: rule.email(),
      password: rule.string(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ token: 'demo-token', email: ctx.body.email });
  },
});
```

誤った JSON で送ると 422 になり、action には入れないはずです。フィールドが正しければ、action の `ctx.body.email` はすでに文字列です。ルートの `mount` を書き忘れ、action で `ctx.body` だけ読むと、型も実行時も合いません。

3 層は同時に存在できます。先に `WebApp.mount`、次にこの Router の `mount`、次にこの 1 本のルートの `mount`、最後が `action` です。どの層でも `await next()` を忘れると、後ろの層は動きません。

## skip である種のリクエストを迂回する

ヘルスチェックは認証を通したくない、テスト環境ではアクセスログを切りたい、というとき、`mount` を丸ごと複製する必要はありません。**すでに作ったミドルウェア**にチェーンで `.skip(...)` を呼びます。条件が真のとき、このミドルウェア自身の処理は動かず、リクエストは後ろへ渡ります。

関数を渡して（リクエストごとに計算）も、`true` / `false` を直接渡して（起動時に決められる）もよいです。

```typescript
// src/web.ts（抜粋）
import { httpAccessLog } from '@aomex/access-log';
import { auth } from '@/middleware/auth.md';

const authMaybe = auth.authenticate('bearer').skip((ctx) => { // [!code focus:6]
  return ctx.request.pathname === '/health';
});

const accessLogMaybe = httpAccessLog().skip(process.env['NODE_ENV'] === 'test');

mount: [
  accessLogMaybe,
  authMaybe,
  routers('./src/routers'),
],
```

`/health` をリクエストすると、上の `authMaybe` は認証を飛ばします。`NODE_ENV` が `test` のとき、アクセスログは層ごと書きません。ある層を一時的に無効にするなら `.skip(true)` とも書け、`mount` から外すのに近い効果ですが、コードは残るので戻しやすいです。

`.skip()` は**型を変えません**。認証を飛ばしたあとでも、`ctx.auth` は型の上では「すでにログイン済み」に見えます。action で未ログインの分岐は自分で扱います。公開 API が多いときは、認証を載せない Router を分けた方が、認証チェーンに `skip` を並べるより漏れにくいです。

`skip` の関数で `return` を忘れると、条件はいつも空で、ミドルウェアはいつもどおり動き、ヘルスチェックは 401 になることがあります。

## 上流がすでに載せたと仮定する：`dependsOn`

あるミドルウェアは自分ではログインを担当しませんが、関数の中で `ctx.userId` を読みます。`userId` は**別の**ミドルウェアが載せたものです。エディタにこれらのフィールドを補完させたいが、このミドルウェアで上流をもう一度実行したくない。そのときは `middleware.dependsOn(上流)` を使います。

`dependsOn` は**型だけ**に効きます。実行時に、渡したミドルウェアを**呼びません**。本当に上流を動かすのは、やはり `mount` 配列で前に置くことです。

先に `userId` を書く上流を用意します（例ではリクエストヘッダで模擬します。実際のプロジェクトでは認証結果に置き換えてください）：

```typescript
// src/middleware/with-user.md.ts
import { middleware } from '@aomex/common';

export const withUser = middleware.mixin<{ userId: number }>(async (ctx, next) => {
  ctx.userId = Number(ctx.request.headers['x-user-id']);
  await next();
});
```

続けてそれに依存するミドルウェアを書きます：

```typescript
// src/middleware/load-profile.md.ts
import { middleware } from '@aomex/common';
import { withUser } from '@/middleware/with-user.md';

export const loadProfile = middleware // [!code focus:7]
  .dependsOn(withUser)
  .mixin(async (ctx, next) => {
    const userId = ctx.userId;
    ctx.send({ userId, name: 'Ada' });
    await next();
  });
```

`loadProfile` の関数では、補完に `ctx.userId` が見えるはずです。載せるときは上流を前に置いたままにします。そうしないと実行時は `ctx.userId` が空なのに、型は有ると思い込みます：

```typescript
router.get('/me', {
  mount: [withUser, loadProfile], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

リクエスト時に `x-user-id: 1` を付けます。`loadProfile` がすでに `ctx.send` していると、後ろの action はあなたが望むようにもう一度送らないことがあります。この demo は型と順番を示すためだけです。実際の業務では、ミドルウェアがデータを用意し、action が最終応答を担当する方がはっきりします。

`dependsOn` にはファクトリ関数、または Promise を返すファクトリも渡せます。ファクトリも実行時に上流を載せるために**呼ばれず**、TypeScript に「上流はどんな形か」を伝えるだけです。チェーンで何回も書け、フィールドは重なります：

```typescript
middleware
  .dependsOn(() => {
    return withUser;
  })
  .dependsOn(async () => {
    return withRequestId;
  })
  .mixin(async (ctx, next) => {
    await next();
  });
```

`Middleware.Infer<typeof loadProfile>` は `dependsOn` で借りたフィールドを**含みません**。外から見ると、このミドルウェアは「自分では `ctx` にフィールドを足していない」ままです。借りた型が効くのは、このミドルウェアの関数を書くときと、直後の一回の `.skip((ctx) => { ... })` で見える `ctx` だけです。`skip` をもう一段チェーンすると、借りたフィールドはもう付きません。

上流を載せずに `dependsOn` だけ書くと、コンパイルは通り、実行時にフィールドを読むと `undefined` です。先に `mount` の順番を確認し、それから型を調べます。

日常は既製の query、body、cors、各種 auth を優先します。実行時に仕事をし、OpenAPI や CLI のヘルプを生成するときにも契約を変えるなら、[カスタムミドルウェア](/ja/advanced/middleware) を見てください。検証失敗時の 422 の文言は [リクエストボディ](/ja/web/body)、[クエリ文字列](/ja/web/query) を見てください。
