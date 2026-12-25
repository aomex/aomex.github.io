# キャッシュ

コンポジションルートで共有 **`Caching`** を 1 つ：memory / file / Redis アダプタを選び、業務と認証 / 悪用対策 / OAuth などのプラグインへ**同一インスタンス**を渡します（設定名は多くの場合 `store`）。ログイン **session**（token → ユーザー情報）で「発行・認証読取・ログアウト削除」の一連を通します。

クラス名は `Caching` のまま、`Cache` に変えない — TypeScript DOM / Web Cache API のグローバル `Cache` と衝突を避けます。インスタンス変数は `cache` 推奨。初回読み書きで遅延接続、停止時は内部 `registerLifecycle` で切断。

`src/services/cache.service.ts` は **`cache` と `remember` だけ export**；ログイン session、業務キープレフィックスは各 Service に書き、ここから `import { cache }`。

```typescript
// src/services/cache.service.ts
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter()); // [!code highlight]
export const remember = createRemember(cache);
```

`get` / `set` / `delete` / `getAndDelete` / `singleFlight` などは **文字列または `CacheKey`** を受け付けます。`get<T>(key)` にジェネリックを付けると戻り値の型は `T | null`；`set` / `setIfNotExists` / `setIfExists` / `expire` の TTL は **`DurationInput`**：ミリ秒または可読文字列（`'7 days'`、`'30m'`、`'1.5 hours'`）、下記参照。

プラグイン側はこのインスタンスをそのまま渡します：

```typescript
import { cache } from '@/services/cache.service';

new Abuse({ store: cache, strategies: [/* … */] });
new AuthSessionStrategy({ store: cache /* … */ });
new OAuth2Client({ store: cache /* … */ });
```

::: tip
プラグインごとに `new Caching(adapter)` しない — コンポジションルートで 1 回作り共有。複数ストア（ローカル memory + 共有 Redis）のときだけ 2 つ目を作り、それぞれ `createRemember`。
:::

## session の読み書き

ログインで token 発行後、「token → ユーザー情報」をキャッシュへ。認証 `onLoaded` で読み戻し、ログアウトで delete。キーはバージョン付き `CacheKey` プレフィックス — リリースで session 構造を変えるとき 1 箇所で一括無効化。これらのメソッドは User / Auth など Service に置きます：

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

業務側（ログイン / 認証 / ログアウト）：

```typescript
// 登录成功后写入
const token = auth.strategy('bearer').signature('sha256', user.id);
await services.user.setLoginToken(token, {
  userId: user.id,
  role: user.role,
}); // [!code highlight]

// 鉴权 onLoaded 里读取
const session = await services.user.getLoginToken(token);
if (!session) {
  return false;
}

// 退出登录删掉
await services.user.deleteLoginToken(token);
```

## アダプタ選択

アダプタがデータの置き場を決めます：**memory** はゼロ依存・プロセス内・再起動で消える（ローカルと単体テスト）；**Redis** は複数インスタンスで session・レート制限カウント共有；少しディスク永続化なら **file**。業務コードは構築時のアダプタを変えることが多く、読み書き API は同じです。

ローカル・単体テストは `@aomex/cache/memory`、ゼロ依存、再起動で消失：

```typescript
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

本番や複数インスタンス共有は `@aomex/cache-redis-adapter`（`ioredis` 同梱）：

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

export const cache = new Caching(
  new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }),
);
```

単機で少し永続化したいときは `@aomex/cache/file`：構築時に SQLite ファイルパスを指定；`timeout` はアダプタがロックを待つミリ秒（複数プロセスで同一ファイル時は大きめに）：

```typescript
import { Caching } from '@aomex/cache';
import { CacheFileAdapter } from '@aomex/cache/file';

export const cache = new Caching(
  new CacheFileAdapter({
    filename: '.cache/app.sqlite',
    timeout: 30_000,
  }),
);
```

## キーの組み立て：CacheKey

`cache.key(...)`（または静的 `CacheKey.key(...)`）の戻りは **`CacheKey`** であり plain string ではありません：片段は `:` で連結し、`.key` / `.keyHash` / `.toHash()` を続けられます。`cache.get` / `set` 等はそのまま受け取り、`String(...)` は不要です。

