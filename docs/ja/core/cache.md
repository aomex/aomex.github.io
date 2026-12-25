---
outline: deep
---

# キャッシュ

ログイン後のセッション、認証コード、短時間の計算結果は、しばらく置いて期限切れで消えることが多いです。次のリクエストでまた DB を見なくて済みます。aomex は共有の `Caching` を1つ使います。データは手元メモリ、ローカルファイル、または [Redis](https://redis.io/docs/latest/)（複数台で共有するメモリデータベース）に置きます。業務コードと認証、乱用対策、OAuth などのプラグインは**同じインスタンス**を渡します（設定名はよく `store`）。

クラス名は `Caching` のままにし、`Cache` に変えないでください。TypeScript DOM / Web Cache API のグローバル `Cache` と衝突します。インスタンス変数は `cache` がおすすめです。プロジェクトをすでに [クイックインストール](/ja/starting/installation) で立ち上げているなら、スキャフォールドはたいてい `src/services/cache.service.ts` を書いてあります。サービスの登録は [サービス層](/ja/core/service) を見てください。

## パッケージを入れ、組み合わせ根のファイルを作る

プロジェクト根で実行します。`@aomex/cache` は memory / file アダプタを同梱しています。手元ではまず memory、依存ゼロです：

```bash
pnpm add @aomex/cache @aomex/common
```

`src/services/cache.service.ts` を**新規作成**します（スキャフォールドはたいてい既にある）。このファイルは `cache` と `remember` だけを export します。ログインセッションや業務キーの接頭辞は各 Service に書き、ここから `import { cache }` します：

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter()); // [!code highlight]
export const remember = createRemember(cache);
```

`get` / `set` / `delete` / `getAndDelete` / `singleFlight` などは文字列または `CacheKey` を受けます。`get<T>(key)` にジェネリクスを付けると、戻り値の型は `T | null` です。期限は `DurationInput` です。ミリ秒、または読める文字列（`'7 days'`、`'30m'`、`'1.5 hours'`）。後述します。

プラグイン側はこのインスタンスを直接渡します：

```typescript
import { Abuse } from '@aomex/abuse';
import { cache } from '@/services/cache.service';

new Abuse({ store: cache, strategies: [] });
```

OAuth とセッション戦略も `store: cache` を渡します。[OAuth2 クライアント](/ja/web/auth/oauth2-client)、[認証の入口 Auth](/ja/web/auth/) を見てください。

各プラグインでそれぞれ `new Caching(adapter)` しないでください。組み合わせ根で一度作り、共有します。複数の格納（手元 memory + 共有 Redis）のときは2つ目のインスタンスを作り、それぞれ `createRemember` します。

## まず一度、書き込みと読み出しを通す

`import { cache }` できる任意の Service か一時スクリプトで：

```typescript
import { cache } from '@/services/cache.service';

await cache.set('hello', { ok: true }, '1 minute');
const value = await cache.get<{ ok: boolean }>('hello');
const missing = await cache.get('not-exist', { ok: false });
const deleted = await cache.delete('hello');
```

- `set` が成功すると `true` を返します。第三引数を渡さないと期限なしで、自分で `delete` する必要があります。
- `get` がヒットしないときの既定は `null` です。第二引数はデフォルト値です。上の `missing` は `{ ok: false }` になります。
- `delete` は消せたら `true`、キーがもともとなければ `false` です。

`set` が格納できる型は、文字列、数字、真偽、オブジェクト、配列、`Map`、`Set`、`bigint`、`Date` です。読み出すと書き込み時の形に戻ります（たとえば `Date` はそのまま `Date`）。

## ログインセッション：発行、認証、ログアウト

ログインで token を発行したあと、「token → ユーザー情報」をキャッシュへ書き、認証で読み戻し、ログアウトで `delete` します。キー名にはバージョン付きの `CacheKey` 接頭辞を使います。リリースでセッション構造を変えるとき、一箇所を変えれば一括で無効にできます。これらのメソッドは User / Auth などの Service に置きます：

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';
import { cache } from '@/services/cache.service';

export default class UserService extends Service {
  protected readonly loginTokenKey = cache.key('login-token', 'v1'); // [!code highlight]

  async getLoginToken(token: string) {
    return cache.get<{ userId: number; role: number }>(
      this.loginTokenKey.key(token),
    );
  }

  async setLoginToken(
    token: string,
    session: { userId: number; role: number },
  ) {
    await cache.set(this.loginTokenKey.key(token), session, '7 days');
  }

  async deleteLoginToken(token: string) {
    return cache.delete(this.loginTokenKey.key(token));
  }
}
```

