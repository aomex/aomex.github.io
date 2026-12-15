---
outline: deep
---

# 試行回数制限

ログインでパスワードを間違える、再紐付け前に旧パスワードを確認する——こうした場面では、時間窓内に数回だけ試させ、上限に達したらしばらく冷却する必要があります。カウントは**業務キー**（メール、ユーザー ID、`user:1:ip:…`）単位で、HTTP のインターフェース刷り用 [リクエストレート制限](/ja/plugins/rate-limit) とは別物です。

`@aomex/attempt-limit` が管轄するのは枠と冷却だけ（共有 [`Caching`](/ja/core/cache) 上）で、**パスワード検証そのものはしません**。流れは：検証の前に `consume` → 照合 → 成功したら `clear`。

```bash
pnpm add @aomex/attempt-limit
```

## コンポジションルートで 1 インスタンス

サービス層で 1 回作ります。`store`・`limit`・`window`・`lockout` はすべて必須で、「とりあえず動く既定枠」はありません。

```typescript
// src/services/login-attempts.service.ts
import { AttemptLimit } from '@aomex/attempt-limit';
import { cache } from '@/cache';

export const loginAttempts = new AttemptLimit({
  // [!code focus:6]
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
});
```

`limit` は窓内で許される **`consume` 回数**（正の整数）。`window.duration` / `lockout` は [`DurationInput`](/ja/core/cache#期間-durationinput) を受け付けます。内部ではミリ秒の小数は**切り上げ**されます（アトミックな期限は正の整数が必要）。

## ログイン：consume → 検証 → clear

キーは**あなた**が正規化して渡します（メールの大小文字、電話の国番号など）。空文字は例外です。先に `consume`：許可されたらだけパスワード照合；成功したら必ず `clear`、さもないと最後の consume で書かれた lockout が残ります。

```typescript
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
    // [!code focus:18]
    const gate = await loginAttempts.consume(ctx.body.email);
    if (!gate.allowed) {
      // retryAfter：待ち時間の目安（ミリ秒、lockout 残り）
      ctx.throw(429, {
        code: 'LOGIN_LOCKED',
        message: '試行が多すぎます。しばらくしてから再度お試しください',
      });
    }

    const ok = await verifyPassword(ctx.body.email, ctx.body.password);
    if (!ok) {
      // 枠は consume で既に消費済み；remaining を外に出さない（探索防止）
      ctx.throw(401, { code: 'BAD_CREDENTIALS', message: 'アカウントまたはパスワードが正しくありません' });
    }

    await loginAttempts.clear(ctx.body.email);
    ctx.send({ ok: true });
  },
});
```

意味の要点：

- 既に lockout 中、または並行で枠を使い切った：`allowed: false` と `retryAfter`——このとき**パスワード照合はしない**。
- `count === limit` になる consume はまだ `allowed: true`（このラウンドは照合可）で lockout を書き込む；成功なら `clear`、失敗なら冷却が効く。
- 失敗経路で別の「失敗を記録」は**不要**——枠は `consume` の時点で既に減っている。

## 読み取り専用の確認：check

`check(key)` はキャッシュに書きません：まだ試せるか、残り回数、冷却残りを見ます。サーバーログや信頼できる管理画面向き；**匿名クライアントに `remaining` をそのまま返さない**。また `consume` の代わりのゲートには**ならない**。

```typescript
const snapshot = await loginAttempts.check(email);
if (!snapshot.allowed) {
  logger.info({ email, retryAfter: snapshot.retryAfter }, 'login locked');
}
```

## 構築オプション

### store

挑戦カウントと lockout はこの [`Caching`](/ja/core/cache) に載ります。複数プロセス／複数レプリカでは同じバックエンド（多くは Redis）を共有しないと、枠は 1 台だけに効きます。Session / Abuse / レート制限と同じインスタンスで構いません。

### limit

窓内で許される consume の上限；到達後は `lockout`。正の整数が必須です。

### window

consume のカウント窓：

| `mode` | 挙動 |
| --- | --- |
| `fixed` | 最初の `consume` で窓を開く；窓内で累積；期限で窓ごとクリア（途中の consume で TTL は**延長しない**） |
| `sliding` | 毎回の `consume` で期限を `duration` に戻す |

```typescript
new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'sliding', duration: '15m' }, // [!code highlight]
  lockout: '30m',
});
```

ログインパスワードは `fixed`（15 分に 5 回）が一般的；「試し続ける限り窓を延ばす」なら `sliding`。

### lockout

上限到達後の封鎖時間。カウント窓とは**別**。lockout が有効な間は `consume` / `check` は拒否します。

### keyPrefix

キャッシュキーのプレフィックス断片。既定 **`attempt-limit`**。同じ `Caching` で無関係な試行業務（ログイン vs 決済 PIN）を走らせるときは自分のプレフィックスに変えます。

```typescript
new AttemptLimit({
  store: cache,
  limit: 3,
  window: { mode: 'fixed', duration: '10m' },
  lockout: '1h',
  keyPrefix: 'pay-pin-attempts', // [!code highlight]
});
```

### onLock

lockout を**初めて**書き込んだときに一度だけ（並行時はキーを取った側だけ）。回数と封鎖は既に確定；コールバックが投げても `consume` の戻りは**変わらない**。監査ログやアラート向き——ここでゲートロジックを足し直さない。

```typescript
new AttemptLimit({
  store: cache,
  limit: 5,
  window: { mode: 'fixed', duration: '15m' },
  lockout: '30m',
  onLock: async (key, detail) => { // [!code focus:4]
    logger.warn({ key, count: detail.count, lockoutMs: detail.lockoutMs }, 'account locked');
  },
});
```

## レート制限・OTP との役割分担

| 場面 | 使うもの |
| --- | --- |
| インターフェース刷り、IP / API Key で QPS | [リクエストレート制限](/ja/plugins/rate-limit) |
| 同一アカウントのパスワード試行＋冷却 | **本ページ** `AttemptLimit` |
| SMS / メールのワンタイムコード挑戦 | [ワンタイムコード挑戦](/ja/plugins/otp-challenge) |

3 つとも共有 `Caching` に依存；キー空間は別なので 1 インスタンスで足ります。

## 次のステップ

- [リクエストレート制限](/ja/plugins/rate-limit)
- [ワンタイムコード挑戦](/ja/plugins/otp-challenge)
- [キャッシュ](/ja/core/cache)
- [統一 Auth](/ja/plugins/auth)