```typescript
cache.key('user', 1); // user:1
cache.key('user').key(1); // 同上
cache.key('user').keyHash(1); // user:<md5('1')>，前缀可读
cache.key('user', 1).toHash(); // <md5('user:1')>
cache.keyHash('user', 1); // 同上，整键哈希
```

| 書き方                                           | 結果                                           |
| ------------------------------------------------ | ---------------------------------------------- |
| `cache.key('a', 1)`                              | 可読キー `a:1`                                 |
| `prefix.key(id)`                                 | 既存 `CacheKey` プレフィックスに連結           |
| `cache.key('a').keyHash(id)`                     | プレフィックス維持、**今回の引数だけ**ハッシュ |
| `cache.key(...).toHash()` / `cache.keyHash(...)` | **全体** MD5、可読プレフィックスなし           |

片段が長い・変な文字・Redis に平文を出したくないときはハッシュ；日常業務キーは可読プレフィックスの方が調査しやすい。旧単独 `hash()` は廃止、上記に統一。

### プレフィックスとバージョン

対応 Service で `protected readonly` に業務プレフィックス（例 `login-token`）を集約し、メソッド内で `.key(token)` / `.key(id)` — 各处魔术文字列を書かない。バージョンをプレフィックスに（`v1` → `v2`）＝**別名で**旧 session を無効化：

```typescript
protected readonly loginTokenKey = cache.key('login-token', 'v2');
```

## 期間 DurationInput

TTL を `60_000` と手計算しなくてよい。`set` / `setIfNotExists` / `setIfExists` / `expire`、および `@remember` の `duration` は次を受け付けます：

- **number**：ミリ秒（従来どおり）
- **string**：数字 + 単位、スペース任意 — `'30m'`、`'1 hour'`、`'7 days'`

よく使う単位：`ms` / `s`（`sec` / `second`）/ `m`（`min` / `minute`）/ `h`（`hr` / `hour`）/ `d`（`day`）/ `w`（`week`）/ `month` / `y`（`year`）。`month` は 30 日、`year` は 365 日。他处でも `import { parseDuration } from '@aomex/common'` で可読時間を ms に変換可。

第 2 引数は任意の丸め：既定 `false` で精密な値のまま；`'ceil'` / `'floor'` / `'round'` でミリ秒を切り上げ・切り捨て・四捨五入。アトミックな期限やレート制限窓など正の整数だけが要るときは `'ceil'` を渡します。

```typescript
await cache.set(key, session, '7 days');
await cache.setIfNotExists(lockKey, '1', '30 seconds');
await cache.expire(key, '1 hour');

import { parseDuration } from '@aomex/common';

parseDuration('1.5ms'); // 1.5
parseDuration('1.5ms', 'ceil'); // 2
```

## exists：在否だけ知りたい

キーが**あるか**だけ知り、値をデコードして読む必要がないとき `exists`。`boolean` を返し、文字列または `CacheKey` を受け付けます。

```typescript
const key = loginTokenKey.key(token);
if (await cache.exists(key)) {
  // 会话还在，再决定要不要 get 详情
}
```

`get` との違い：未命中は `null`（自分で判定）し、値を逆シリアライズする；`exists` はアダプタに「キーはまだあるか」だけ聞く。プレースホルダ、ロック保持、大きいオブジェクトを get する前の確認向き。

::: tip
「exists してから get」の間に他がキーを消したり変えたりする — 厳密なトランザクション条件にしない。ロック・冪等は下記 `setIfNotExists`；一度きり消費は `getAndDelete`。
:::

## getAndDelete：読んで即削除

Redis `GETDEL` に合わせ「使い捨て凭証」なら `getAndDelete`：アトミックに取得と削除。並行 2 路では一方だけ値、他方は `null`（または渡した default）。

典型：OAuth `state`、メール验证码、短時間ダウンロード票 — 読んだら必ず無効、リプレイ防止。