業務側（ログイン / 認証 / ログアウト）はルートの action で順番に呼びます。下では `user` がすでに見つかっている前提です：

```typescript
import { auth } from '@/auth';
import { services } from '@/services';

const token = auth.strategy('bearer').signature('sha256', user.id);
await services.user.setLoginToken(token, {
  userId: user.id,
  role: user.role,
});

const session = await services.user.getLoginToken(token);
if (!session) {
  return false;
}

await services.user.deleteLoginToken(token);
```

Bearer 戦略が token をどう発行するかは [Bearer 戦略](/ja/web/auth/auth-bearer-strategy) を見てください。

## アダプタを替える：データはどこに置くか

業務コードはたいてい、構築時に渡すアダプタだけを変え、読み書き API は変わりません。

### 手元 memory

上の組み合わせ根が使っているのが memory です。依存ゼロで、今のプロセスにだけ生き、再起動で空になります。ローカル開発と単体テストに向きます。Node プロセスを複数起こすと、互いの session は見えません。

### 共有 Redis

[Redis](https://redis.io/docs/latest/) はデータを独立したプロセスに置き、複数のアプリインスタンスが同じ session とレート制限カウントを共有できます。手元では Docker で一つ起こせます（イメージとポートは Redis のドキュメントに従う）：

```bash
docker run --rm -p 6379:6379 redis:7
```

それからアダプタを入れます。`ioredis` はパッケージと一緒に入り、構築引数は [ioredis の `RedisOptions`](https://github.com/redis/ioredis) です：

```bash
pnpm add @aomex/cache-redis-adapter
```

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

export const cache = new Caching(
  new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }), // [!code focus:2]
);
export const remember = createRemember(cache);
```

`getAndDelete` は Redis の `GETDEL` に揃えます。Redis **6.2 以上**が必要です。繋がらないと、初めての `get` / `set` が失敗します。host、port、手元の Redis が起きているかを確認してください。

### 単機ファイル

[SQLite](https://www.sqlite.org/docs.html) はプロセスに埋め込むローカルデータベースです。`@aomex/cache/file` はこれを使い、キャッシュを一つのファイルに書きます。再起動後も残ります。構築時にパスが必須です。`timeout` は書き込みロックを待つミリ秒で、既定は `5000`、複数プロセスが同じファイルを共有するときに大きくします：

```typescript
import { Caching } from '@aomex/cache';
import { CacheFileAdapter } from '@aomex/cache/file';

export const cache = new Caching(
  new CacheFileAdapter({
    filename: '.cache/app.sqlite', // [!code focus:2]
    timeout: 30_000,
  }),
);
```

`filename` に `':memory:'` を渡すとメモリ DB になり、プロセス終了で消えます。ディレクトリがなければアダプタが作ります。

## キーの組み立て：CacheKey

`cache.key(...)`（または静的な `CacheKey.key(...)`）が返すのは `CacheKey` です。断片は `:` で繋ぎ、続けて `.key` / `.keyHash` / `.toHash()` できます。`cache.get` / `set` などはこれを直接受けます。

```typescript
import { cache } from '@/services/cache.service';

