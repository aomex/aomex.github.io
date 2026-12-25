---
outline: deep
---

# 時間帯の業務枠

「各ユーザーは 1 日に SMS を最大 10 通」「試用アカウントは 1 時間以内に業務 API を 100 回だけ呼べる」。業務キーで一定時間のうち枠を減らし、使い切ったらこの窓、またはこの日が終わるまで待ちます。IP でリクエスト頻度を抑えるのは [リクエスト制限](/ja/web/security/rate-limit)、ログインの入力ミス後の冷却は [試行回数の制限](/ja/web/security/attempt-limit) を見てください。

`@aomex/quota` はカウントだけを担当し、データは共有の [`Caching`](/ja/core/cache) に置きます。本当に SMS を送る、下流を呼ぶ、は担当しません。流れはこうです。先に `consume` で枠を減らす → それから業務をする。業務が失敗したら、戻り値の `refund()` でこの 1 件を戻します。画面に「今日あと何回残るか」を出すときは、読み取り専用の `usage` を使い、ゲートにはしないでください。

組み合わせの根にまだ `cache` が無いときは、先に [キャッシュ](/ja/core/cache) に沿って `src/services/cache.service.ts` を作ります。時間は `'1h'`、`'1 hour'`、またはミリ秒数で書けます。[キャッシュ：時間 DurationInput](/ja/core/cache#時間-durationinput) を見てください。ログインしてから SMS を送るなら、先に [認証](/ja/web/auth/) を繋ぎます。このページの demo は先に通すため、電話番号そのものを業務キーにします。HTTP サービスがまだ起動していないときは、先に [Web アプリの入口](/ja/web/) を見てください。

## パッケージを入れる

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/quota
```

キャッシュのパッケージがまだ無ければ：

```bash
pnpm add @aomex/cache
```

## サービス層にインスタンスを 1 つ作る

`store`、`limit`、`window` はすべて必須です。`src/services/` の下に `sms-quota.service.ts` を新しく作ります。

先に相対窓を使います。そのキーが初めて `consume` した時点から数え、窓の中でさらに消費しても窓は後ろへ延びず、期限で窓ごとゼロになります。「最初の呼び出しから N 分 / 時間」に向いています：

```typescript
// src/services/sms-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

export const smsQuota = new Quota({ // [!code focus:5]
  store: cache,
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

`limit: 10` は、この窓で最大 10 まで消費できるという意味です。サイト全体の SMS 送信はこのインスタンスを共有すれば足ります。

## SMS を送る：先に consume、失敗したら refund

キーは正規化してから渡します（ユーザー ID、電話番号など）。空文字は投げます。既定では 1 回に 1 減ります。枠が足りないときはその回ごと拒否し、一部だけ減らすことはしません。

`src/routers/sms.router.ts` を新しく作ります。`sendSms` は自分の SMS チャネルの代わりです。本当の実装に置き換えてください：

```typescript
// src/routers/sms.router.ts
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
    const phone = ctx.body.phone.trim();
    const gate = await smsQuota.consume(phone); // [!code focus:17]
    if (!gate.allowed) {
      // retryAfter：今の窓があとどれだけ待つか。単位はミリ秒
      return ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: '送信回数を使い切りました',
      });
    }

    try {
      await sendSms(phone, ctx.body.text);
    } catch (err) {
      await gate.refund();
      throw err;
    }

    ctx.send({ remaining: gate.remaining });
  },
});
```

起動後、同じ電話番号で `/sms/send` を連続して呼びます：

1. 最初の 10 回は成功し、応答の `remaining` は 9 から 0 まで下がるはず
2. 11 回目は **429** になるはず
3. ある回の `sendSms` が投げたら、この 1 件は戻るはず。そのあとまた送っても、無駄に 1 回減らないはず

`consume` が成功したときの戻り値：

| フィールド | 意味 |
| --- | --- |
| `allowed: true` | すでに枠を減らした。業務をしてよい |
| `remaining` | 今回を減らしたあと、あとどれだけ残るか |
| `count` | すでにどれだけ消費したか（今回を含む） |
| `refund` | この 1 件を戻す関数 |

失敗時は `{ allowed: false, retryAfter }` を返します。このときはもう下流を打ちません。

`refund()` が戻すのはこの 1 件の証憑だけです。キー全体は消さず、窓の計測もやり直させません。窓がすでに入れ替わったあとに戻しても、今のカウントはめちゃくちゃになりません。同じ証憑でもう一度 `refund()` を呼んでも何もしません。成功経路で `refund` を呼ぶ必要はありません。

先に `usage` であと何回残るかを見て、それから `consume` するかを決めないでください。2 つのリクエストが並行すると、どちらも「あと 1」と見え、一緒に業務をしてしまいます。ゲートは `consume` の戻り値だけを見ます。

## 一度に複数を減らす

既定の `consume(key)` は 1 減らします。1 回の API でポイントを 3 減らすときは、第 2 引数 `amount` を渡します。正の整数である必要があり、`limit` より大きくてはいけません。さもなければ投げます。残枠がこれだけ減らせないときは、その回ごと拒否し、少しも減らしません。

```typescript
const gate = await smsQuota.consume(userId, 3);
if (!gate.allowed) {
  return ctx.throw(429, {
    code: 'POINTS_QUOTA',
    message: 'ポイントが足りません',
  });
}
```

`limit` が 10、今すでに 8 使っているときにまた `consume(userId, 3)` すると `allowed: false` になり、使用済み回数は 8 のままです。

## 暦日、またはちょうど時：calendar

タイムゾーンの暦と揃えたいとき（例えば「上海タイムゾーンで毎日 0 時に新しい枠に切り替える」）は、`window.mode` を `'calendar'` に変えます。

| フィールド | 何をするか |
| --- | --- |
| `unit: 'day'` | そのタイムゾーンの暦日 0:00 でバケットを分け、翌日 0:00 に新しい枠へ |
| `unit: 'hour'` | そのタイムゾーンの現在のちょうど時でバケットを分け、次のちょうど時に新しい枠へ |
| `timeZone` | IANA のタイムゾーン名。例えば `'Asia/Shanghai'`。省略すると、この Quota を作った時点のプロセスのタイムゾーンに固定 |

```typescript
// src/services/daily-api-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

export const dailyApiQuota = new Quota({
  store: cache,
  limit: 1000,
  window: { // [!code focus:5]
    mode: 'calendar',
    unit: 'day',
    timeZone: 'Asia/Shanghai',
  },
});
```

別のマシンへデプロイするときは `timeZone` を明示し、サーバーのシステムタイムゾーンに頼らないでください。タイムゾーン名を間違える（例えば `'Shanghai'`）と、インスタンス作成時に投げます。

時間単位の枠は `unit` を `'hour'` に変えれば足ります。カレンダーモードは時刻になると自動で新しい枠に切り替わるので、自分で定期的にゼロにする必要はありません。

## 残りを表示する：usage

今の窓（または今の暦日 / 時間）ですでにどれだけ使い、あとどれだけ残り、あとどれだけ経ったらゼロになるかを、読み取り専用で見ます。枠は減らしません。設定画面で「今日あと N 通送れる」を出す、管理画面で使用量を見るときに使います。`consume` の代わりにはなりません。

GET は query で電話番号を受け取ります。どこから読んでも、呼び方は `await smsQuota.usage(phone)` です。次のルートを `src/routers/sms.router.ts` に足します：

```typescript
// src/routers/sms.router.ts
import { query, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { smsQuota } from '@/services/sms-quota.service';

export const router = new Router();

router.get('/sms/quota', {
  mount: [
    query({
      phone: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const view = await smsQuota.usage(ctx.query.phone.trim()); // [!code focus:6]
    ctx.send({
      count: view.count,
      remaining: view.remaining,
      resetAfter: view.resetAfter,
    });
  },
});
```

戻り値のフィールド：

| フィールド | 意味 |
| --- | --- |
| `count` | 今の窓 / 今の暦バケットですでに消費した回数 |
| `remaining` | あと消費できる回数（`limit - count`、最小は 0） |
| `resetAfter` | ゼロになるまでの残りミリ秒の見込み。相対窓でまだ誰も consume していないときは `0`。カレンダー窓では今のバケットがあとどれだけ残るか |

戻り値に `allowed` はありません。通すかどうかは `consume` だけを見ます。

先に `consume` を 1 回してから `usage` を呼ぶと、`count` は少なくとも 1、`remaining` は `limit - count` のはずです。相対窓が一度も開いていないときは、`count` は 0、`resetAfter` は 0 です。

`usage` の戻り値を丸ごと `ctx.send(view)` しても構いません：

```typescript
router.get('/sms/quota', {
  mount: [
    query({
      phone: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const view = await smsQuota.usage(ctx.query.phone.trim()); // [!code highlight]
    ctx.send(view);
  },
});
```

## 管理画面でゼロにする：reset

そのキーの今の窓（または今の暦バケット）のカウントを消します。サポートによる解除、運用による枠の再付与に使います。

```typescript
await dailyApiQuota.reset(userId);
```

`reset` の直後に `usage` すると、`count` は 0、`remaining` は `limit` に戻るはずです。すでに過ぎた過去の窓は見ません。キーが空だと投げます。

管理画面ルートの例：

```typescript
router.post('/admin/quota/reset', {
  mount: [
    body({
      userId: rule.string(),
    }),
  ],
  action: async (ctx) => {
    await dailyApiQuota.reset(ctx.body.userId); // [!code highlight]
    const view = await dailyApiQuota.usage(ctx.body.userId);
    ctx.send(view);
  },
});
```

ゼロにしたあと、`view.remaining` は当初設定した `limit` と同じはずです。本番ではこのルートに管理者の認証を付けてください。[認証](/ja/web/auth/) を見てください。

## store

枠のカウントをどこに置くか。必ず [`Caching`](/ja/core/cache) の 1 つです。

```typescript
export const smsQuota = new Quota({
  store: cache, // [!code highlight]
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

複数プロセス、複数レプリカでは同じバックエンド（よくあるのは Redis）を共有する必要があります。そうしないと各プロセスが「1 日 10 通」を持ち、総枠が膨らみます。制限、確認コードと同じインスタンスで足ります。

## limit

窓の中で消費を許す総量。`consume` は `amount` で加算し、既定では毎回 1 です。正の整数である必要があります。

```typescript
export const smsQuota = new Quota({
  store: cache,
  limit: 20, // [!code highlight]
  window: { mode: 'relative', duration: '1h' },
});
```

0、小数、負の数を書くと、インスタンス作成時に投げます。`limit` が業務が一度に減らす `amount` より小さいとき、`amount` 付きの `consume` は `allowed: false` を返すのではなく、直接投げます。

## window

枠をどの時間範囲で積み、いつゼロにするか。

| `mode` | いつ使うか |
| --- | --- |
| `relative` | そのキーが初めて消費した時点から一定時間を数え、窓の中では延長しない |
| `calendar` | あるタイムゾーンの暦日、またはちょうど時に揃える |

相対窓は `duration` が必須です：

```typescript
export const trialQuota = new Quota({
  store: cache,
  limit: 100,
  window: { mode: 'relative', duration: '1 hour' }, // [!code highlight]
});
```

カレンダー窓は `unit` が必須です。`timeZone` は明示して書くのがおすすめです。前の節のカレンダー demo を見てください。

`mode` を間違える、相対窓の時間が正でない、カレンダーの `unit` が `'hour'` / `'day'` でない、は作成時に失敗します。製品が「1 日 10 通」なのに `relative` + `'1h'` を設定すると、ユーザーは 1 時間後にまた 10 通送れ、「暦日」とは別物になります。

## keyPrefix

キャッシュで、業務ごとの枠を区別する接頭辞です。既定は `quota`。

同じ `Caching` の上で「SMS の日次枠」と「試用 API の枠」を同時に動かすときは、それぞれ別の接頭辞を使います：

```typescript
export const trialApiQuota = new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

接頭辞を変えるとデータを入れ替えたのと同じで、古い接頭辞の下でまだゼロになっていない使用量を、新しいインスタンスは読めません。公開後の改名は移行として扱うか、古い窓が自然に終わるのを待ちます。

## 制限、試行回数との役割分担

| 場面 | 何を使うか |
| --- | --- |
| API が連打される、IP / API Key でリクエスト回数を抑える | [リクエスト制限](/ja/web/security/rate-limit) |
| 同じアカウントのパスワード試行、上限に達したら冷却 | [試行回数の制限](/ja/web/security/attempt-limit) |
| 業務の時間帯枠（日次の送信、試用ポイント） | このページの `Quota` |

3 つとも共有の `Caching` に頼るので、同じインスタンスを載せられます。SMS 送信 API はよくこうします。HTTP の制限で API の連打を止め、Quota で「この電話番号は今日送りすぎ」を止め、確認コードのチャレンジは [ワンタイム確認コードチャレンジ](/ja/web/security/otp-challenge) を見てください。
