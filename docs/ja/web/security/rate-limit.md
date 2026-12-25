---
outline: deep
---

# リクエスト制限

誰かがスクリプトで同じ API を打ち尽くす、ログイン画面が短い時間に何度も叩かれる、というとき、このクライアントは短いあいだ最大 N 回まで、超えたら **429** を返したい、という場面です。`@aomex/rate-limit` は HTTP 上で識別子ごとに数え、窓の中で上限を超えたら拒否します。WebSocket の入站メッセージ制限は [リクエスト制限（WebSocket）](/ja/websocket/rate-limit) を見てください。

IP / 接続単位のサイト全体の制限は、本番では Nginx（例えば `limit_req`）を優先します。リクエストが Node に入る前に止まり、複数レプリカでも先に Redis を載せる必要はありません。アプリ内の `rateLimit()` が向いているのは、ユーザー / API Key などの業務キーで数える、ログインや SMS 送信のような 1 本のルートを締める、またはローカルにリバースプロキシが無いときにしばらく支える、といった場面です。

カウントは必須の [`Caching`](/ja/core/cache) に置きます。ローカルは memory。複数レプリカでは Redis を載せた同じ `Caching` を共有する必要があります。そうしないと各プロセスが別々に数え、総上限はだいたい `limit × インスタンス数` になります。スキャフォールドはたいてい `src/services/cache.service.ts` から `cache` をエクスポートしています。まだ無ければ先に [キャッシュ](/ja/core/cache) に沿って作ります。制限とログインセッションは同じインスタンスを渡します。