cache.key('user', 1); // user:1
cache.key('user').key(1); // 同上
cache.key('user').keyHash(1); // user:<md5('1')>。接頭辞は読める
cache.key('user', 1).toHash(); // <md5('user:1')>
cache.keyHash('user', 1); // 同上。キー全体をハッシュ
```

`cache` インスタンスを通さないときは `CacheKey.key('user', 1)` / `CacheKey.keyHash('user', 1)` を使い、結果は同じです。

| 書き方 | 何が得られるか |
| --- | --- |
| `cache.key('a', 1)` | 読めるキー `a:1` |
| `prefix.key(id)` | 既存の `CacheKey` 接頭辞のあとにもう一段繋ぐ |
| `cache.key('a').keyHash(id)` | 接頭辞は残し、今回の引数だけハッシュする |
| `cache.key(...).toHash()` / `cache.keyHash(...)` | 全体を MD5。読める接頭辞なし |

断片が長すぎる、変な文字を含む、Redis に平文を出したくないときはハッシュを使います。日常の業務キーは読める接頭辞を残したほうが調査しやすいです。

対応する Service では `protected readonly` で業務接頭辞を集め、メソッドの中で `.key(token)` / `.key(id)` します。バージョン番号を接頭辞に書く（`v1` → `v2`）と、名前を衝突させずに古い session を捨てられます：

```typescript
protected readonly loginTokenKey = cache.key('login-token', 'v2');
```

## 時間 DurationInput

期限のために `60_000` を手書きする必要はありません。`set` / `setIfNotExists` / `setIfExists` / `expire`、および `@remember` の `duration` は次を受けます：

- **number**：ミリ秒
- **文字列**：数字 + 単位。空白は任意——`'30m'`、`'1 hour'`、`'7 days'`

よく使う単位：`ms` / `s`（`sec` / `second`）/ `m`（`min` / `minute`）/ `h`（`hr` / `hour`）/ `d`（`day`）/ `w`（`week`）/ `month` / `y`（`year`）。`month` は 30 日、`year` は 365 日です。`import { parseDuration } from '@aomex/common'` して、ほかの場所で読める時間をミリ秒に変えることもできます。

第二引数は任意の丸めです。既定の `false` は正確な値を保ち、`'ceil'` / `'floor'` / `'round'` はそれぞれ切り上げ、切り捨て、四捨五入で整数ミリ秒にします。原子的な期限やレート制限の窓のように正の整数だけ欲しいときは `'ceil'` を渡せば足ります。

```typescript
import { parseDuration } from '@aomex/common';
import { cache } from '@/services/cache.service';

await cache.set('session', { userId: 1 }, '7 days');
await cache.setIfNotExists('lock:job-1', '1', '30 seconds');
await cache.expire('session', '1 hour');

parseDuration('1.5ms'); // 1.5
parseDuration('1.5ms', 'ceil'); // 2
```

単位を間違えると（たとえば `'7天'`）、呼び出し時に例外になり、キーは変わりません。

## exists：あるかどうかだけ

あるキーがあるかどうかだけ知り、値を読み出してデコードしなくてよいときは `exists` を使います。`boolean` を返し、同じく文字列または `CacheKey` を受けます。

```typescript
import { cache } from '@/services/cache.service';

const loginTokenKey = cache.key('login-token', 'v1');
const key = loginTokenKey.key(token);
if (await cache.exists(key)) {
  // セッションはまだある。詳細を get するかはあとで決める
}
```

`get` がヒットしないときは `null` で、値を一度デシリアライズします。`exists` はこのキーがまだあるかだけを聞きます。占位マーカー、ロックがまだ握られているか、先に探ってから大きなオブジェクトを取るかに向きます。

先に `exists` してから `get` すると、二歩のあいだに誰かがキーを消したり書き換えたりできます。厳密なトランザクション条件には使わないでください。ロック取りや冪等は下の `setIfNotExists`、一回きりの消費は `getAndDelete` を見てください。

## getAndDelete：読んだら消す

一回きりのチケットには `getAndDelete` を使います。取り出しと削除を一度で行い、Redis の `GETDEL` に揃えます。並行で二経路が同時に呼ぶと、一方だけが値を得て、もう一方は `null`（または渡したデフォルト値）です。

よくある場面：OAuth の `state`、メール認証コード、短時間のダウンロード票——読んだら必ず無効にし、リプレイを防ぎます。

```typescript
import { cache } from '@/services/cache.service';