```typescript
const ticket = await cache.getAndDelete<{ userId: number }>(
  cache.key('email-verify', code),
);
if (!ticket) {
  ctx.throw(400, '验证码无效或已使用');
}
// ticket.userId 可用；键已不在缓存里
```

「先 `get` 再 `delete`」との違い：その間にもう一度読める；`getAndDelete` はアダプタ層で 1 回。第 2 引数は default（未命中時、型は `get` と同様）。

## setIfNotExists / setIfExists とカウント

`setIfNotExists`（Redis の `SET … NX`）は key が**無い**ときだけ書き込む — 分散ロック、冪等「一度だけ」。TTL はタスク最悪時間をカバーしないと、期限後に別 worker がロックを取る。`setIfExists`（`SET … XX`）は逆で、key が**既にある**ときだけ更新；無ければ `false`、**新規作成しない** — 既存セッション／挑戦の更新向き。削除・期限切れの key を蘇生させない。`increment` は OTP 失敗回数、固定窓カウント向き。期限は加一と同じ呼び出しで付けられ、別途 `expire` しなくてよい。

ロック・冪等（TTL > 最悪実行時間）：

```typescript
const ok = await cache.setIfNotExists(lockKey, '1', '30 seconds');
if (!ok) {
  return;
}
```

既存 key のみ更新（無ければ失敗）：

```typescript
const updated = await cache.setIfExists(sessionKey, nextPayload, '7 days');
if (!updated) {
  // 期限切れまたは削除済み — 更新成功とみなさない
  return;
}
```

認証コード失敗回数は `increment`。第 2 引数なしなら数字だけ変え、Redis `INCR` と同じ。固定窓（初回失敗から 15 分）は期限を同じ呼び出しに書く：`durationOnCreate` は加一結果が **1** のときだけ TTL を付け、以降の加一は数字だけ変え、既存の期限は触らない。期間はミリ秒または `'15 minutes'`。非負の整数ミリ秒に収まること。小数ミリ秒や負数は加一前に失敗する。`durationOnCreate` と `durationOnIncrement` は**同時に渡せない**。

```typescript
const key = cache.key('otp-fail', phone);
const n = await cache.increment(key, { durationOnCreate: '15 minutes' }); // [!code highlight]
if (n > 5) {
  ctx.throw(429);
}
```

失敗のたびに窓を後ろへずらす（スライディング窓）なら `durationOnIncrement`：毎回加一でこの期限を付け直し、加一とその期限は 1 回のストア操作で終わる。

```typescript
const n = await cache.increment(key, { durationOnIncrement: '15 minutes' });
```

期限オプションを**渡さない**とき、memory アダプタの増減は**既存 TTL を保持**し、数字変更だけで期限を消さない。`decrement` に期限オプションは**無い**——窓のあとカウントを減らす（例：日次枠の漸進復帰）ときは数字だけ変える：

```typescript
const quotaKey = cache.key('daily-quota', userId);
await cache.decrement(quotaKey);
```

**複数キーを一度に確定**（振替式の減算、スライディング窓のレート制限、試行回数 + lockout）には下記 `atomic` を使う。単一キーの加一と期限は `increment` 一回で済み、`increment` のあと `expire` を足す必要はない。

## atomic：複数キーのアトミック処理

`cache.atomic(flow, keys, argv?)` はスクリプト全体を 1 往復で実行：最後まで成功したときだけコミット、途中で throw ならロールバック。memory / file / Redis アダプタすべて対応。読み書きはアダプタの**生文字列**（`increment` と同様）で、本ファサードの JSON コーデックは**通しません**——数値は自前で `String` / `Number` してください。

まず `defineAtomicFlow` でキー名・引数名・ステップを宣言；実行時は宣言した名前をすべて `keys` / `argv` に渡します。例：一度だけロックを取る（`SET NX` + TTL）：