制限は既定で `ctx.request.ip` ごとにバケットを分けます。この IP がどこから来るかは、[Web アプリの入口](/ja/web/#proxyip) の `proxyIP` 次第です。本機のデバッグは `{ mode: 'detect' }` でよいです。公開本番は `specify` に変え、自前のリバースプロキシが書いたヘッダだけを信じます。そうしないとクライアントが IP を偽造できます。HTTP サービスがまだ起動していないときは、先に [Web アプリの入口](/ja/web/) を見てください。

## パッケージを入れる

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/rate-limit
```

制限はキャッシュのパッケージにも依存します。プロジェクトにまだ無ければ：

```bash
pnpm add @aomex/cache
```

複数インスタンスでカウントを共有するときに Redis アダプタを入れます。[キャッシュ](/ja/core/cache) を見てください。HTTP の入口は `import { rateLimit } from '@aomex/rate-limit'` です。

## サイト全体の制限を載せる

エッジがすでに IP で制限しているなら、アプリでもう一段きついサイト全体の `rateLimit()` を載せる必要はありません。業務キーで数えたいとき、またはローカルで直結するときは、`rateLimit()` を `src/web.ts` の `mount` に入れ、`routers` の前に置きます。窓の中で上限を超えたら直接 429 になり、各 action で自分で回数を数える必要はありません。

`store` は必須です。組み合わせの根のあの `Caching` を渡します：

```typescript
// src/web.ts
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:8]
    rateLimit({
      store: cache,
      limit: 100,
      window: '1 minute',
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`window` はカウント窓で、ミリ秒数、または `'1 minute'`、`'30s'`、`'1 hour'` のような読みやすい時間を書けます。単位は [キャッシュ：時間 DurationInput](/ja/core/cache#時間-durationinput) を見てください。`limit` は、この窓の中で同じ識別子に許す回数です。

何も設定しないとき：IP ごと、1 時間に 2500 回。ローカルで調べるときは、上のように「1 分に 100 回」へ先に締めるのがおすすめです。上限に届きやすく、自分を長くロックしすぎません。

起動後、同じ API を連続してリクエストします：

```bash
curl -i http://localhost:3000/
```

上限を超えていないとき、応答ヘッダに次が見えます：

| 応答ヘッダ | 意味 |
| --- | --- |
| `X-RateLimit-Limit` | 窓の中で許す総回数。設定した `limit` と同じ |
| `X-RateLimit-Remaining` | 今回のあと、あと何回残るか |
| `X-RateLimit-Reset` | 窓がリセットされる時刻。単位は UTC 秒（ミリ秒ではない） |

`limit` を一時的に `2` にし、同じ IP で 3 回目を打つと、**429** が見え、さらに `Retry-After`（待つことを勧める秒数）が付くはずです。窓が終わったあとにもう一度リクエストすると、また通ります。memory アダプタのデータはプロセスのメモリにあり、再起動で消えます。

複数レプリカがそれぞれ memory のままなら、別プロセスに当たったリクエストは別々に数えられ、制限が効いていないように見えます。本番では Redis を共有する同じ `Caching` に変えてください。

## store

リクエストのカウントをどこに置くか。必ず [`Caching`](/ja/core/cache) のインスタンスです。組み合わせの根から、すでに作った `cache` を import し、制限のここでまた `new Caching(...)` しないでください。

```typescript
rateLimit({
  store: cache, // [!code highlight]
  limit: 100,
  window: '1 minute',
});
```

`store` を渡し忘れると TypeScript がエラーにします。各プラグインが自分で memory を `new` すると、ログインセッションと制限が合わず、複数プロセスでもカウントを共有できません。

## window

カウント窓の長さ。窓が終わると、同じ識別子の回数は数え直します。既定は `'1 hour'`。

ログインの連打防止は `'1 minute'` や `'15 minutes'` にできます。サイト全体のゆるい制限は時間単位のままでよいです。短すぎると、普通のユーザーが数回再読み込みしただけで 429。長すぎると、誤って止めたあと長く待つことになります。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute', // [!code highlight]
});
```

ミリ秒でも書けます：`window: 60_000`。不正な時間（例えば負の数、単位の無い文字列）はミドルウェア作成時に投げ、アプリは起動しません。

## limit

1 つの窓の中で、同じ `id` が最大何回リクエストできるか。既定は `2500`。

サイト全体はやや緩くてよいです。ログイン、SMS 送信のようなホットなルートははっきり締めるべきです。後述の「1 本のルートだけ制限する」を見てください。

```typescript
rateLimit({
  store: cache,
  window: '1 minute',
  limit: 10, // [!code highlight]
});
```

最初の成功リクエストのあと、`X-RateLimit-Remaining` は `9` のはずです（`limit` が 10 なら）。`limit` を死活監視の頻度より低くすると、探活も 429 になります。

## id

「誰を単位に数えるか」を決めます。文字列を返し、同じ文字列は同じバケットを共有します。`false` を返すと、このリクエストは数えず、制限もしません。渡さないときは `ctx.request.ip` を使います。`id` は同期で返す必要があり、`async` にはできません。

ログイン後の API は、ユーザー ID や API Key でバケットを分ける方が向いています。NAT の後ろではビル全体が同じ出口 IP を共有し、IP だけで制限すると誤って止めやすいです。ヘルスチェックは `false` を返して飛ばせます。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => { // [!code focus:10]
    if (ctx.request.pathname === '/health') {
      return false;
    }
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string' && key.length > 0) {
      return key;
    }
    return ctx.request.ip;
  },
});
```

このとき `/health` を連続してリクエストしても 429 は出ないはずです。違う `x-api-key` を付けたリクエストは、別々に数えるはずです。

認証がすでに走っていれば、ログイン身分でバケットを分けることもできますが、`rateLimit` を認証の後ろに載せる必要があります。そうしないと `ctx.auth` はまだ空です。よりよくあるやり方は、サイト全体は IP のまま、ホットなルートだけユーザー単位で締めることです。API Key の場面は [API Key ストラテジー](/ja/web/auth/auth-api-key-strategy) も対照できます。

`id` を固定文字列にする（例えばいつも `'all'` を返す）と、サイト全体の人が同じバケットを共有し、一人が API を連打するとサイト全体が 429 になります。空文字を返すと、無関係なリクエストが一緒に数えられます。

## headers

上限を応答ヘッダに書くか、3 つのヘッダをそれぞれ何と呼ぶか。渡さない、または `{}` を渡すとヘッダを書き、名前は `X-RateLimit-Remaining`、`X-RateLimit-Reset`、`X-RateLimit-Limit` です。

上限の詳細をクライアントに見せたくないときは `false` を渡します。ゲートウェイやフロントが別のヘッダ名を約束しているときは、オブジェクトで改名します。

応答ヘッダを切る：

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: '1 minute',
  headers: false, // [!code highlight]
});
```

切ったあと、成功応答に `X-RateLimit-*` はもう出ないはずです。上限超過時はやはり 429 で、`Retry-After` は付き、クライアントが待ちやすくします。

独自のヘッダ名に変える：

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: '1 minute',
  headers: {
    remaining: 'X-Quota-Remaining', // [!code highlight]
    reset: 'X-Quota-Reset',
    total: 'X-Quota-Limit',
  },
});
```

オブジェクトのあるフィールドを書かなければ、そのフィールドの既定ヘッダ名を使い続けます。改名したあと、フロントや監視は新しい名前を読むよう変えないと、制限が効いていないと思い込みます。

## errorMessage

上限超過で 429 を返すときの、応答本文の説明文。渡さないときは HTTP の標準文言で、だいたい `Too Many Requests` です。

429 の本文をユーザー向けにもっと具体的にしたいときに書きます。サイト全体がすでに [エラー形式](/ja/web/errors) を載せているなら、最終的な JSON の形はやはりその層が決めます。

```typescript
rateLimit({
  store: cache,
  limit: 10,
  window: '1 minute',
  errorMessage: 'リクエストが多すぎます。しばらくしてから再試行してください', // [!code highlight]
});
```