const ticket = await cache.getAndDelete<{ userId: number }>(
  cache.key('email-verify', code),
);
if (!ticket) {
  ctx.throw(400, '認証コードが無効か、すでに使われている');
}
```

任意の第二引数をデフォルト値にでき、ヒットしないときはそれを返します。例：`cache.getAndDelete(key, null)`。先に `get` してから `delete` すると、二歩のあいだに誰かが同じキーをもう一度読めます。

## setIfNotExists / setIfExists

`setIfNotExists`（Redis の `SET … NX` に揃える）は、キーが**存在しない**ときだけ書き、分散ロックや冪等の「一度だけ処理」に使います。TTL はタスクの最悪所要時間を覆う必要があります。でないとロック期限後に二つ目の worker に取られることがあります。成功すると `true`、キーがすでにあれば `false` です。

```typescript
import { cache } from '@/services/cache.service';

const lockKey = cache.key('job-lock', jobId);
const ok = await cache.setIfNotExists(lockKey, '1', '30 seconds');
if (!ok) {
  return;
}
```

`setIfExists`（`SET … XX` に揃える）は逆です。キーが**すでに存在する**ときだけ更新し、なければ `false` を返して新規作成しません——既存のセッション / 挑戦の更新に向き、すでに消えた、または期限切れのキーを生き返らせません。

```typescript
import { cache } from '@/services/cache.service';

const updated = await cache.setIfExists(sessionKey, nextPayload, '7 days');
if (!updated) {
  return;
}
```

旧名 `setNX` もまだ呼べます。新しいコードでは一律 `setIfNotExists` を使ってください。

## increment：カウントし、期限も付けられる

`increment` は認証コードの失敗回数や、固定窓のカウントに向きます。第二引数を渡さないと数字だけを変え、Redis の `INCR` と同じです。キーがなければまず `0` とみなしてから一足し、足したあとの数字を返します。

```typescript
import { cache } from '@/services/cache.service';

const n = await cache.increment(cache.key('page-hit', 'home'));
```

固定窓（初回失敗から 15 分）では、期限を同じ呼び出しに書きます。下の塊は、すでに `phone` を得たルート action に貼ります。`durationOnCreate` は足した結果が **1** のときだけ TTL を付け、そのあとの加算は数字だけを変え、既存の期限は動かしません。時間はミリ秒か `'15 minutes'` で書けます。**非負の整数ミリ秒**に収まる必要があり、小数ミリ秒や負数は加算前に失敗し、元の値は変わりません。`durationOnCreate` と `durationOnIncrement` は**同時に渡せません**。

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnCreate: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

失敗のたびに窓を後ろへずらす（スライディング窓）ときは `durationOnIncrement` を使います。加算のたびにこの期限を付け直し、加算と今回の期限は同じ呼び出しの中で終わります。

```typescript
import { cache } from '@/services/cache.service';

const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnIncrement: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

期限オプションを渡さないと、加算 / 減算は既存の TTL を残し、数字を変えたせいで期限が消えることはありません。

## decrement：一引く

窓が過ぎたあとカウントを減らす（たとえば毎日の枠が少しずつ戻る）ときは `decrement` を使います。期限オプションはなく、数字だけを変えます。キーがなければまず `0` とみなしてから一引き、負数になることがあります。

```typescript
import { cache } from '@/services/cache.service';

const quotaKey = cache.key('daily-quota', userId);
await cache.decrement(quotaKey);
```

## expire と ttl：期限を変え、残りを見る

あるキーはすでに書いてあり、あとどれだけ生きるかだけ変えたいときは `expire` を使います。キーがなければ `false` を返し、新規作成しません。

