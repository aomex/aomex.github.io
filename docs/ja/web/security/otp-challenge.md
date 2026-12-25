---
outline: deep
---

# ワンタイムコード挑戦

登録、パスワード再設定、電話番号の変更などでは SMS / メールの確認コードが必要です：挑戦を登録し、平文コードを発行して送信し、最後に検証して消費します。`@aomex/otp-challenge` が管轄するのは**挑戦の状態**（キャッシュ上の登録、冷却、失敗回数、HMAC）だけで、**送信はしません**——メール / SMS は自分でつなぎます。

```bash
pnpm add @aomex/otp-challenge
```

共有の [`Caching`](/ja/core/cache)（本番では Redis が多い）と、サーバー側の **pepper**（HMAC 秘密）が必要です。キャッシュにはハッシュだけを置き、平文コードは `issue` 成功時に一度だけ返ります。

## コンポジションルートで 1 インスタンス

サービス層（または `src/services`）で 1 回作り、サイト全体で使い回します。まず動かす最小構成は **`store` + `pepper`** だけで足ります。残りは既定値あり——次の節で 1 項目ずつ設定します。

```typescript
// src/services/otp.service.ts
import { OtpChallenge } from '@aomex/otp-challenge';
import { cache } from '@/services/cache.service';

type OtpPayload =
  { action: 'register' } | { action: 'reset-password'; userId: number };

// [!code focus:4]
export const otp = new OtpChallenge<OtpPayload>({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
});
```

`payload` は `action` でシナリオを分けます。`verify` では渡す `expected.action` で型を狭めます。

## 3 段階：create → issue → verify

1. **`create`**：挑戦を登録（まだ使えるコードは無い、`status: 'pending'`）、`challengeId` を得る
2. **`issue`**：その destination の冷却を取り、数字コードを生成してハッシュ保存；成功時のみ平文 `code` を返す（この瞬間だけ）
3. **`verify`**：コードと `expected` を照合；成功すれば挑戦を消費（キー削除）

登録用コードの送信：

```typescript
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
    // [!code focus:18]
    const { challengeId } = await otp.create({
      destination: ctx.body.email,
      ip: ctx.request.ip,
      payload: { action: 'register' },
    });

    const issued = await otp.issue(challengeId);
    if (!issued.ok) {
      // cooling_down / challenge_not_found：クライアントには「後で再試行」に統一；残り時間は issued.cooldown
      ctx.throw(429, {
        code: 'OTP_COOLDOWN',
        message: 'しばらくしてから再度お試しください',
      });
    }

    await sendMail(ctx.body.email, issued.code); // 平文コードをログに書かない
    ctx.send({ challengeId, cooldown: issued.cooldown });
  },
});
```

検証：

```typescript
router.post('/auth/register/verify-code', {
  mount: [
    body({
      challengeId: rule.string(),
      code: rule.string(),
    }),
  ],
  action: async (ctx) => {
    // [!code focus:12]
    const result = await otp.verify(ctx.body.challengeId, {
      code: ctx.body.code,
      expected: {
        action: 'register',
        ip: ctx.request.ip, // create で IP を紐付けた場合、ここも同じであること
      },
    });

    if (!result.ok) {
      // reason はログ / 分岐用；列挙対策のため reason をそのままクライアントに返さない
      ctx.throw(400, { code: 'OTP_INVALID', message: '確認コードが無効です' });
    }

    // result.payload.action は 'register' に狭まる
    await registerUser(result.destination);
    ctx.send({ ok: true });
  },
});
```

ブラウザ IP が無い（キュー、CLI）場合は `create` で `ip: null`；そのとき `verify` の `expected` に **ip を付けない**——付けると `ip_mismatch` になります。

`verify` の第 2 引数：`code` はユーザー入力の平文（文字列）；`expected.action` は必須；`expected.destination` / `expected.ip` は任意——渡した場合は `create` 登録と一致すること（destination は同じ正規化）。destination を省略すれば照合をスキップし、成功時も `result.destination` は得られます。

## 送信しないときの見せかけ成功：touchCooldown

リスクで「本日分は枯渇」やテストで実 SMS を飛ばさないときも、destination に冷却を書いて連打を防ぎます。**`touchCooldown`**：`issue` と同様 `setIfNotExists` で冷却を取りますが、**コードは発行せず**失敗回数も**消しません**。既に冷却中なら残り時間を維持し、連続呼び出しで延長しません。

```typescript
if (skipSend) {
  const cooldown = await otp.touchCooldown(email); // [!code highlight]
  ctx.send({ challengeId, cooldown });
  return;
}
```

冷却の確認：`isCoolingDown(destination)` / `cooldownRemaining(destination)`。インスタンスの `otp.cooldown` / `otp.ttl` は既定のミリ秒値で、見せかけ成功の応答を揃えるのに使えます。

