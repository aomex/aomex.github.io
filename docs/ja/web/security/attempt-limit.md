---
outline: deep
---

# 試行回数の制限

ログインでパスワードを間違える、紐付け変更の前に古いパスワードを検証する。一定時間のうち試し回数を限り、使い切ったらしばらく冷却したい、という場面です。カウントは業務キーで進みます。メール、ユーザー ID、または自分で組み立てた `user:1`。IP / API Key でリクエスト頻度を抑えるのは [リクエスト制限](/ja/web/security/rate-limit) を見てください。

`@aomex/attempt-limit` は枠と冷却だけを担当し、データは共有の [`Caching`](/ja/core/cache) に置きます。パスワードが正しいかの照合は担当しません。正しい順番は必ずこうです：**先に `consume` で枠を 1 回減らす → それからパスワードを比べる → 成功したら `clear`**。先にパスワードを照合し、成否で `consume` するかを決めてはいけません。

組み合わせの根にまだ `cache` が無いときは、先に [キャッシュ](/ja/core/cache) に沿って `src/services/cache.service.ts` を作ります。時間は `'15m'`、`'30 minutes'`、またはミリ秒数で書けます。[キャッシュ：時間 DurationInput](/ja/core/cache#時間-durationinput) を見てください。HTTP サービスがまだ起動していないときは、先に [Web アプリの入口](/ja/web/) を見てください。

## パッケージを入れる

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/attempt-limit
```

キャッシュのパッケージがまだ無ければ：

```bash
pnpm add @aomex/cache
```

## サービス層にインスタンスを 1 つ作る

`store`、`limit`、`window`、`lockout` はすべて必須で、「先に動く既定の枠」はありません。`src/services/` の下に `login-attempts.service.ts` を新しく作ります：

```typescript
// src/services/login-attempts.service.ts
import { AttemptLimit } from '@aomex/attempt-limit';
import { cache } from '@/services/cache.service';

export const loginAttempts = new AttemptLimit({ // [!code focus:6]
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

- `limit: 5`：この窓の中で `consume` できるのは最大 5 回
- `window`：この 5 回をいつから数え、どう期限切れにするか
- `lockout: '30m'`：5 回目を使い切ったあと 30 分冷却。冷却中にまた `consume` すると直接拒否

サイト全体のログインはこの `loginAttempts` を共有すれば足り、ルートファイルごとにまた `new` しないでください。

## ログイン：先に consume、それからパスワード検証、成功後に clear

`src/routers/auth.router.ts` を開くか、新しく作ります。下では `verifyPassword` を自分のパスワード検証関数の代わりに使います。プロジェクトの本当のユーザーサービスに置き換えてください。キーは正規化してから渡します。メールは先に小文字にし、前後の空白を除くのがおすすめです。空文字は投げます。

```typescript
// src/routers/auth.router.ts
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { loginAttempts } from '@/services/login-attempts.service';
import { verifyPassword } from '@/services/user.service';

export const router = new Router();

router.post('/auth/login', {
  mount: [
    body({
      email: rule.email(),
      password: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const email = ctx.body.email.trim().toLowerCase();
    const gate = await loginAttempts.consume(email); // [!code focus:17]
    if (!gate.allowed) {
      // retryAfter：もう一度待つことを勧めるミリ秒数（冷却の残り時間）
      return ctx.throw(429, {
        code: 'LOGIN_LOCKED',
        message: '試行が多すぎます。しばらくしてから再試行してください',
      });
    }

    const ok = await verifyPassword(email, ctx.body.password);
    if (!ok) {
      // 枠は consume の時点ですでに減っている。外には remaining を返さず、残り回数を探られないようにする
      return ctx.throw(401, { code: 'BAD_CREDENTIALS', message: 'アカウントまたはパスワードが正しくありません' });
    }

    await loginAttempts.clear(email);
    ctx.send({ ok: true });
  },
});
```

アプリを起動したあと、同じメールで誤ったパスワードを連続して送ります：

1. 最初の数回は **401**（アカウントまたはパスワードが正しくない）になるはず
2. 5 回目の誤り以降、また送ると **429** になるはず
3. 冷却中はパスワードを正しく直しても、`lockout` が終わるまで **429** のままのはず
4. 回数がまだ残っているときに正しいパスワードを入れるとログイン成功するはず。成功後にわざと間違えると、枠はまた満額から数え直すはず（成功時に `clear` を呼んでいるため）

`consume` の戻り値はこう読みます：

| フィールド | いつ出るか | 意味 |
| --- | --- | --- |
| `allowed` | いつも | `true` のときだけパスワード比較を続けてよい。`false` なら直接拒否し、もうパスワードを検証しない |
| `remaining` | `allowed: true` のときだけ | 今回を減らしたあと、あと何回残るか |
| `count` | `allowed: true` のときだけ | すでに消費した回数（今回を含む） |
| `retryAfter` | `allowed: false` のときだけ | 待つことを勧めるミリ秒数 |

すでに冷却中、または並行で回数を使い切ったとき：`allowed: false`。このときはもうパスワードを比べません。`count === limit` のその 1 回の消費はまだ `allowed: true`（この回の比較を許す）で、同時に冷却を書き込みます。比較が成功したら必ず `clear` します。そうしないと冷却が後続のログインを止め続けます。比較が失敗したら冷却が効きます。失敗経路で「失敗を記録する」メソッドをもう一度呼ぶ必要はありません。枠は `consume` の時点ですでに減っています。`clear` はログイン成功以外にも、パスワード変更成功、管理画面での解除、OAuth ログイン成功などに使え、そのキーの回数と冷却をまとめて消します。

memory アダプタは再起動で消えます。複数プロセスでは同じバックエンドを共有する必要があります。そうしないと別マシンでまた 5 回試せます。

先にパスワードを検証してから `consume` すると、攻撃者は並行で `limit` をはるかに超える推測を出せます。必ず先に枠を減らします。冷却中の 429 応答では、`retryAfter` 以外の内部カウントの詳細をブラウザに返さないでください。

## store

回数と冷却をどこに置くか。必ず [`Caching`](/ja/core/cache) の 1 つです。組み合わせの根のあの `cache` を渡します。

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache, // [!code highlight]
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

Session、制限、濫用防護は同じインスタンスで足ります。業務ごとにキー空間が違うので、それらのデータと混ざりません。

## limit

窓の中で許す `consume` 回数の上限です。達すると `lockout` に入ります。正の整数である必要があります。ログインパスワードはよく 5 回。決済パスワード、二要素はもっと厳しく、例えば 3 回にできます。

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 3, // [!code highlight]
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

`0`、小数、負の数を書くと、インスタンス作成時に投げます。大きすぎる（例えば 100）と総当たりを止められません。1 にすると、ユーザーが一度手が滑っただけで冷却に入ります。

## window

消費回数をどれだけの時間で積むか。オブジェクトには `mode` と `duration` が必須です。

| `mode` | 振る舞い | いつ使うか |
| --- | --- | --- |
| `fixed` | 最初の `consume` で窓を開く。窓の中で加算。期限で窓ごとゼロ。途中でまた失敗しても窓は後ろへ延びない | ログインパスワードでよりよくある：15 分以内に 5 回 |
| `sliding` | 毎回の `consume` で期限をまた `duration` に戻す | 「まだ試しているあいだ、窓を後ろへずらし続けたい」とき |

`duration` は `'15m'`、`'15 minutes'`、またはミリ秒数で書けます。正の時間である必要があり、さもなければ作成時に投げます。

固定窓（ログインでよりよく使う）：

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

スライド窓：

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'sliding', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

`mode` に別の文字列を書くと、作成時に投げます。ログイン窓を何日にもすると、ユーザーのロック期間が長く伸びます。数秒にすると、攻撃者は少し待てばまた 1 巡試せます。`sliding` では、攻撃者が間隔を窓より短く保つ限り消費し続け、冷却の発動はより粘ります。

## lockout

回数が上限に達したあと、さらにどれだけ封じるか。カウント窓とは別の二段の時間です。15 分以内に 5 回間違えたら、さらに 30 分冷却できます。必須で、正の時間です。冷却が終わる前は、`consume` はどれも `allowed: false` を返します。

```typescript
export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '1h', // [!code highlight]
});
```

`lockout` に `'0'` や負の数を書くと、作成時に投げます。冷却が窓より短いと、窓がまだ終わっていなくてもユーザーがまた試せることがあります。必ずしも誤りではありませんが、製品の想定と揃えてください。ログイン成功なのに `clear` を忘れると、ユーザーは冷却が終わるまでずっと 429 になります。

## keyPrefix

キャッシュで、業務ごとの試行回数を区別する接頭辞です。既定は `attempt-limit`。

同じ `Caching` の上で「ログインの試行」と「決済 PIN の試行」という互いに無関係な 2 組のカウントを同時に動かすときは、それぞれ別の接頭辞を使います：

```typescript
export const payPinAttempts = new AttemptLimit({
  store: cache,
  limit: 3,
  window: { mode: 'fixed', duration: '10m' },
  lockout: '1h',
  keyPrefix: 'pay-pin-attempts', // [!code highlight]
});
```

接頭辞を変えるとデータを入れ替えたのと同じで、古い接頭辞の下でまだ期限切れでない回数を、新しいインスタンスは読めません。公開後に名前を変えるときは、移行として扱うか、古い冷却が自然に終わるのを待ちます。

## onLock

初めて冷却を書いたときに呼ばれるコールバックです。引数は渡した業務キーと `{ count, lockoutMs }` です。`count` はその時点の消費回数、`lockoutMs` は冷却時間（ミリ秒）です。渡さないときは、上限に達しても追加のことはしません。

監査ログを出す、警報を送るときに使います。回数と冷却はコールバックの前にすでに書いてあります。コールバック内で投げても `consume` の戻り値は変わりません。コールバックの中で「今回は本当にロックするか」をもう一度決めないでください。並行時は、冷却を書き込めた側だけが呼びます。

```typescript
import { logger } from '@/services/logger.service';

export const loginAttempts = new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
  onLock: async (key, detail) => { // [!code focus:6]
    logger.warn(
      { key, count: detail.count, lockoutMs: detail.lockoutMs },
      'account locked',
    );
  },
});
```

連続して間違えて冷却に入ったあと、ログにこの warn が出るはずです。コールバックで外部の警報を呼んで失敗しても、ユーザー側には 500 ではなく 429 が見えるべきです。警報のエラーはコールバック内で自分で受け止めてください。

## consume

業務の検証の前に枠を 1 回減らします。正規化済みの業務キーを渡し、続けてよいかを返します。ログインルートではすでに示しました。決済 PIN は同じパターンを再利用でき、インスタンスとキーを変えるだけです：

```typescript
const gate = await payPinAttempts.consume(`user:${userId}`);
if (!gate.allowed) {
  return ctx.throw(429, {
    code: 'PIN_LOCKED',
    message: '試行が多すぎます。しばらくしてから再試行してください',
  });
}
```

`allowed: true` のときだけ PIN を続けて検証できます。回数が尽きた、またはまだ冷却中のときは上の 429 に進みます。キーが空、または空白だけだと投げます。正規化していないメールをそのままキーにしないでください。`Ada@example.com` と `ada@example.com` は別人として扱われます。

## clear

そのキーの今の消費カウントと冷却を消します。ログイン成功後の本線では必ず呼びます。管理画面の「このアカウントを解除する」からも直接呼べます。

```typescript
router.post('/admin/users/:id/unlock-login', {
  action: async (ctx) => {
    const email = await loadUserEmail(ctx.params.id);
    await loginAttempts.clear(email.trim().toLowerCase()); // [!code highlight]
    ctx.send({ ok: true });
  },
});
```

解除したあと、そのメールでログインすると、すぐ 429 にはならないはずです。もともとカウントが無いキーを `clear` してもエラーにはなりません。キーも空にはできません。`loadUserEmail` は、プロジェクトで本当にユーザー ID からメールを取る関数に置き換えてください。

## 制限、枠、確認コードとの役割分担

| 場面 | 何を使うか |
| --- | --- |
| API が連打される、IP / API Key でリクエスト回数を抑える | [リクエスト制限](/ja/web/security/rate-limit) |
| 同じアカウントのパスワード試行、上限に達したら冷却 | このページの `AttemptLimit` |
| 業務の時間帯枠（1 日に SMS を何通、試用ポイント） | [時間帯の業務枠](/ja/web/security/quota) |
| SMS / メールの確認コードチャレンジ | [ワンタイム確認コードチャレンジ](/ja/web/security/otp-challenge) |

どれも共有の `Caching` に頼るので、同じインスタンスを載せられます。ログイン API は、緩めの HTTP 制限を一段載せ、このページでアカウント単位の冷却をする、という組み合わせがよくあります。