```typescript
import { cache } from '@/services/cache.service';

const ok = await cache.expire(cache.key('login-token', 'v1').key(token), '1 hour');
```

`ttl` は残りの生存時間を見ます。単位は**ミリ秒**です：

- キーがない：`-2`
- キーはあるが期限なし：`-1`
- 期限あり：残りミリ秒

```typescript
await cache.set('session', { userId: 1 }, '1 minute');
const left = await cache.ttl('session');
```

`increment` の窓の期限は `durationOnCreate` / `durationOnIncrement` に書いてください。加算のあとで `expire` を足す必要はありません。

## リスト：leftPush / rightPop

いくつかの記録をキューへ押し込む（新しいものが左）ときは `leftPush`、右からいちばん古い1件を出すときは `rightPop` です。キーはあるがリストではないと失敗します。`leftPush` に値を一つも渡さないと `false` を返します。

```typescript
import { cache } from '@/services/cache.service';

const feedKey = cache.key('user-feed', userId);
await cache.leftPush(feedKey, { id: 2, title: '二条目' });
await cache.leftPush(feedKey, { id: 3, title: '三条目' }, { id: 4, title: '四条目' });
const oldest = await cache.rightPop<{ id: number; title: string }>(feedKey);
```

空リストのとき `rightPop` は `null` です。

## deleteAll：今のアダプタ内のキーを全部消す

テストの後始末、または手元のキャッシュを全部捨てたいときは `deleteAll` を使います。Redis アダプタは今の DB を消します（`keyPrefix` を配していれば、その接頭辞のキーだけ）。本番では慎重に。session やレート制限カウントもまとめて消えます。

```typescript
import { cache } from '@/services/cache.service';

await cache.deleteAll();
```

## atomic：複数キーを一度に提出する

`cache.atomic(flow, keys, argv?)` は一度の往復で一連の手順を走らせます。全体が成功したときだけ提出し、途中で例外になると今回の書き込みは無効になります。memory / file / Redis アダプタはどれも対応します。読み書きするのは格納内の**生の文字列**です（`increment` と同じ）。`get` / `set` の JSON 符号化は通りません——数字は自分で `String` / `Number` してください。

先に `defineAtomicFlow` でキー名、引数名、手順を宣言します。実行時の `keys` / `argv` は、宣言した名前をすべて持たなければなりません。引数の数字は十進で文字列になります。

一度きりのロック取り（キーがなければ書き、期限も付ける）：

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const takeLock = defineAtomicFlow({
  keys: ['lock'],
  argv: ['owner', 'ttlMs'],
  steps: (step) => {
    return [
      step.setNx('lock', step.argv('owner'), step.num(step.argv('ttlMs')), 'ok'), // [!code focus:2]
      step.return({ ok: step.ref('ok') }),
    ];
  },
});

const raw = await cache.atomic(
  takeLock,
  { lock: cache.key('job-lock', jobId) },
  { owner: workerId, ttlMs: 30_000 },
);
const { ok } = JSON.parse(raw) as { ok: boolean };
if (!ok) {
  return;
}
```

`step.return` は文字列か、オブジェクト（フレームワークが JSON 文字列にシリアライズ）を出さなければなりません。上ではオブジェクトを使うので、業務側でさらに `JSON.parse` します。

同じキーに複数フィールド（カウント、チケット）を置くときはハッシュ手順を使います。`hSet` はそのキーがなければハッシュを作り、既存キーの TTL は変わりません。`hGet` / `hGetDel` はフィールドがなければ `null` で、キーを勝手に作りません。`hGetDel` はそのフィールドを取って消し、最後のフィールドを消すとキー全体が消えます。キーがすでに普通の文字列なのにハッシュの読み書きをすると、型エラーになり一連が失敗します。

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const writeField = defineAtomicFlow({
  keys: ['slot'],
  argv: ['field', 'value'],
  steps: (step) => {
    return [
      step.hSet('slot', step.argv('field'), step.argv('value')), // [!code focus:3]
      step.hGet('slot', step.argv('field'), 'got'),
      step.return({ got: step.ref('got') }),
    ];
  },
});

await cache.atomic(
  writeField,
  { slot: cache.key('quota', userId) },
  { field: 'count', value: '1' },
);
```