`view(challengeId)` は読み取り専用の挑戦ビュー（ハッシュ不含；無い／期限切れは `null`）——発行・検証・消費はしません。`delete(challengeId)` は挑戦と失敗回数を削除し、destination 冷却は**動かしません**。

## コンストラクタ引数：1 項目ずつ

### store（必須）

**役割：** 挑戦、失敗回数、destination 冷却はすべてこの共有 [`Caching`](/ja/core/cache) に載ります。マルチプロセス / 複数レプリカでは同じバックエンド（多くは Redis）が必須——そうでないと冷却と「1 コード 1 回」は 1 台だけで効きます。

**書き方：** コンポジションルートで `new Caching(adapter)` し、`store` に渡す——Session / Abuse と**同じインスタンス**にし、別の memory を立てないこと。

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';
import { OtpChallenge } from '@aomex/otp-challenge';

const cache = new Caching(new CacheRedisAdapter({/* … */}));

export const otp = new OtpChallenge({
  store: cache, // [!code highlight]
  pepper: process.env['OTP_PEPPER']!,
});
```

ローカル単体テストでは memory で可。本番で Redis に差し替えずクラスタ全体の冷却を期待すると、レート制限が壊れたように見えます。

### pepper（必須）

**役割：** サーバー側 HMAC 秘密。キャッシュに載るのはハッシュだけで平文ではありません。Redis が漏れても pepper が守られていれば、短いコードのオフライン総当たりは困難です。

**書き方：** 環境変数やシークレット管理から注入（`process.env` はブラケット記法）。空文字・空白のみは構築時に例外。`issue` は**常に**現在の `pepper` で新ハッシュを書きます。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!, // [!code highlight]
});
```

::: warning
リポジトリに pepper を直書きしたり、推測しやすい弱い値にしないこと。ローテーション時は `previousPeppers` なしで唯一の鍵だけ差し替えないでください——移行期間中、既発行で未検証のコードはすべて失敗します。
:::

### previousPeppers

**役割：** pepper ローテーション時の**移行用旧鍵リスト**。`verify` のみが「現在の pepper → 旧鍵」の順で試行；`issue` は現在鍵のみ。空・空白のみの項目は不可；現在 `pepper` と同じ項目は無視。比較は全鍵を試してから返すため、「何番目の鍵が当たったか」のタイミング差を抑えます。

**いつ使う：** `OTP_PEPPER` を変更したが、旧鍵で発行された未期限挑戦がまだ残っているとき。移行が終わったらリストから旧鍵を外します。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  previousPeppers: [process.env['OTP_PEPPER_PREV']!], // [!code highlight]
});
```

未設定なら現在鍵だけが通る——鍵を変えた瞬間、旧挑戦はすべて失敗します。

### ttl

**役割：** 挑戦がキャッシュに残る時間（登録から自動消失まで）。既定 **`10 minutes`**。ミリ秒または `'10m'` / `'15 minutes'` などの [`DurationInput`](/ja/core/cache#期間-durationinput)。0 以下は構築時に例外。

**いつ変える：** SMS 遅延や入力が遅い → やや長く（例 `'15 minutes'`）；セキュリティ重視で早く無効化 → やや短く。インスタンスの `otp.ttl` は解決後のミリ秒です。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  ttl: '15 minutes', // [!code highlight]
});
```

単一の `create` では独自の `ttl` を渡せます（その挑戦だけ）——下記 [create の引数](#create-の引数) を参照。

### cooldown

**役割：** 同一 `destination`（メール / 電話）で**発コード**する最短間隔。`issue` と `touchCooldown` はどちらも `setIfNotExists` で冷却鍵を取る——**取ったあと延長できない**；冷却中に再呼び出ししても残り時間を読むだけ。既定 **`90s`**、0 より大きいこと。

**いつ変える：** キャリア制限や濫用懸念 → 長く（例 `'2 minutes'`）；プロダクトが「60 秒で再送」→ `'60s'` とし、UI カウントダウンを `issued.cooldown` / `otp.cooldown` に合わせる。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  cooldown: '60s', // [!code highlight]
});
```

冷却は destination 単位で、**challengeId 単位ではありません**。「再送信」連打は `cooling_down`；見せかけ送信は必ず `touchCooldown`、さもないと枠枯渇後も実 SMS 経路を叩かれる可能性があります。

### maxAttempts

**役割：** **1 挑戦**あたりの検証失敗上限（`challengeId` 単位、destination ではない）。既定 **`5`**、正の整数。ハッシュ比較**前**に枠を取る——超過は `too_many_attempts` で比較コストをかけない。`issue` 成功時はその挑戦の失敗カウントをクリア（冷却後の再発行向け）。

**いつ変える：** 6 桁は空間が大きく既定 5 で足りることが多い。`codeLength` を 4 に下げるなら回数を**絞る**か `ttl` を短くする。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  maxAttempts: 3, // [!code highlight]
  codeLength: 4,
});
```

