---
outline: deep
---

# クロスオリジン CORS

ブラウザ上のフロントから API を合法に叩けるようにする。開発で前後端が別ポートならプリフライトが要る。本番では「許可する origin を絞る」。Cookie が要るときは credentials も合わせる。

```bash
pnpm add @aomex/cors
```

## routers の前に載せる

`cors()` はミドルウェア段階で `Access-Control-*` 応答ヘッダを書き、ブラウザがクロスオリジンでボディを読めるようにする。`routers` の**前**が必須——全応答（4xx/5xx 含む）に付く。後ろだとプリフライトは通っても業務エラー時にボディが読めない。

```typescript
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    cors(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
CORS を routers の**後ろ**に載せると、404 や検証 422 にヘッダが無く、ブラウザの「クロスオリジン」が真因を隠す。
:::

ローカルで前後端が別ポートで** Cookie を使わない**なら、引数なし `cors()` が Origin を反射するので多くは足りる。クロスオリジンで Cookie を載せる（[Session](/ja/web/auth/auth-session-strategy)）なら本番ドメインを `origin` に書く（ローカルは `allowLocalhost` で加算可）。次の節。

`cors()` は通常の WebMiddleware を返し、ctx に新フィールドは載せない。action はいつもどおり。クロスオリジンは応答ヘッダで解決。成功時ブラウザで `Access-Control-Allow-Origin` が見える。Cookie ありでは `Access-Control-Allow-Credentials: true` も要り、**`origin: '*'` は不可**。`Origin: null` には CORS を付けない（サンドボックスが偽造できる）。

## Cookie ログイン：許可元は明示必須

`credentials: true`（または関数が `true` を返す）のとき：

- **許可元を明示**：本番ドメインは `origin` に書く（特定ドメイン、許可リスト / ワイルドカード、または具体 origin を返す関数）；ローカルは `allowLocalhost: true` を足し、localhost を業務許可リストに入れない。両方無いと throw
- 引数なし `cors()` の既定反射に**依存しない**——欠けると作成時やリクエスト時に即 throw
- **`origin: '*'` は禁止**（ブラウザもこの組み合わせを認めない）

フロントが `Authorization` や `x-csrf-token` も送るなら `allowHeaders` で許可。`X-Request-Id` などを JS で読みたいなら `exposeHeaders`。

```typescript
cors({
  origin: 'https://app.example.com', // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'],
  exposeHeaders: ['X-Request-Id'],
});
```

::: warning
credentials を ON にして `origin` も `allowLocalhost` も無い、または origin を `*` にすると、起動しないかリクエストで throw——「任意 Origin を反射 + Cookie」の危険な既定を防ぐため。
:::

Session では [CSRF](/ja/web/security/csrf) も載せ、フロントの `fetch` は `credentials: 'include'`。一連の流れは [Session 戦略](/ja/web/auth/auth-session-strategy)。

## 複数フロントの許可リスト

アプリと管理画面が別ドメインなら、`origin` に配列を渡せる。ヒット時だけリクエストの Origin を書き戻し、外れれば CORS 無効相当。文字列と配列は同じ照合：`*` が無ければ完全な Origin の**厳密**一致（URL 正規化のあと `url.origin` を比較）。

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

関数でリクエストごとに具体 origin を返すことも（許可リストに入ったときだけ書き戻し；`undefined` は CORS 無効）：

```typescript
cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
});
```

## サブドメインのワイルドカード

親ドメインを環境で共有するとき、子ドメインを全部書かなくてよい。`origin` の文字列または配列に `*` を置ける。`*` は**ラベルを一つまるごと**占め（両側が境界）、`.` 以外の連続文字にマッチ——例: `*.example.com` は `https://app.example.com` を通すが、apex の `https://example.com` や多段の `https://a.b.example.com` には**当たらない**（多段は `*.*.example.com`）。

- パターンに `://` **なし**：hostname のみ（プロトコル / ポートは問わずホストが合えば可）
- パターンに `://` **あり**：完全な Origin（プロトコルとポートも一致）
- `*example.com` のような連結は決してヒットしない；リテラル `*` は `Access-Control-Allow-Origin: *` 固定で、資格情報ありでは不可

```typescript
// [!code focus:4]
cors({
  origin: ['https://app.example.com', '*.example.com'], // [!code highlight]
  credentials: true,
});
```

ワイルドカードだけの文字列でも可（ヒット時は同じくリクエスト Origin を書き戻し）：

```typescript
cors({
  origin: '*.example.com', // [!code highlight]
  credentials: true,
});
```

## ローカル開発 allowLocalhost

本番ドメインは引き続き `origin` に書く。業務許可リストに `http://localhost:5173` を入れたくないとき、さらに **`allowLocalhost`**（既定 `false`）。ON にすると hostname が `localhost` / `*.localhost` / `127.0.0.1` / `::1`（`http:` / `https:` のみ、任意ポート）の Origin を書き戻す。本機用の加算であり、本番 `origin` の**代替ではない**——本番ドメインを欠いたまま本機スイッチだけに頼ると、実環境のクロスオリジン Cookie は落ちる。

本番では本機スイッチを必ず切る——環境変数で分岐（`process.env` は添字で）：

```typescript
// [!code focus:5]
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
});
```

`origin: ''`（または関数が空文字を返す）は明示無効で、allowLocalhost は重ねない。

## プリフライトキャッシュと許可メソッド

**`maxAge`** は `Access-Control-Max-Age`：ブラウザがプリフライト結果をキャッシュする秒数。既定 `3600`。ローカルで CORS 設定を変えたのに OPTIONS が古いままなら `-1` でプリフライトキャッシュを切り、毎回 OPTIONS：

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
});
```

本番ではプリフライトキャッシュを長くして OPTIONS を減らす：

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
});
```

読み取り + 投稿だけ開くなら **`allowMethods`** で絞る（既定は GET/HEAD/QUERY/PUT/POST/DELETE/PATCH）。配列でもカンマ区切り文字列でも可：

```typescript
cors({
  origin: allowlist,
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

## 分離コンテキストと Private Network Access

SharedArrayBuffer など「クロスオリジン分離」ページが要るとき **`secureContext`**（`Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` を付与）。パブリックページがユーザーのイントラネット上のデバイス上の API（Chrome Private Network Access）にアクセスするとき **`privateNetworkAccess`**。普通の業務 API では**開かなくてよい**。

```typescript
cors({
  // [!code focus:5]
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true,
  privateNetworkAccess: true,
});
```

| 環境                    | 推奨                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| ローカル（Cookie なし） | 引数なし `cors()`                                                                                                           |
| ローカル（Session）     | 本番ドメインを `origin` に + `allowLocalhost: true`（または一時的に localhost origin を直書き）；CORS 調整時は `maxAge: -1` |
| 本番                    | `origin` にドメイン / ワイルドカード / 許可リスト；`allowLocalhost` は OFF；資格情報ありでは既定反射を使わない              |

Web API だけ直してドキュメントサイト / Swagger / 管理画面の origin を忘れると、そちらでプリフライトが落ちる。

## 次のステップ

- Cookie ログインの一連：[Session 戦略](/ja/web/auth/auth-session-strategy)
- 書き込みリクエストの偽造防止：[CSRF](/ja/web/security/csrf)
- mount 順と玉ねぎモデル：[ミドルウェア](/ja/core/middleware)
- セキュリティ応答ヘッダ（CORS と並べがち）：[Helmet](/ja/web/security/helmet)
- サイト全体の観測：[HTTP アクセスログ](/ja/web/middleware/access-log)