レート制限のスライディング窓ではよく順序付き集合を使います。先に窓の外のメンバーを捨て、今のリクエストを書き、残りが何条かを数えます。窓の左端は `step.sub` で、現在時刻から窓のミリ秒を引きます。

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const hitWindow = defineAtomicFlow({
  keys: ['hits'],
  argv: ['now', 'windowMs', 'member'],
  steps: (step) => {
    return [
      step.zRemRangeByScore( // [!code focus:9]
        'hits',
        0,
        step.sub(step.num(step.argv('now')), step.num(step.argv('windowMs'))),
        'dropped',
      ),
      step.zAdd('hits', step.num(step.argv('now')), step.argv('member'), 'added'),
      step.zCard('hits', 'count'),
      step.return({ count: step.ref('count') }),
    ];
  },
});
```

キーがなければ書くのは上の `setNx` です。キーが**すでに存在する**ときだけ更新し、期限切れキーを生き返らせないのは `setXx` です。今の値を読むのは `get`、直接上書きは `set`（第三引数はミリ秒の期限で、既存の TTL を覆います）：

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const refreshIfPresent = defineAtomicFlow({
  keys: ['session'],
  argv: ['payload'],
  steps: (step) => {
    return [
      step.get('session', 'before'), // [!code focus:3]
      step.setXx('session', step.argv('payload'), 60_000, 'ok'),
      step.return({ before: step.ref('before'), ok: step.ref('ok') }),
    ];
  },
});

await cache.atomic(
  refreshIfPresent,
  { session: cache.key('login-token', token) },
  { payload: '{"userId":1}' },
);
```

キーの有無に関係なく上書きするときは、上の `setXx` を `step.set('session', step.argv('payload'), 60_000)` に替えます。第三引数はミリ秒のままで、既存の TTL を覆います。

取り出して消すのは `getDel`、キーを消すのは `del` です。カウントの加減は `incr` / `decr`、残りミリ秒は `pttl`（なければ `-2`、期限なしは `-1`）、期限の付け直しは `pexpire` です。数値の加減はそれぞれ `step.add` / `step.sub` です（スライディング窓の例ですでに `sub` を使っています）：

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const bumpAndReadTtl = defineAtomicFlow({
  keys: ['count'],
  steps: (step) => {
    return [
      step.incr('count', 'n'), // [!code focus:4]
      step.pexpire('count', 60_000, 'expired'),
      step.pttl('count', 'left'),
      step.return({ n: step.ref('n'), left: step.ref('left') }),
    ];
  },
});
```

今の値が期待と等しいときだけ変え、消す（楽観ロック）のは `compareAndSet` / `compareAndDel` です。比較するのは正規化した文字列です。`null` は存在しないキーだけに一致し、数字の `1` は `"1"` だけに一致します。

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const swapOwner = defineAtomicFlow({
  keys: ['lock'],
  argv: ['expect', 'next'],
  steps: (step) => {
    return [
      step.compareAndSet('lock', step.argv('expect'), step.argv('next'), 30_000, 'ok'), // [!code focus:2]
      step.return({ ok: step.ref('ok') }),
    ];
  },
});
```