```typescript
import { defineAtomicFlow } from '@aomex/cache';
import { cache } from '@/services/cache.service';

const takeLock = defineAtomicFlow({
  keys: ['lock'],
  argv: ['owner', 'ttlMs'],
  steps: (step) => [
    // [!code focus:3]
    step.setNx('lock', step.argv('owner'), step.num(step.argv('ttlMs')), 'ok'),
    step.return({ ok: step.ref('ok') }),
  ],
});

const raw = await cache.atomic(
  takeLock,
  { lock: cache.key('job-lock', jobId) },
  { owner: workerId, ttlMs: 30_000 },
);
const { ok } = JSON.parse(raw) as { ok: boolean };
if (!ok) {
  return; // 他プロセスがロック保持中
}
```

同一キーに複数フィールド（カウンタ、レシート、カレンダー桶メタ）を置くときはハッシュステップ。`hSet` はキーが無ければハッシュを作り、既存キーの TTL は保ちます。`hGet` / `hGetDel` はフィールドが無ければ `null` で、キーを勝手に作りません：

```typescript
const writeField = defineAtomicFlow({
  keys: ['slot'],
  argv: ['field', 'value'],
  steps: (step) => [
    // [!code focus:4]
    step.hSet('slot', step.argv('field'), step.argv('value')),
    step.hGet('slot', step.argv('field'), 'got'),
    step.return({ got: step.ref('got') }),
  ],
});

await cache.atomic(
  writeField,
  { slot: cache.key('quota', userId) },
  { field: 'count', value: '1' },
);
```

`hGetDel` はフィールドを取得して削除；**最後の**フィールドを消すとキー全体が消えます（Redis `HDEL` と同じ）。既に普通の文字列キーへハッシュ操作すると型エラーになり、フロー全体がロールバックします。

ステップには `setNx` / `setXx`、`compareAndSet` / `compareAndDel`、`incr` / `decr`、`pttl` / `pexpire`、ソート済み集合の `zAdd` / `zCard` / `zRange` / `zRemRangeByScore` / `zRemRangeByRank`（スライディング窓のレート制限はこれ）もあります。触れるのは `keys` で宣言したキーだけ；戻り値は文字列必須（オブジェクトは `step.return({ … })` でシリアライズ）。

業務では多くの場合、既にラップされた [リクエストレート制限](/ja/web/security/rate-limit)、[試行回数制限](/ja/web/security/attempt-limit)、[期間業務クォータ](/ja/web/security/quota)、[悪用対策](/ja/web/security/abuse) をそのまま使います——内部で既に `atomic` を使っています。自前で flow を組む前に、単一キーの `setIfNotExists` / `getAndDelete` で足りないか確認してください。

## singleFlight：並行は 1 回だけ実行

同一キーで多数が「その場計算」（JWKS 取得、高コスト API 1 回）し、結果を長期キャッシュしたくないとき `singleFlight`：最初だけ `factory`、他は共有結果を待つ；**飛行終了後は長期キャッシュを残さない**、次回は再計算。

```typescript
async function loadJwks() {
  // [!code focus:3]
  return cache.singleFlight(cache.key('jwks'), async () => {
    return fetchJwksFromIdp();
  });
}
```

`@remember` との分担：`remember` = singleFlight + **`duration` で長期書き込み**；`singleFlight` = **今回の並行共有だけ**、終わったら散る。ロック約 30 秒、実行中は延長；失敗時待ち側は同じエラー。実行者が落ちて結果を書かなければ待ち側は再競合（回数上限あり）。

::: tip
複数インスタンスではキーを共有アダプタ（Redis 等）に — singleFlight がプロセス跨ぎで効く。ローカル memory は現プロセスのみ。
:::

## キャッシュデコレータ

業務メソッドで「get → なければ計算 → set」を繰り返すのは冗長、同一キー並行で何度も計算される。`createRemember` が `@remember` メソッドデコレータを作る：ヒットなら即返却；ミスだけ元メソッド実行と書き込み；**同一キー並行は 1 実行**、他は待つ（プレースホルダロックは `singleFlight` と同系で約 30 秒延長）。

デコレータは**具体 `Caching` インスタンス**に紐づく — `createRemember(cache)`。アダプタやクラスコンストラクタは不可。`cache.ts` で export 後、業務 Service は `remember` を import：

```typescript
import { Caching, createRemember } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
export const remember = createRemember(cache); // [!code highlight]
```

