---
outline: deep
---

# CSRF 対策

ブラウザは同一サイト Cookie を自動で送る。攻撃者のページがあなたの API へ POST を誘導すると、**HttpOnly のログイン Cookie も付く**——これがクロスサイトリクエストフォージェリ。`@aomex/csrf` は**二重送信 Cookie**：サーバーが読める `csrfToken` Cookie を発行し、フロントが同じ値をリクエストヘッダに載せる。一致するときだけ書き込みを通す。

[Session](/ja/web/auth/auth-session-strategy) とほぼ常にセット。Bearer ヘッダだけで Cookie ログインに依存しないなら、通常 CSRF は不要。

```bash
pnpm add @aomex/csrf
```

## routers の前に載せる

引数なし `csrf()` で足りる。GET/HEAD/OPTIONS/QUERY は Cookie の発行または維持のみでヘッダは検証しない。POST など書き込みは Cookie と `x-csrf-token` の一致を要求。不一致は **403**。

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:5]
  mount: [
    cors({ origin: 'https://app.example.com', credentials: true }),
    csrf(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
routers の**前**が必須。検証失敗がエラーミドルウェアを通るとき、csrf が後ろだと直前に発行した `Set-Cookie` がブラウザに届かず、フロントがずっと token 不足になる。
:::

ミドルウェアは ctx に `csrfToken`（現在の token 文字列）を載せる。Cookie は **`httpOnly: false` を強制**（二重送信で JS が読む必要がある）。他属性（`sameSite` / `path` / `maxAge`）は設定可。既定は `setCookie` と同様（`SameSite=Strict` 含む）。

クロスオリジンでログイン Cookie も載せるなら CORS は `credentials: true` と**明示** `origin`、`allowHeaders` で `x-csrf-token` を許可。[CORS](/ja/web/middleware/cors) と [Session](/ja/web/auth/auth-session-strategy) を参照。

## フロントでの載せ方

1. 任意の GET（またはページ表示）で、応答に `Set-Cookie: csrfToken=...`
2. `document.cookie`（または cookie ユーティリティ）で値を読む
3. 書き込みリクエストに `x-csrf-token: <同じ値>` と、ログイン Cookie が要るなら `credentials: 'include'`

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  return row?.slice('csrfToken='.length);
}

await fetch('/api/orders', {
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ sku: 'A1' }),
});
```

初回から Cookie 無しで POST すると **403** だが、応答に新しい `Set-Cookie` が付くことがある。読んでから再送すればよい。

## フロントの約束に合わせる

フロントが `x-xsrf-token` を使う、Cookie 名が `csrfToken` でないときはコンストラクタ引数で揃える。`httpOnly` は依然強制オフ。

```typescript
csrf({
  cookie: { name: 'XSRF-TOKEN', sameSite: 'lax', maxAge: 86400 }, // [!code highlight]
  headerName: 'x-xsrf-token',
});
```

`sameSite` / `path` / `secure` / `maxAge` は業務 Cookie 方針に合わせる。クロスサイトフロントでは `sameSite` を `lax` にすることが多い。

## webhook とヘルスチェックを除外

第三者コールバックやロードバランサのプローブにはブラウザ Cookie が無く、二重送信も不要。`ignore` でパス単位にスキップ。CSRF を全体で切らない。

```typescript
csrf({
  // [!code focus:3]
  ignore: (ctx) => {
    return ctx.request.pathname.startsWith('/webhooks/');
  },
});
```

ヘッダと Cookie だけ読み、**body は読まない**。`body()` 解析と干渉しない。

既定で CSRF を検証しないメソッドは GET / HEAD / OPTIONS / QUERY。**PUT も「安全メソッド」扱い**（Cookie だけ発行・維持、ヘッダ不要）にしたい、逆に GET でもヘッダを要求したいときは **`ignoreMethods`** で一覧を上書き（渡すと既定は足されない）：

```typescript
// PUT もヘッダ検証なし（Cookie は発行／維持）
csrf({
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT'], // [!code highlight]
});
```

```typescript
// GET でも Cookie とヘッダ一致を要求（テストや特殊ゲートウェイ）；空配列 = 全メソッド検証
csrf({
  ignoreMethods: [], // [!code highlight]
});
```

ほとんどのサイトは既定のまま。webhook の除外は上の `ignore` を使い、書き込みメソッドをまとめて `ignoreMethods` に入れない。

## 関連

- [Session 戦略](/ja/web/auth/auth-session-strategy)
- [クロスオリジン CORS](/ja/web/middleware/cors)
- [Helmet](/ja/web/security/helmet)