期待と等しいときだけ消すのは `compareAndDel` です。キー全体を取り出して消すのは `getDel`、一引くのは `decr` です：

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const releaseLock = defineAtomicFlow({
  keys: ['lock', 'ticket', 'quota'],
  argv: ['expect'],
  steps: (step) => {
    return [
      step.compareAndDel('lock', step.argv('expect'), 'released'), // [!code focus:4]
      step.getDel('ticket', 'taken'),
      step.decr('quota', 'left'),
      step.return({ released: step.ref('released'), taken: step.ref('taken') }),
    ];
  },
});
```

ハッシュフィールドを取るのは `hGetDel` です。順序付き集合から順位でいちばん古いメンバーを捨てるのは `zRemRangeByRank`、`zRange` は区間の**最初の** member だけを取り（空なら `null`）、リスト全体は返しません：

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const takeHashAndTrim = defineAtomicFlow({
  keys: ['slot', 'hits'],
  argv: ['field'],
  steps: (step) => {
    return [
      step.hGetDel('slot', step.argv('field'), 'taken'), // [!code focus:4]
      step.zRemRangeByRank('hits', 0, 0, 'trimmed'),
      step.zRange('hits', 0, 0, 'first'),
      step.return({ taken: step.ref('taken'), first: step.ref('first') }),
    ];
  },
});
```

条件分岐は `when` です。第二段は成立したときだけ走る手順、任意の第三段は成立しないときに走る手順です。局所変数は `assign` です。比較にはほかに `ne` / `gt` / `lt` / `gte` / `lte` / `and` / `or` があります。リテラルは `step.lit` を使えます。

```typescript
import { defineAtomicFlow } from '@aomex/cache';

const firstHit = defineAtomicFlow({
  keys: ['count'],
  steps: (step) => {
    return [
      step.incr('count', 'n'),
      step.assign('one', step.lit(1)),
      step.when( // [!code focus:5]
        step.eq(step.ref('n'), step.ref('one')),
        [step.return({ first: true })],
        [step.return({ first: false })],
      ),
    ];
  },
});
```

キー全体を消すのは `step.del('tmp')` です。フローに `argv` がなければ、`cache.atomic` は `flow` と `keys` だけ渡せば足ります。`keys` / `argv` で宣言済みの名前を一つでも欠くと、呼び出しはすぐ例外になります。

業務では、すでに包んである [リクエストレート制限](/ja/web/security/rate-limit)、[試行回数制限](/ja/web/security/attempt-limit)、[期間業務クォータ](/ja/web/security/quota)、[乱用対策](/ja/web/security/abuse) のほうが多いです——内部ですでに `atomic` を使っています。自分でフローを組む前に、単一キーの `setIfNotExists` / `getAndDelete` で足りないか確認してください。

## singleFlight：並行で一度だけ走らせる

同じキーで大勢が同時に結果を今計算したい（JWKS を取る、高い API を一度叩く）が、結果を長くキャッシュへ入れたくないときは `singleFlight` を使います。最初の一つが `factory` に入り、残りは共有結果を待ちます。今回の並行が終わると長期キャッシュは残らず、次に呼ぶとまた計算します。

```typescript
import { cache } from '@/services/cache.service';

async function loadJwks() {
  return cache.singleFlight(cache.key('jwks'), async () => { // [!code focus:4]
    return fetchJwksFromIdp();
  });
}
```

`@remember` は単飛に加えて `duration` で長期キャッシュへ書きます。`singleFlight` は今回の並行共有だけで、計算が終われば散ります。ロックはおよそ 30 秒持ち、実行中に延長します。失敗すると待ち手は同じエラーを受けます。実行側がクラッシュして結果を書いていないと、待ち手は再度競争します（回数上限あり）。

複数インスタンスでは、キーが共有アダプタ（Redis など）に載っていないと、単飛はプロセスをまたいで効きません。手元 memory は今のプロセスだけを守ります。

## キャッシュデコレータ

業務メソッドで「先に get → なければ計算 → set」を繰り返すのは冗長で、同じキーに並行で当たると何度も計算します。`createRemember` はメソッドデコレータ `@remember` を作ります。ヒットすれば直接返し、ヒットしなければ元のメソッドを走らせて書き込みます。同じキーへの並行では一つだけ実行し、残りは結果を待ちます（占位はおよそ 30 秒、実行中に延長）。

