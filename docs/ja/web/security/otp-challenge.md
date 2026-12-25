---
outline: deep
---

# ワンタイム確認コードチャレンジ

登録、パスワード再設定、電話番号の変更では、たいてい SMS かメールで確認コードを送ります。先にサーバーでこのチャレンジを登録し、確認コードを生成して送り、最後にユーザーに入力してもらって照合します。照合が成功したら、この確認コードはもう使えません。

`@aomex/otp-challenge` はチャレンジの状態だけを扱います。登録、冷却、誤入力回数、それにキャッシュに保存する検証材料です。送信は担当しません。メールと SMS のチャネルは自分で繋ぎます。データは共有の [`Caching`](/ja/core/cache) に置きます。キャッシュに確認コードの平文は置かず、サーバーの鍵で計算した検証値だけを置きます。平文の確認コードは発行に成功したとき一度だけ返り、送信に使います。

組み合わせの根にまだ `cache` が無いときは、先に [キャッシュ](/ja/core/cache) に沿って作ります。本番では Redis をよく使い、複数マシンで冷却と「確認コードは 1 回だけ使える」を共有します。サーバー側の鍵を用意します。以下では **pepper** と呼びます。環境変数に置きます。例えば `.env` の `OTP_PEPPER`。リポジトリに書かず、`123456` のような推測しやすい値も使いません。クライアント IP は `ctx.request.ip` から来るので、先に [proxyIP](/ja/web/#proxyip) を設定します。時間は `'10 minutes'`、`'90s'`、またはミリ秒数で書けます。[キャッシュ：時間 DurationInput](/ja/core/cache#時間-durationinput) を見てください。HTTP サービスがまだ起動していないときは、先に [Web アプリの入口](/ja/web/) を見てください。

## パッケージを入れる

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/otp-challenge
```

キャッシュのパッケージがまだ無ければ：

```bash
pnpm add @aomex/cache
```

## サービス層にインスタンスを 1 つ作る

`src/services/otp.service.ts` で一度作り、サイト全体で共有します。最小設定は **`store` + `pepper`** だけで足ります。ほかのオプションには既定値があり、あとから項目ごとに変えます。

`payload` には `action` フィールドが必須で、「登録」か「パスワード再設定」かを分けます。検証が成功したら、渡した `action` に合わせて絞り込んだ型が得られます。

```typescript
// src/services/otp.service.ts
import { OtpChallenge } from '@aomex/otp-challenge';
import { cache } from '@/services/cache.service';

type OtpPayload =
  | { action: 'register' }
  | { action: 'reset-password'; userId: number };

export const otp = new OtpChallenge<OtpPayload>({ // [!code focus:4]
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

ローカルで起動する前に、プロセスが `OTP_PEPPER` を読めることを確認します。スキャフォールドはよく `--env-file-if-exists=.env` を使います。Node を直接走らせるなら、先に今のシェルでこの変数を export します。pepper が空、または空白だけだと、インスタンス作成時に投げ、アプリは起動しません。

既定：チャレンジは **10 分**生きる、同じメール / 電話番号への 2 回の発行は少なくとも **90 秒**空ける、1 回のチャレンジで誤入力は最大 **5** 回、確認コードは **6** 桁の数字。

## 3 段で通す：create → issue → verify

`create` はチャレンジを登録します。この時点ではまだ使える確認コードは無く、`challengeId` が得られます。`issue` はこの配信先の冷却を占有し、数字のコードを生成します。成功したときだけ平文の `code` を返します（この一度だけ取れます）。`verify` は確認コードと場面を照合します。成功するとこのチャレンジは消費され、二度は使えません。

先に「登録用の確認コードを送る」を作ります。`src/routers/auth.router.ts` を新しく作ります。`sendMail` は自分の送信関数に置き換えてください：

```typescript
// src/routers/auth.router.ts
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { otp } from '@/services/otp.service';
import { sendMail } from '@/services/mail.service';

export const router = new Router();

router.post('/auth/register/send-code', {
  mount: [
    body({
      email: rule.email(),
    }),
  ],
  action: async (ctx) => {
    const email = ctx.body.email.trim().toLowerCase();
    const { challengeId } = await otp.create({ // [!code focus:16]
      destination: email,
      ip: ctx.request.ip,
      payload: { action: 'register' },
    });

    const issued = await otp.issue(challengeId);
    if (!issued.ok) {
      // cooling_down / challenge_not_found：外にはまとめて「しばらくしてから再試行」
      // カウントダウンには issued.cooldown（ミリ秒）を使う
      return ctx.throw(429, { code: 'OTP_COOLDOWN', message: 'しばらくしてから再試行してください' });
    }

    await sendMail(email, issued.code); // 平文の確認コードはログに書かない
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

続けて「確認コードを提出する」：

```typescript
router.post('/auth/register/verify-code', {
  mount: [
    body({
      challengeId: rule.string(),
      code: rule.string(),
    }),
  ],
  action: async (ctx) => {
    const result = await otp.verify(ctx.body.challengeId, { // [!code focus:16]
      code: ctx.body.code,
      expected: {
        action: 'register',
        ip: ctx.request.ip, // 登録時に IP を結んだなら、ここも同じである必要がある
      },
    });

    if (!result.ok) {
      // reason はログと分岐用。外には一件ずつ返さず、探られないようにする
      return ctx.throw(400, { code: 'OTP_INVALID', message: '確認コードが無効です' });
    }

    // このとき result.payload.action の型はすでに 'register'
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

`registerUser` は自分の登録処理に置き換えてください。ローカルでまだメールを繋いでいないときは、自分だけが見られる開発ログに確認コードを一時的に出してよいです。平文のコードをブラウザへ返さないでください。

こう受け入れするのがおすすめです：

1. `POST /auth/register/send-code` が成功したとき、JSON に `challengeId` と `cooldown`（既定ではだいたい `90000` ミリ秒）がある
2. 90 秒以内に同じメールへもう一度送ると **429** になるはず
3. 誤った確認コードを提出すると **400** になるはず
4. 正しい確認コードを提出すると成功するはず。同じ `challengeId` をもう一度提出すると失敗するはず（すでに使った）
5. 既定の 10 分を過ぎて提出しても失敗するはず

`issue` が失敗したとき：`reason` が `'cooling_down'` ならまだ冷却中。`'challenge_not_found'` ならチャレンジが存在しない、または期限切れ。どちらの失敗にも `cooldown` のミリ秒数が付き、フロントがカウントダウンしやすくなります。

ブラウザ IP が無い場面（キュー、コマンドライン）では、`create` 時に明示的に `ip: null` を渡します。このとき `verify` の `expected` に `ip` を付けてはいけません。付けると失敗します。

`verify` の第 2 引数：

| フィールド | 必須 | 何をするか |
| --- | --- | --- |
| `code` | はい | ユーザーが入力した平文の確認コード。文字列を使う |
| `expected.action` | はい | `create` 時の `payload.action` と一致する必要がある |
| `expected.destination` | いいえ | 渡すときは登録した配信先と一致する必要がある（同じ正規化） |
| `expected.ip` | いいえ | IP を登録したときは同じ値を渡す必要がある。渡し忘れても失敗する |

`destination` を省略すると配信先の照合はしませんが、成功結果には `result.destination` が残ります。

## view

あるチャレンジを読み取り専用で見ます。発行も検証も消費もしません。戻り値に確認コードも、キャッシュ内の検証材料も含みません。チャレンジが存在しない、または期限切れのときは `null` を返します。

```typescript
router.get('/auth/otp/:challengeId', {
  action: async (ctx) => {
    const view = await otp.view(ctx.params.challengeId); // [!code highlight]
    if (!view) {
      return ctx.throw(404, 'チャレンジが存在しないか、期限切れです');
    }
    ctx.send({
      status: view.status,
      destination: view.destination,
      action: view.payload.action,
    });
  },
});
```

`status` が `'pending'` なら、すでに `create` しただけで、まだ成功した `issue` が無い。`'issued'` なら、使える確認コードをすでに発行した、という意味です。本番ではこの読み取り専用 API を匿名ユーザーに公開しないでください。`challengeId` で配信先を探られることがあります。調査のときはサーバーで直接 `view` を呼べばよく、公開ルートにする必要はありません。

## isCoolingDown と cooldownRemaining

ある配信先がまだ発行の冷却中か、残り何ミリ秒かを照会します。冷却中でないとき、残り時間は `0` です。

```typescript
const cooling = await otp.isCoolingDown(email);
const remainMs = await otp.cooldownRemaining(email);
ctx.send({ cooling, remainMs });
```

発行に成功した直後に照会すると、`cooling` は `true`、`remainMs` は `otp.cooldown` に近いはずです。

## cooldown と ttl

インスタンス上の `otp.cooldown`、`otp.ttl` は、解析後のミリ秒数です。`'90s'` を渡すと、ここで読めるのは `90000` です。偽の送信、フロントのカウントダウンは、この 2 つの数字を直接使えます。

```typescript
ctx.send({
  cooldown: otp.cooldown,
  ttl: otp.ttl,
});
```

## touchCooldown

確認コードは発行せず、この配信先に冷却だけを書きます。リスク判定が「今日はもう送れない」としたとき、またはテスト環境で本当の SMS を飛ばすときに使い、API の連打を避けます。すでに冷却中にもう一度呼んでも、冷却時間は延びず、今の残りミリ秒だけを返します。

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

偽の成功経路で `issue` も `touchCooldown` もしないと、攻撃者は送信 API を止めずに打てます。`touchCooldown` は、すでにある誤入力回数を消しません。

## delete

このチャレンジと、その誤入力カウントを消します。この配信先の冷却は解除しません。ユーザーが手続きを取り消したとき、またはこのチャレンジを無効にすると決めたときに呼びます。

```typescript
await otp.delete(challengeId);
const view = await otp.view(challengeId);
// view は null のはず。同じメールが直前にコードを発行していれば、まだ冷却中のことがある
```

## store

チャレンジ、誤入力回数、発行の冷却は、この [`Caching`](/ja/core/cache) に置きます。組み合わせの根のあの `cache` を渡します。複数プロセスでは同じバックエンドを共有する必要があります。そうしないと A マシンで出したコードを B マシンでは検証できず、冷却も本機だけで効きます。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

ローカルの単体テストは memory でよいです。本番でも memory のまま「クラスタ全体の冷却」として調べると、制限が壊れたと思い込みます。

## pepper

サーバー側の鍵です。キャッシュが漏れても pepper が漏れていなければ、攻撃者は短い確認コードをオフラインで総当たりしにくいです。環境変数や鍵管理から注入します。`issue` はいつも今のこの pepper で新しい検証値を書きます。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

pepper をリポジトリに直書きしないでください。鍵を輪番するとき、この 1 本だけ変えて下の `previousPeppers` を設定しないと、すでに送り、ユーザーがまだ入力していない確認コードがすべて失敗します。

## previousPeppers

pepper を輪番するときの古い鍵のリストです。`verify` だけが「今の pepper → 古い鍵」の順で試します。`issue` はやはり今の鍵だけを使います。渡さないときは、今の pepper でしか検証できません。

すでに `OTP_PEPPER` を変えたが、本番には期限切れでなく、古い鍵で発行したチャレンジが残っているときは、古い鍵をリストに入れます。移行期間が終わったら、リストから外します。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

リストの各項目は空文字や空白だけではいけません。今の `pepper` と同じ項目は無視されます。古い鍵を設定せずに新しい鍵へ直接替えると、古いチャレンジはすぐにすべて検証できなくなります。

## ttl

チャレンジがキャッシュで生きられる時間。期限が過ぎると `view` は `null`、`verify` は失敗します。既定は `'10 minutes'`（インスタンス上の `otp.ttl` は `600000`）。正の時間である必要があります。

SMS の遅延が大きく、ユーザーの入力が遅いときは `'15 minutes'` まで少し大きくしてよいです。確認コードを早く無効にしたいときは少し小さくできます。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

1 回の `create` に自分の `ttl` も渡せます。効くのはこのチャレンジだけで、後述します。

## cooldown

同じ配信先で 2 回発行するあいだの最短間隔です。`issue` と `touchCooldown` はどちらもこの冷却を占有し、占有したあとはもう一度呼んでも延長できません。既定は `'90s'`（`otp.cooldown` は `90000`）。正の時間である必要があります。

キャリアの制限が厳しい、連打が怖いときは `'2 minutes'` まで大きくできます。製品が 60 秒で再送を求めるなら `'60s'` と書き、フロントのカウントダウンを `issued.cooldown` に揃えます。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

冷却は配信先ごとに計算します。ユーザーが「再送信」を連打すると、冷却の失敗になります。

## maxAttempts

このチャレンジで何回まで誤入力できるか。`challengeId` ごとに数えます。既定は `5` で、正の整数である必要があります。

6 桁のコードに 5 回なら、普通は足ります。桁を 4 に下げるなら、同時に回数を締めるか、`ttl` を短くします。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

回数を使い切ったあと、また提出しても失敗するだけです。ユーザーがやり直すには、もう一度 `create` + `issue` が必要で、冷却の制限も残ります。成功した `issue` は、そのチャレンジにすでにある誤入力回数を消し、冷却が終わったあとの再送を楽にします。`maxAttempts` を「各電話番号が 1 日に合計何回」と理解しないでください。日次の枠は [時間帯の業務枠](/ja/web/security/quota) を使います。

## codeLength

数字の確認コードは何桁か。既定は `6`。許される範囲は **4〜12** の整数で、範囲外だと作成時に投げます。

既定では先頭のゼロを付けません（先頭は 1〜9）。誰かが確認コードを数値として扱い、`000042` を `42` にしてしまうのを避けるためです。製品が固定の n 桁で先頭ゼロを許すなら、下の `leadingZero` を開きます。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

桁が短いほど、より厳しい `maxAttempts`、`cooldown`、`ttl` と組み合わせます。

## leadingZero

確認コードが `0` で始まることを許すか。既定は `false`。このとき 6 桁のコードに `000042` のような形は出ません。

`true` にすると、先頭ゼロ付きのコードが出ることがあります。ルートでは `rule.string()` で受け、number は使わず、`Number(code)` もしないでください。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

ほとんどの SMS / メールの場面は既定のままで足ります。

## keyPrefix

キャッシュで、確認コードの業務を区別する接頭辞です。既定は `otp-challenge`。

同じ `Caching` の上で、互いに無関係な 2 組の確認コード業務（例えばログインの確認コードと決済の確認コード）を動かすときは、それぞれ別の接頭辞を使います：

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

接頭辞を変えるとデータを入れ替えたのと同じで、古い接頭辞の下でまだ期限切れでないチャレンジを、新しいインスタンスは読めません。公開後の改名は移行として扱うか、古いチャレンジが自然に期限切れになるのを待ちます。

## create の引数

`create` はまだ発行していないチャレンジを 1 件登録し、`{ challengeId }` を返します。

### destination

配信先（メール、電話番号など）。先に正規化してから渡します。メールは小文字にして空白を除き、電話番号は国番号を揃えます。空文字や空白だけだと投げます。冷却は配信先ごとに計算します。同じ論理上の宛先には、いつも同じ正規化結果を渡す必要があります。そうしないと冷却は形だけになります。

### payload

業務のペイロードで、判別できる `action` が必須です。パスワードなどの機微なフィールドを payload に入れないでください。キャッシュに入ります。検証が成功したら、`result.payload` で登録時に書いたデータを取り出せます。

### ip

ブラウザからのリクエストがあるときは `ctx.request.ip` を渡します。キュー、コマンドラインなど IP が無い場面では、明示的に `null` を渡します。IP を登録したあと、`verify` は同じ `expected.ip` を付ける必要があります。

### ttl

任意。このチャレンジの生存時間だけを変え、インスタンスの既定値も冷却も変えません。

```typescript
const { challengeId } = await otp.create({
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // [!code highlight]
});
```

`ttl` を省略すると、構築時のインスタンス既定値を使います。

## verify の失敗理由（サーバーだけが見る）

失敗時は `{ ok: false, reason }` を返します。`reason` を端末のユーザーへそのまま返さないでください。外には「確認コードが無効です」にまとめれば足ります。

| reason | 意味 |
| --- | --- |
| `challenge_not_found` | 存在しない、期限切れ、または成功後に消費済み |
| `code_not_issued` | まだ発行待ち：`create` だけ、または `touchCooldown` の偽成功だけ |
| `invalid` | 確認コードが違い、まだ `maxAttempts` に達していない |
| `action_mismatch` | 場面が登録時と一致しない |
| `destination_mismatch` | `expected.destination` を渡したが、登録と一致しない |
| `ip_mismatch` | IP の束縛が通らなかった |
| `too_many_attempts` | このチャレンジの誤入力回数が満杯 |

チャレンジがまだ発行されていないときは、`action` や IP が違っても先に `code_not_issued` を返し、別人が違う失敗理由でチャレンジの内容を探れないようにします。

サーバーのログには `reason` を残してよいです。「ユーザーが間違えた」と「チャレンジの期限切れ」を分けやすくします：

```typescript
if (!result.ok) {
  logger.info({ reason: result.reason }, 'otp verify failed');
  return ctx.throw(400, { code: 'OTP_INVALID', message: '確認コードが無効です' });
}
```

1 日の送信上限は [時間帯の業務枠](/ja/web/security/quota) を見てください。ログインセッションは [Session ストラテジー](/ja/web/auth/auth-session-strategy) を見てください。本当の IP は [proxyIP](/ja/web/#proxyip) を見てください。