枯渇後は同じ挑戦で検証しても `too_many_attempts` のみ——ユーザーは `create` + `issue` をやり直し（冷却の制約あり）。`maxAttempts` を「1 日あたりの電話番号全体」ではない——日次枠は業務層で実装してください。

### codeLength

**役割：** 数字コードの桁数。既定 **`6`**、**4～12**（整数）。既定では**先頭ゼロなし**（先頭 1～9、一様に `10^(n-1) … 10^n - 1`）——JSON / 数値検証で `000042` が `42` になるのを避けます。固定 n 桁で先頭ゼロを含めたいときは下の `leadingZero` を有効にします。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 8, // [!code highlight]
});
```

桁が短いほど `maxAttempts` / `cooldown` / `ttl` を厳しく。4～12 外は構築時に例外。

### leadingZero

**役割：** 先頭ゼロを許すか。既定 **`false`**：常に n 桁で先頭は 0 以外。**`true`** のとき `0 … 10^n - 1` から一様に取り左ゼロ埋め（例 `000042`）——ルートでは `rule.string()` で受け、`Number(code)` は使わないこと。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  codeLength: 6,
  leadingZero: true, // [!code highlight]
});
```

多くの SMS / メールでは既定のままで足ります。製品が「常に n 桁表示（先頭ゼロ含む）」を要求するときだけ有効にしてください。

### keyPrefix

**役割：** キャッシュ鍵の接頭辞片、既定 **`otp-challenge`**。内部で `challenge` / `attempts` / `cooldown` などを連結。同一 `Caching` 上で無関係な OTP 業務を並走させる、他モジュールとの衝突が心配なときは独自接頭辞に。

```typescript
export const otp = new OtpChallenge({
  store: cache,
  pepper: process.env['OTP_PEPPER']!,
  keyPrefix: 'otp-login', // [!code highlight]
});
```

接頭辞変更は別鍵空間——旧接頭辞の未期限挑戦は新インスタンスから見えません。リネームは移行扱いか、旧 TTL が切れるまで待つ。

## create の引数

`create` は未発行（`pending`）の挑戦を登録し `{ challengeId }` を返します。

### destination

配送先（メール、電話など）——**あなた**が正規化してから渡す（大小文字、国番号、空白除去）。空文字は例外。冷却鍵は destination のハッシュ——同一論理宛先には常に同じ正規化文字列を渡さないと冷却が無意味になります。`verify` で `expected.destination` を渡して二重確認できます；不一致は `destination_mismatch`、省略すれば照合をスキップします。

### payload

業務ペイロード；判別可能な `action` が**必須**（リテラルユニオン推奨）。`verify` で `expected.action` を渡すと、成功時の `payload` がその action に狭まります。パスワード等の秘密は payload に入れない——キャッシュに載ります。

### ip

クライアント IP の紐付け。ブラウザリクエストでは `ctx.request.ip`（先に [`proxyIP`](/ja/web/#proxyip) を設定）；キュー / CLI など IP 無しは明示的に **`null`**。IP を登録したら `verify` の `expected.ip` も同じ（省略も失敗）；登録が `null` なのに `expected.ip` を渡すと `ip_mismatch`。

### ttl（任意、インスタンス既定の上書き）

**この 1 回**の挑戦の生存だけ延ばす / 短くする；インスタンス既定や cooldown には影響しません。

```typescript
const { challengeId } = await otp.create({
  // [!code focus:8]
  destination: email,
  ip: ctx.request.ip,
  payload: { action: 'reset-password', userId },
  ttl: '20 minutes', // 今回だけ長く；省略時はコンストラクタの ttl
});
```

## verify の reason（内部用）

失敗は `{ ok: false, reason }`。**reason をエンドユーザーにそのまま返さない**（列挙対策では汎用の失敗メッセージに統一）：

| reason                                                     | 意味                                                                       |
| ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| `challenge_not_found`                                      | 無い、期限切れ、または成功後に消費済み                                     |
| `code_not_issued`                                          | まだ `pending`（create 後 issue 未成功；touchCooldown のみの見せかけ含む） |
| `invalid`                                                  | コード誤り、`maxAttempts` 未満                                             |
| `action_mismatch` / `destination_mismatch` / `ip_mismatch` | 登録内容と不一致                                                           |
| `too_many_attempts`                                        | 失敗回数上限（ハッシュ比較前に判定し、余計な計算を省く）                   |

発行前は action / IP が違っても `code_not_issued` を返し、reason で挑戦内容を探られないようにします。

## 次のステップ

- 共有キャッシュ：[キャッシュ](/ja/core/cache)（`setIfNotExists` / `setIfExists`）
- ログインセッション：[Session ストラテジー](/ja/web/auth/auth-session-strategy)
- 認証の入口：[Auth](/ja/web/auth/)
- エラー封筒：[エラー形式](/ja/web/errors)