デコレータは具体的な `Caching` インスタンスに結びます——`createRemember(cache)`。アダプタやクラス構築関数は渡せません。このページ冒頭の `src/services/cache.service.ts` はすでに `remember` を export しているので、業務 Service は直接 import すれば足ります。

### 業務メソッドに掛ける

メソッドは必ず **async**（Promise を返す）です。時間だけ渡すと、どれだけキャッシュするか（`DurationInput`）になります：

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

export default class ReportService extends Service {
  @remember('1 minute')
  async build(id: number) {
    return heavyCompute(id);
  }
}
```

キーやデフォルト値を自分で決めるときはオブジェクトを渡します。`duration` は書き込み後の期限のままです：

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

export default class ReportService extends Service {
  @remember({
    duration: '1 minute', // [!code focus:6]
    key: (id) => {
      return `report:${id}`;
    },
    defaultValue: null,
  })
  async find(id: number) {
    return db.report.find(id);
  }
}
```

| 書き方 | 何をするか |
| --- | --- |
| `@remember('1 minute')` / `@remember(60_000)` | 期限だけ決める。キーは既定ルール |
| `duration` | オブジェクトで書くときは必須。どれだけキャッシュするか |
| `key: '固定文字列'` | メソッド全体で一つのキーを共有（引数なし、サイト全体の単一結果）。普通の文字列を渡し、`CacheKey` インスタンスは渡さない |
| `key: (...args) => string` | 引数からキーを組む。`this` は業務インスタンスのまま |
| `defaultValue` | 元のメソッドが `null` を返したとき、外向きにこの値へ替える（既定は `null` のまま） |

### 既定のキーはどう組むか

`key` を書かないとき、フレームワークは次を使います：

`クラス名または displayName` + `-` + `メソッド名` + `-` + `JSON.stringify(引数)`

`Service` を継承し、クラス名が `Service` で終わるときは接尾辞を除いた名前を使います（`ReportService` → `Report`）。キーに長い接尾辞が並ばないようにするためです。引数は JSON に入るので、シリアライズできない値や揺れる値（`Date`、循環参照、毎回違うオブジェクトリテラル）は入れないでください。キーが合わず、キャッシュしていないのと同じになります。引数が多い、または構造が乱れているときは、自分で `key` を書くほうが安定します。

### 並行と空の結果

同じキーが当たると、最初の一つが占位して元のメソッドを走らせ、ほかの呼び出しは占位が消えるのを待ってからキャッシュを読みます（または `defaultValue` を得る）。これはキャッシュ貫通を防ぐためで、汎用の分散ロックには使わないでください。今回の並行共有だけで長期キャッシュしないなら、上の `singleFlight` を直接使います。

元のメソッドが `null` を返すと、`null` はキャッシュへ書きません（「ない」を長く固定しないため）。呼び出し側が見るのは `defaultValue` です。本当に「はっきりない」結果をキャッシュしたいなら、自分でキーを設計するか、手書きの `cache.set` に切り替えてください。

サイト全体の設定や機能スイッチのように引数なしの単一結果は、固定文字列キーがいちばん直接です：

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

export default class ConfigService extends Service {
  @remember({ key: 'app:public-config', duration: '5 minutes' })
  async loadPublicConfig() {
    return fetchPublicConfigFromDb();
  }
}
```

### 複数のキャッシュ

手元 memory 1つ、共有 Redis 1つのときは、それぞれ `new Caching(adapter)` を一度し、それぞれ `createRemember` を一度呼びます。スコープはインスタンスで分かれます。業務メソッドにどの `remember` を掛けるかで、どの格納に入ります。

読みが多く書きが少ない、短時間で期限切れになってよい照会だけに掛けます。DB 書き込み、SMS 送信、在庫減算のように副作用があるメソッドには付けないでください——キャッシュは古い結果になります。データが変わって無効にするときは、自分で対応キーを `cache.delete` するか、キーのバージョンを変えます（上の「キーの組み立て」）。