接続は `Caching` の遅延読み込みが担当。

### 業務メソッドに載せる

メソッドは **async**（Promise を返す）。期間だけ渡すと「どれだけキャッシュするか」（`DurationInput`）：

```typescript
import { Service } from '@aomex/common';
import { remember } from '@/services/cache.service';

class ReportService extends Service {
  @remember('1 minute')
  async build(id: number) {
    return heavyCompute(id);
  }
}
```

カスタム key や default ならオブジェクト形式；`await services.report.find(1)` 初回は DB、窓内同参はキャッシュ。`duration` は書き込み後の有効期限：

```typescript
class ReportService extends Service {
  @remember({
    // [!code focus:8]
    duration: '1 minute',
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

| 書き方                                        | 役割                                                |
| --------------------------------------------- | --------------------------------------------------- |
| `@remember('1 minute')` / `@remember(60_000)` | TTL のみ；キーは既定規則                            |
| `duration`                                    | 必須（オブジェクト）；キャッシュ期間                |
| `key: '固定串'`                               | メソッド全体で 1 キー（無参・全站単一結果）         |
| `key: (...args) => string`                    | 引数でキー；`this` は業務インスタンス               |
| `defaultValue`                                | 元メソッドが `null` のとき外に返す値（既定 `null`） |

### 既定キーの組み立て

`key` 未指定時、フレームワークは：

`クラス名または displayName` + `-` + `メソッド名` + `-` + `JSON.stringify(引数)`

`Service` 継承でクラス名が `Service` 終わりなら、サフィックス除去の `displayName`（`ReportService` → `Report`）。引数は JSON に入る — **非シリアライズ・揺れる値**（`Date`、循環参照、毎回違うオブジェクトリテラル）を入れるとキーがずれキャッシュ無効。引数が多い・構造が乱れているなら自前 `key` が安定。

### 並行と空結果

同一キー並行時、最初が `setIfNotExists` でプレースホルダを置き元メソッド実行、プレースホルダ約 30 秒・実行中延長；他はポーリングでプレースホルダ消失を待ちキャッシュ読み（または `defaultValue`）。キャッシュ stampede 防止用であり、分散ロックの業務意味ではない — 汎用ロックにしない。「今回の並行共有・長期キャッシュなし」は上記 `singleFlight`。

元メソッドが `null` のとき **`null` はキャッシュに書かない**（「無い」を長く固定しない）；呼び出し側は `defaultValue`。「明確に無い」結果をキャッシュしたいなら自前キー設計か手動 `cache.set`。

全站設定・機能フラグなど**引数なし単一結果**は、固定文字列キーがいちばん直截です：

```typescript
class ConfigService extends Service {
  @remember({ key: 'app:public-config', duration: '5 minutes' })
  async loadPublicConfig() {
    return fetchPublicConfigFromDb();
  }
}
```

### 複数キャッシュ

ローカル memory と共有 Redis など：各 `new Caching(adapter)` ごとに `createRemember`。スコープは**インスタンス**単位、`fork()` なし。メソッドに載せた `remember` がどのストアかが決まる。

::: warning
**読み多・書き少・短い TTL でよい照会**だけに載せる。DB 書き込み・SMS・在庫引きなど副作用ありは載せない — キャッシュは古い結果。データ変更後は `cache.delete` かキーバージョン変更（上記「キーの組み立て」）。
:::

## 次のステップ

- サービス登録とライフサイクル：[サービス層](/ja/core/service)
- OAuth `state` と `store`：[OAuth2 クライアント](/ja/web/auth/oauth2-client)
- レート制限 / 試行回数 / 期間クォータ / 悪用の `store`：[リクエストレート制限](/ja/web/security/rate-limit) · [試行回数制限](/ja/web/security/attempt-limit) · [期間業務クォータ](/ja/web/security/quota) · [悪用対策](/ja/web/security/abuse)
- 認証での session：[統一 Auth](/ja/web/auth/)
- Bearer と token 戦略：[Bearer 戦略](/ja/web/auth/auth-bearer-strategy)
