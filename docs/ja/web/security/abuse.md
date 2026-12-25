---
outline: deep
---

# 濫用防護

誰かがディレクトリをスキャンする、わざと置いた囮パスに触れる、短時間に大量の 404 を出す、偽の token でログアウトを繰り返し試す。これらは境界を探っていることが多いです。`@aomex/abuse` はストラテジーごとに数え、回数が満杯になったら IP を封じるか、コールバックでアカウントを封じてもらいます。

[リクエスト制限](/ja/web/security/rate-limit) と補完関係です。制限が止めるのは急なリクエスト回数。濫用が止めるのは探りと、業務コードが能動的に報告する悪意ある振る舞いです。このページは HTTP だけを扱います。WebSocket 上のイベント用ハニーポットは [濫用防護（WebSocket）](/ja/websocket/abuse) を見てください。

カウントと封鎖状態は共有の [`Caching`](/ja/core/cache) に置きます。複数インスタンスで封鎖を共有するときは、組み合わせの根を Redis に変えます。封鎖は `ctx.request.ip` で誰かを認定するので、本番では [proxyIP](/ja/web/#proxyip) をきちんと設定する必要があります。そうしないと、サイト全体がリバースプロキシの IP だけを見ることがあります。本機のデバッグは `{ mode: 'detect' }` でよいです。スキャフォールドはたいてい `src/services/cache.service.ts` から `cache` をエクスポートしています。まだ無ければ先に [キャッシュ](/ja/core/cache) に沿って作ります。時間は `'1 hour'`、`'1 day'`、またはミリ秒数で書けます。[キャッシュ：時間 DurationInput](/ja/core/cache#時間-durationinput) を見てください。HTTP サービスがまだ起動していないときは、先に [Web アプリの入口](/ja/web/) を見てください。

## パッケージを入れる

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/abuse
```

キャッシュのパッケージがまだ無ければ：

```bash
pnpm add @aomex/cache
```

複数インスタンスで封鎖を共有するときに Redis アダプタを入れます。[キャッシュ](/ja/core/cache) を見てください。

## 先にサービスを作り、それから `.web()` を載せる

`new Abuse(...)` で得られるのはサービスです。上に `ipAbuse`、`blockIP` などのメソッドがありますが、そのまま `mount` には入れられません。HTTP 側ではさらに `abuse.web()` を呼び、ミドルウェアを得て `WebApp` の `mount` に載せ、`routers` の前に置きます。

業務コードでは同じ `abuse` インスタンスのメソッドを呼び続けます。`ctx` には現れないので、必要なときはサービスファイルから `import` します。

インスタンスは `src/services/abuse.service.ts` に置くのがおすすめです（無ければ新しく作ります）。`src/web.ts` は載せるだけにします。先に、いちばんよくある HTTP ストラテジーを 2 本設定します：

- `http-honeypot`：ハニーポットのパス。普通のユーザーは `/.env`、`/wp-admin` のようなアドレスに来ません。スキャンされたら IP ごとに数え、満杯で封鎖
- `http-error`：エラーステータスの累計。短時間に大量の 401 / 404 が出たときだけ封鎖

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({ // [!code focus:19]
  store: cache,
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env', '/wp-admin/**'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 month',
    },
    {
      strategy: 'http-error',
      statusCodes: [401, 404],
      limit: 30,
      window: '10 minutes',
      blockFor: '1 week',
    },
  ],
});
```

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { abuse } from '@/services/abuse.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:5]
    abuse.web(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`limit: 1` は、このハニーポットのストラテジーが 1 回ヒットしたら封鎖する、という意味です。起動後にアクセスします：

```bash
curl -i http://localhost:3000/.env
```

**403** が見えるはずです。同じクライアントでもともと存在する API にアクセスしても、やはり **403** のはずです。この IP はすでに封じられているからです。`http-error` は応答が終わったあとに数えます。上限に届いたその回は、もとの 401 / 404 を返し、次のリクエストから封鎖で 403 になります。

memory アダプタのデータはプロセスのメモリにあり、再起動で消えます。複数レプリカがそれぞれ memory なら、封鎖は本機だけで効きます。

`window`、`blockFor` は、その IP がこのストラテジーに初めてヒットした時点から数えます。窓が終わるとカウントはゼロになり、また積み直せます。

`.web()` は `routers` の前に載せ、ヘルスチェックのパスは後述の `bypass` で通す必要があります。そうしないと、ロードバランサの探活が 404 の累計に入り、探活 IP を封じてインスタンスが外されることがあります。

## store

カウントと封鎖状態をどこに置くか。必ず [`Caching`](/ja/core/cache) の 1 つです。

```typescript
export const abuse = new Abuse({
  store: cache, // [!code highlight]
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
});
```

`store` を渡し忘れると TypeScript がエラーにします。本番の複数レプリカなのに memory のままだと、「この台は 403、あの台はまだアクセスできる」が見えます。

## strategies

どんな濫用ルールがあるかを宣言します。複数を同時に設定できます。各本は `strategy` フィールドで種類を分けます。このページで使う HTTP 関連の種類：

| `strategy` | 誰が引き起こすか | 満杯のあと |
| --- | --- | --- |
| `http-honeypot` | `.web()` がリクエストパスで照合 | IP を封じる |
| `http-error` | `.web()` が応答ステータスで累計 | IP を封じる |
| `ip-abuse` | 業務で `ipAbuse` を呼ぶ | IP を封じる |
| `user-abuse` | 業務で `userAbuse` を呼ぶ | `onBanUser` だけ呼び、IP は自動では封じない |

`.web()` は WebSocket のストラテジーを走らせません。以降は種類ごとに書き方を教えます。

`strategies` は空配列でもよいです。このとき `.web()` は、IP がすでに手動で封じられているかは調べますが、ハニーポットやエラーコードの自動累計はしません。

## onBlockIP

IP がちょうど封じられたときに呼びます。ストラテジーが上限に届く、`ipAbuse` が満杯になる、または手動で `blockIP` する、はどれもこのコールバックに入ります。監査ログを出すのに向いています。渡さないとき、封鎖はいつもどおり効き、追加のログが無いだけです。

| 引数 | 意味 |
| --- | --- |
| `ip` | 封じられた IP |
| `reason` | HTTP 側でよくあるのは `'http-honeypot'`、`'http-error'`、`'ip-abuse'`、`'manual'` |
| `detail.count` / `detail.limit` | その時点のカウントと上限。手動の `blockIP` ではどちらも `1` |
| `detail.blockFor` | 封鎖時間。単位はミリ秒 |

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';
import { logger } from '@/services/logger.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'http-honeypot',
      paths: ['/.env'],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
  onBlockIP: async (ip, reason, detail) => { // [!code focus:3]
    logger.warn({ ip, reason, ...detail }, 'abuse.block');
  },
});
```

ハニーポットにアクセスして封じられたあと、ログに `abuse.block` が出るはずです。すでに封鎖中の IP にまた `blockIP` すると飛ばします。残り時間は更新せず、コールバックも再び呼びません。

## onBanUser

あるユーザーがある `user-abuse` ストラテジーで回数が満杯になったときに呼びます。パッケージ内ではユーザー庫は書きません。アカウントの封鎖、セッションの切断は、コールバックの中で自分で行います。

`strategies` に `user-abuse` が 1 本でもあるなら、`onBanUser` を渡す必要があります。さもなければインスタンス作成時に投げます。`user-abuse` が無いときは渡さなくてよいです。具体的な書き方は後述の「業務からの報告：アカウント単位」を見てください。

## ハニーポットのパス：http-honeypot

普通のユーザーが来ないパスをわざと置きます。リクエストが当たったら IP ごとに数え、満杯で封鎖します。`.web()` の中だけで効きます。

| フィールド | 必須 | 何をするか |
| --- | --- | --- |
| `strategy` | はい | 固定で `'http-honeypot'` と書く |
| `paths` | はい | ハニーポットのパス。空にはできない |
| `methods` | いいえ | これらの HTTP メソッドだけ数える。設定しなければメソッドは問わない |
| `limit` | はい | 窓内の累計上限。正の整数 |
| `window` | はい | カウント窓。正の時間 |
| `blockFor` | はい | 上限に達したあと IP をどれだけ封じるか。正の時間 |

```typescript
{
  strategy: 'http-honeypot',
  paths: ['/.env', '/.env*', '/.git/**', '/wp-*.php', /^\/admin\?.*dump=/], // [!code highlight]
  methods: ['GET'],
  limit: 1,
  window: '1 hour',
  blockFor: '1 day',
}
```

`paths` には正確な文字列、簡単な glob、または正規表現を書けます：

| 書き方 | マッチ範囲 |
| --- | --- |
| 正確な文字列（`*` が無い） | パス全体が完全一致。`'/.env'` は `'/.env.local'` にヒットしない |
| `*` | 一段の中の任意文字。`/` は跨がない。`'/wp-*.php'` は `/wp-login.php` にヒットし、`/wp/admin.php` にはヒットしない |
| `**` | 複数段を跨げる。`'/a/**/c'` は `/a/b/d/c` にヒットし、`/a/c` にはヒットしない |
| 末尾の `/**` | ディレクトリ自身と、任意の深さの子パス。`'/.git/**'` は `/.git`、`/.git/config` にヒットし、`/.github` は誤って止めない |
| 正規表現 | 「パス + クエリ文字列」で試す。例えば `/^\/admin\?.*dump=/` |

glob はパスだけを見、クエリ文字列は影響しません。クエリ文字列まで判定するときは正規表現を使います。波括弧は拡張構文ではなく、リテラルとしてマッチします。`paths` が空だと、インスタンス作成時に投げます。

GET だけ数えたいときは `methods: ['GET']` を足します。`methods` を設定しないと、ハニーポットのパスへの POST も数えます。

実在する業務パスをハニーポットに書く（例えば `'/admin'`）と、管理者が管理画面を開いただけで封じられます。`limit` に 0 や小数を書くと、作成時に投げます。

## エラーステータスで累計する：http-error

短時間に大量の 404 / 401 が出るのは、API をスキャンしているか、資格情報を総当たりしていることが多いです。同じストラテジー内の複数の `statusCodes` はまとめて累計します。`.web()` の中で、かつ応答が終わったあとだけ数えます。

| フィールド | 必須 | 何をするか |
| --- | --- | --- |
| `strategy` | はい | 固定で `'http-error'` と書く |
| `statusCodes` | はい | 数えるステータス。空にはできない |
| `paths` | いいえ | これらのパスだけ数える。書き方はハニーポットと同じ。設定しなければサイト全体のそのステータスを数える |
| `methods` | いいえ | これらのメソッドだけ数える。設定しなければ問わない |
| `limit` / `window` / `blockFor` | はい | ハニーポットと同じ |

```typescript
{
  strategy: 'http-error',
  statusCodes: [404], // [!code highlight]
  paths: ['/api/**'],
  methods: ['GET', 'POST'],
  limit: 50,
  window: '15 minutes',
  blockFor: '2 hours',
}
```

API のスキャンを止めるのに向いています。ログイン API の 401 も厳しく見たいなら、`paths: ['/auth/login']` 付きのストラテジーを別に書き、サイト全体の 404 と同じ `statusCodes` 配列に混ぜて足さないでください。

`limit` を一時的に `3` にし、存在しない `/api/...` アドレスを 3 つ連続でリクエストします。最初の 3 回はまだ 404、4 回目から同じ IP は **403** になるはずです。

サイト全体で 401 と 404 を同じ本に入れ、かつ `limit` が小さいと、ユーザーがパスワードを 1 回間違え、無効なリンクをいくつか開いただけで封じられることがあります。`statusCodes` を空配列にすると、作成時に投げます。

## 業務からの報告：偽 token の探り（ip-abuse）

ある API は成功でも失敗でも同じステータスを返します。例えばログアウト：token があっても無くても 204。このとき HTTP ステータスは助けにならず、業務で「今回は怪しい」と能動的に報告する必要があります。`ip-abuse` ストラテジーを使い、ルートで `abuse.ipAbuse` を呼びます。

`reason` はバケット名で、文字列で足ります。ストラテジーで宣言したものと一致する必要があります。設定していない `reason` を書くと、実行時に投げます。同じ `reason` にはストラテジーを 1 本だけ設定できます。

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'ip-abuse',
      reason: 'logout-miss',
      limit: 5,
      window: '1 hour',
      blockFor: '6 hours',
    },
  ],
});
```

```typescript
// src/routers/auth.router.ts
import { Router } from '@aomex/web';
import { abuse } from '@/services/abuse.service';

export const router = new Router();

router.post('/logout', {
  action: async (ctx) => {
    const token = ctx.request.headers['authorization'];
    const hit = await deleteLoginToken(token);
    if (!hit) { // [!code focus:3]
      await abuse.ipAbuse(ctx.request.ip, 'logout-miss');
    }
    ctx.send(204);
  },
});
```

上の `deleteLoginToken` は、プロジェクトで本当にログイン状態を消す関数に置き換えてください。同じ IP が連続 5 回「token が合わないのにログアウトへ進む」あと、6 回目のリクエストは封鎖で 403 になるはずです。報告したその回は、もとの 204 を返します。

`reason` が増えたら、TypeScript の `enum` でまとめ、魔法の文字列が散らばらないようにできます。ストラテジーと `ipAbuse` はどちらも列挙メンバーを渡します。設定していないメンバー、および適当に書いた `'logout-miss'` は型で止まります。

```typescript
enum IpAbuseReason {
  LogoutMiss = 'logout-miss',
  TokenProbe = 'token-probe',
}

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'ip-abuse',
      reason: IpAbuseReason.LogoutMiss,
      limit: 5,
      window: '1 hour',
      blockFor: '6 hours',
    },
  ],
});

await abuse.ipAbuse(ctx.request.ip, IpAbuseReason.LogoutMiss);
```

数値の列挙でもよいです。書く前に文字列へまとめるので、`1` と `'1'` は同じバケットに入ります。

## 業務からの報告：アカウント単位（user-abuse）

割引の連打、総当たりのあとの「このユーザーは怪しい」は、ユーザー単位で数えるべきです。`user-abuse` を使います。満杯のあとは `onBanUser` だけ呼び、庫の更新、ログイン状態の切断はあなたが行います。

| フィールド | 必須 | 何をするか |
| --- | --- | --- |
| `strategy` | はい | 固定で `'user-abuse'` と書く |
| `reason` | はい | `userAbuse` の第 2 引数に対応 |
| `limit` / `window` | はい | ほかのストラテジーと同じ |
| `banFor` | いいえ | どれだけ封じることを勧めるか。コールバック経由で渡す。パッケージ内ではアカウント封鎖は実行しない |

```typescript
// src/services/abuse.service.ts
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

export const abuse = new Abuse({
  store: cache,
  strategies: [
    {
      strategy: 'user-abuse',
      reason: 'order-probe',
      limit: 10,
      window: '1 day',
      banFor: '7 days',
    },
  ],
  onBanUser: async (id, reason, detail) => { // [!code focus:7]
    await banUserInDatabase({
      userId: Number(id),
      reason,
      bannedUntil: new Date(Date.now() + (detail.banFor ?? 0)),
    });
  },
});
```

`banUserInDatabase` は自分の書き込み関数に置き換えてください。`detail` には `count`、`limit`、それにミリ秒に換算した `banFor`（ストラテジーで設定していなければ `undefined`）があります。

業務ルートで報告します：

```typescript
await abuse.userAbuse(userId, 'order-probe');
```

`userId` は文字列でも数字でもよいです。同じユーザー、同じ `reason` は、窓の中で `onBanUser` を成功として引き起こせるのは 1 回だけです。コールバックが投げると、今回は封鎖成功とみなさず、窓の中でまた引き起こせるので、書き込みを再試行しやすくします。

`enum` を使うと、ストラテジー、`userAbuse`、`onBanUser` の `reason` は、宣言済みのメンバーにまとまります。

`user-abuse` を設定したのに `onBanUser` を忘れると、プロセスがサービスを作る時点で投げます。コールバックでログだけ出して庫を書かないと、ユーザーからは「封じられていない」ように見えます。`userAbuse` に設定していない `reason` を渡すと、実行時に投げます。

## `.web()` のオプション

`abuse.web()` は引数を渡さなくてもよいです。探活を通す、または既定の 403 を変えるときに、オブジェクトを渡します。

### bypass

`true` を返すと、このリクエストは封鎖の検査を飛ばし、ハニーポット / エラーコードの累計もしません。同期で返しても、Promise を返してもよいです。渡さないときは誰も飛ばしません。

```typescript
abuse.web({
  bypass: (ctx) => {
    return ctx.request.pathname === '/health'; // [!code highlight]
  },
});
```

この層を `src/web.ts` の `mount` に載せ直します。ある IP がすでに封じられたあとでも、`/health` へのアクセスは成功するはずです。ほかのパスへのアクセスはやはり 403 です。

ヘルスチェックを通さないと、探活 IP が 404 の累計で封じられます。`bypass` を広げすぎると、濫用防護は載せていないのと同じです。

### blockedError

IP がすでに封じられているときに投げるエラーで、ステータスと応答内容を変えるために使います。渡さないときは **403** を投げます。

制限と同じく、クライアントに「しばらくしてから再試行」として扱わせたいときは 429 に変えます。独自の JSON が必要なときは `HttpError` を渡します。

```typescript
import { HttpError } from '@aomex/web';

mount: [
  abuse.web({
    blockedError: new HttpError(429, 'blocked', { code: 'ABUSE_BLOCKED' }), // [!code highlight]
  }),
  routers('./src/routers'),
],
```

封じられた IP がまたアクセスすると、ステータスは 403 ではなく 429 になるはずです。サイト全体が [エラー形式](/ja/web/errors) を載せているなら、最終的な JSON の形はやはりその層が決めます。

## 手動の封鎖、解除、照会

運用がある IP を一時的に封じたいとき、ストラテジーが上限に届くのを待つ必要はありません。3 つのメソッドは同じ `abuse` インスタンスにあります：

| メソッド | 何をするか |
| --- | --- |
| `blockIP(ip, duration)` | 手動で封じる。まだ封じられていなければ書き込み、`onBlockIP` を引き起こす。すでに封じられていれば飛ばす |
| `unblockIP(ip)` | 封鎖を解除する |
| `isIPBlocked(ip)` | まだ封鎖中かを照会し、`true` / `false` を返す |

`duration` も `'1 day'` またはミリ秒数で、正である必要があります。

```typescript
await abuse.blockIP('203.0.113.8', '1 day');

const blocked = await abuse.isIPBlocked('203.0.113.8');
if (blocked) {
  await abuse.unblockIP('203.0.113.8');
}
```

管理画面のルートでこれらのメソッドを呼べます。手動で封じたあと、その IP が業務 API にアクセスすると 403 のはずです。`unblockIP` のあとは戻るはずです。すでに封じられている IP にまた `blockIP` しても、残り時間は更新されません。

```typescript
router.post('/admin/abuse/block', {
  action: async (ctx) => {
    await abuse.blockIP('203.0.113.8', '1 day'); // [!code highlight]
    const blocked = await abuse.isIPBlocked('203.0.113.8');
    ctx.send({ blocked });
  },
});
```

本番では管理画面のルートに管理者の認証を付けてください。[認証](/ja/web/auth/) を見てください。

濫用の封鎖は「掴んだらしばらく閉じる」寄りです。サイト全体のゆるい制限は、やはり [リクエスト制限](/ja/web/security/rate-limit) を見ます。両方同時に載せられます。制限は前段でスパイクを止め、濫用はストラテジーで累計してから封じます。本当の IP は [proxyIP](/ja/web/#proxyip) を見てください。