上限を超えたあとまた `curl -i` すると、429 の本文にこの文が見えるはずです（独自のエラーエンベロープを載せていないとき）。

## allowList

ホワイトリスト。関数が `true` を返すと、このリクエストは頻度制限をしません。同期で返しても、Promise を返してもよいです。渡さないときは誰もホワイトリストにいません。

社内の探活、本機デバッグの IP、エッジですでに制限済みのヘルスチェックを入れるのに向いています。`id` が `false` を返すのと効果は近いですが、`allowList` は IP / 網段ごと通すのに向いています。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  allowList: (ctx) => {
    return ctx.request.ip === '127.0.0.1'; // [!code highlight]
  },
});
```

本機から `127.0.0.1` でアクセスするとき、連続リクエストは 429 にならないはずです。名簿に無い IP に変える（または判定を変える）と、また制限されるはずです。

ホワイトリストを「すべてのリクエストが `true`」にすると、制限は載せていないのと同じです。本番でオフィス網を丸ごとホワイトリストに入れる前に、これらの IP が偽造されないことを確認します。`proxyIP` を間違えると、ホワイトリストが別人に効きます。

## denyList

ブラックリスト。関数が `true` を返すと、直接 **403** になり、カウント窓は通りません。同期で返しても、Promise を返してもよいです。渡さないときは誰も直接拒否しません。

すでに止めると決めた IP、または明らかなスキャン用の探りに使います。ブラックリストは「来てはいけない」。制限は窓の中の回数を使い切ったので 429 を返す、という意味です。

```typescript
rateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  denyList: (ctx) => {
    return ctx.request.ip === '203.0.113.9'; // [!code highlight]
  },
});
```

名簿に入れた IP でアクセスする（またはテストで判定を `true` にする）と、429 ではなく **403** が見えるはずです。本文の既定は `denied` です。

検査の順番は、先にブラックリスト、次に `id` / ホワイトリスト、最後にカウントです。同じリクエストがブラックリストにもホワイトリストにもいるとき、ブラックリストが優先です。

普通の上限超過も `denyList` に書くと、ユーザーには 403 が見え、クライアントは「権限が無い」として扱い、「しばらくしてから再試行」としては扱いません。ブラックリストは `ctx.request.ip` に頼るので、`proxyIP` を間違えると別人を封じるか、封じられません。

## 1 本のルートだけ制限する

ログイン、確認コード送信のような API は、サイト全体の上限が緩すぎることが多いです。`rateLimit()` をそのルートの `mount` に載せ、`body()` と並べれば足ります。サイト全体がすでに緩めの制限を載せているなら、ルートでもっときつい一段を重ねられます。二段はそれぞれ自分の回数を数えます。

`src/routers/auth.router.ts` を開くか、新しく作ります：

```typescript
// src/routers/auth.router.ts
import { rateLimit } from '@aomex/rate-limit';
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { cache } from '@/services/cache.service';

export const router = new Router();

router.post('/login', {
  mount: [ // [!code focus:8]
    rateLimit({
      store: cache,
      limit: 10,
      window: '1 minute',
    }),
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`/login` を 1 分以内に 10 回より多く打つと、429 が見えるはずです。ほかのルートはこの段の `limit: 10` の影響を受けません（サイト全体にも制限を載せていない限り）。

パスワードの試行、上限に達したあとしばらく冷却するなら、アカウント単位で数える [試行回数の制限](/ja/web/security/attempt-limit) の方が向いています。HTTP の制限だけに頼らないでください。時間帯で業務枠を減らす（1 日に SMS を何通）のは [時間帯の業務枠](/ja/web/security/quota) を見てください。

## 本番の複数レプリカ

複数 Pod がそれぞれ memory のままだと、総枠は倍になります。組み合わせの根で Redis を載せた同じ [`Caching`](/ja/core/cache) を `store` に渡します。Session、濫用防護、確認コードと共有すれば足ります。

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { cache } from '@/services/cache.service';

rateLimit({ // [!code focus:12]
  store: cache,
  limit: 500,
  window: '1 hour',
  id: (ctx) => {
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string' && key.length > 0) {
      return key;
    }
    return ctx.request.ip;
  },
});
```

ローカルの組み合わせの根は memory アダプタで足ります。複数レプリカでは Redis に変えます。アダプタの変え方は [キャッシュ](/ja/core/cache) を見てください。

本番に Nginx があるとき：IP / 接続の制限はゲートウェイを優先します。アプリ層はログイン、SMS、Key 単位の枠に残します。ゲートウェイと同じ、きつすぎる IP 上限を重ねないでください。普通のユーザーが誤って止められやすいです。

ログインパスワードの総当たり冷却は [試行回数の制限](/ja/web/security/attempt-limit) を見てください。ハニーポットとエラーの累計は [濫用防護](/ja/web/security/abuse) を見てください。本当の IP は [proxyIP](/ja/web/#proxyip) を見てください。
