---
outline: deep
---

# 期間業務クォータ

「ユーザーあたり 1 日 10 通の SMS」「トライアルは 1 時間に API 100 回まで」——**業務キー**単位で一定期間の枠を消費し、尽きたら窓 / カレンダーバケットが切り替わるまで待つ。IP 単位の QPS [リクエストレート制限](/ja/web/security/rate-limit) やログイン撞庫冷却の [試行回数制限](/ja/web/security/attempt-limit) とは別レイヤーです。

`@aomex/quota` が管轄するのはカウントだけ（共有 [`Caching`](/ja/core/cache) 上）で、**実際の送信や下流呼び出しはしません**。流れは `consume` → 業務；失敗時は返却の `refund()` でその 1 回分を戻します。残枠の表示には読み取り専用の `usage` を使い、ゲートにはしないでください。

```bash
pnpm add @aomex/quota
```

## コンポジションルートで 1 インスタンス

サービス層で 1 回作ります。`store`・`limit`・`window` はすべて必須です。

相対窓：最初の `consume` から起算、窓内は**延長しない**、期限で窓全体をクリア——「初回呼び出しから N 分」向け：

```typescript
// src/services/sms-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

// [!code focus:5]
export const smsQuota = new Quota({
  store: cache,
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

`limit` は窓内で許容する消費総量（正の整数）。`window.duration` は [`DurationInput`](/ja/core/cache#期間-durationinput) を受け付けます；ミリ秒の小数は**切り上げ**ます。

## SMS 送信：consume → 業務 → 失敗時 refund

キーは**あなた**が正規化して渡します（ユーザー ID、電話番号など）。空文字は例外。既定は 1 回分；足りなければ要求全体を拒否し、**部分**引き落としはしません。

```typescript
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { smsQuota } from '@/services/sms-quota.service';
import { sendSms } from '@/services/sms.service';

export const router = new Router();

router.post('/sms/send', {
  mount: [
    body({
      phone: rule.string(),
      text: rule.string(),
    }),
  ],
  action: async (ctx) => {
    // [!code focus:18]
    const gate = await smsQuota.consume(ctx.body.phone);
    if (!gate.allowed) {
      // retryAfter：現在の窓 / バケットの残りミリ秒
      ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: '本日の送信回数を使い切りました',
      });
    }

    try {
      await sendSms(ctx.body.phone, ctx.body.text);
    } catch (err) {
      await gate.refund(); // 同じ 1 回分を再度呼んでも no-op
      throw err;
    }

    ctx.send({ remaining: gate.remaining });
  },
});
```

意味の要点：

- `allowed: false` には `retryAfter` 付き——下流を叩かない。
- `allowed: true` の時点で引き落とし済み；`remaining` / `count` は今回分を含む。
- `refund()` は**この 1 回分の証憑**だけ戻す：キー削除や延長はしない；窓 / カレンダーバケットが既に切り替わっていれば現在カウントは変えない。成功パスでは `refund` は不要。

複数分を一度に（例：「この API は 3 ポイント」）は第 2 引数；正の整数で `<= limit`、そうでなければ例外：

```typescript
const gate = await smsQuota.consume(userId, 3);
```

## 自然日 / 時単位：`calendar`

タイムゾーンのカレンダーに揃える（「上海タイムゾーンで毎日 0 時にバケット交代」）には `mode: 'calendar'`：

| `unit` | 動作                                               |
| ------ | -------------------------------------------------- |
| `day`  | そのゾーンの自然日 0:00 でバケット、翌 0:00 に交代 |
| `hour` | そのゾーンの現在の時単位バケット、次の時境界で交代 |

```typescript
export const dailyApiQuota = new Quota({
  store: cache,
  limit: 1000,
  window: {
    // [!code focus:4]
    mode: 'calendar',
    unit: 'day',
    timeZone: 'Asia/Shanghai',
  },
});
```

`timeZone` 省略時は**構築時点**の実行環境タイムゾーンで固定（`Temporal.Now.timeZoneId()` / `TZ`）。環境を変えてデプロイするなら IANA 名を明示した方が安全。不正なゾーンは構築時に例外。

カレンダーモードではキャッシュキーは主体 + unit + timeZone で固定、現在バケットはハッシュフィールドに——日付が変わってもキーは変わらず、枠は時刻どおりバケット切替。

## 残枠表示：`usage`（読み取り専用）

現在窓 / 現在カレンダーバケットの使用量・残量・リセットまでの時間を見る——**減額しない**。ダッシュボードや「本日あと N 通」向け；**`consume` の代わりにゲートしてはいけない**し、「先に `usage` してから `consume` するか決める」もやらない（並行で抜ける）。

```typescript
router.get('/sms/quota', {
  action: async (ctx) => {
    // [!code focus:6]
    const view = await smsQuota.usage(ctx.auth.user.phone);
    ctx.send({
      count: view.count,
      remaining: view.remaining,
      resetAfter: view.resetAfter,
    });
  },
});
```

戻りフィールド：

| フィールド   | 意味                                                                                         |
| ------------ | -------------------------------------------------------------------------------------------- |
| `count`      | 現在窓 / 現在カレンダーバケット内の消費回数                                                  |
| `remaining`  | 残消費可能（`limit - count`、下限 0）                                                        |
| `resetAfter` | リセットまでの残りミリ秒；相対窓が未オープンなら **0**；カレンダー窓は現在バケットの残り時間 |

`allowed` は無い——通してよいかは `consume` の結果だけを見る。

## 管理側リセット：`reset`

そのキーの現在窓 / 現在カレンダーバケットのカウントを消す（サポート解除、運用で枠追加）：

```typescript
await dailyApiQuota.reset(userId);
```

`reset` は過去の窓には触れません；「今」のバケットだけです。

## 構築オプション

### store

カウントはこの [`Caching`](/ja/core/cache) に載ります。マルチプロセス / マルチレプリカは同一バックエンド必須（多くは Redis）、そうでなければ枠は 1 台分だけです。

### limit

窓内の消費上限（`amount` で累積）。正の整数必須。

### window

| `mode`     | いつ使うか                           |
| ---------- | ------------------------------------ |
| `relative` | 初回消費から固定時間、窓内は延長なし |
| `calendar` | タイムゾーンの自然日 / 時単位に整列  |

### keyPrefix

キャッシュキーの接頭辞；既定 **`quota`**。同一 `Caching` で無関係な複数クォータ業務があるときは自分用の接頭辞に。

```typescript
new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

## レート制限・試行回数との役割分担

| 場面                                             | 使うもの                                       |
| ------------------------------------------------ | ---------------------------------------------- |
| インターフェース刷り、IP / API Key で QPS        | [リクエストレート制限](/ja/web/security/rate-limit) |
| 同一アカウントのパスワード試行＋冷却             | [試行回数制限](/ja/web/security/attempt-limit)      |
| 業務期間クォータ（日次 SMS、トライアルポイント） | **本ページ** `Quota`                           |

3 つとも共有 `Caching` に依存；キー空間は別なので 1 インスタンスで足ります。

## 次のステップ

- [試行回数制限](/ja/web/security/attempt-limit)
- [リクエストレート制限](/ja/web/security/rate-limit)
- [キャッシュ](/ja/core/cache)（`atomic` のハッシュフィールド）
- [統一 Auth](/ja/web/auth/)
