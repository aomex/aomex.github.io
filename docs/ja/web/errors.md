---
outline: deep
---

# エラー形式

サイト全体（またはモジュール）の `ctx.throw` を統一 JSON エンベロープにする——既定のプレーンテキストではなく：`mount` に `formatError` を掛け、`handler` で最終 body、`content` で型と OpenAPI を固定する。形状の変更はここで行い、`app.on('error')` で body を無理に書き換えない——タイミングが遅く、既に書き出した応答と衝突しやすい。

```typescript
import { rule } from '@aomex/common';
import { formatError, routers, WebApp } from '@aomex/web';

new WebApp({
  // services / logger / language / proxyIP — see [アプリ入口](/ja/web/)
  mount: [
    formatError({
      // [!code focus:13]
      content: {
        // [!code highlight]
        code: rule.string(),
        message: rule.string(),
      },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});
```

`formatError` は `routers` の**外側・手前**に掛ける。より内側で捕まえられない限り、任意ルートの throw がこの handler に入る。

handler の戻り値は `content` の形に合わせる。`ctx.throw(403, { code: 'FORBIDDEN' })` では業務コードは多く `err.code`、文言はサニタイズ済み `err.message`。`statusCodes` を省略すると、この層が**すべて**の 4xx / 5xx を扱う。

OpenAPI では、`formatError` は **`responses` のドキュメント槽を自分では書かない**——一時的な規約キーだけを掛け、ルートの `response({ statusCode: 4xx/5xx })`（および認証ミドルウェアが宣言する 401 / 403）が `content` を省略したときにエラー形状をまるごと借りられるようにする。**エラー状態コードは `response()`（または認証）で明示宣言しないとドキュメントに出ない**；`formatError` だけ掛け、ルートで 422 を宣言しなければ、生成される operation にエラー応答は勝手には載らない。**2xx / 3xx**（例: 204）は借りない。`formatError` をネストしたとき、内側は `postMethod` のあと外側のキーを戻し、永続的に上書きしない。`formatError` なしではクライアントはフレームワーク既定のプレーンテキストエラー。

引き継ぎ時は現在の応答に付いているヘッダーをクリアし、エラーコードに合わせてステータスを付け直して新 body を send する。`err.raw`、スタック、SQL を handler の戻り値に入れない——外部にはサニタイズ済み情報だけ。

## モジュール内側のエンベロープ

グローバル `formatError` がサイト既定の形。`/admin` や公開 API サブドメインで別フィールド名（`error` / `detail` で `code` / `message` 以外）なら、対応する `Router({ mount: [formatError(...)] })` にもう一層。オニオンの内側が先に throw を捕まえ、そのプレフィックス配下は内側エンベロープ、他パスは外側。

/admin で別フィールド名のとき、Router 内にもう一層：

```typescript
import { formatError, Router } from '@aomex/web';

const adminRouter = new Router({
  // [!code focus:18]
  prefix: '/admin',
  mount: [
    formatError({
      // [!code highlight]
      content: {
        error: rule.string(),
        detail: rule.string().optional(),
      },
      handler(err) {
        return {
          error: err.code ?? 'ADMIN_ERROR',
          detail: err.message,
        };
      },
    }),
    auth.authenticate('bearer'),
  ],
});
```

オニオンでは**内側が先に catch**：`/admin/*` は内側の形、その他ルートはグローバル既定の形。

## statusCodes で部分的に引き受け

`statusCodes` は**この層**の `formatError` が扱う HTTP ステータスコードを限定する（よく **422** など検証系だけ；業務で自前の **400** も列挙可）。他の 4xx / 5xx は外側 handler へバブル。「検証エラーだけ統一 JSON、業務 403 はグローバルエンベロープ」の分担に向く。

検証系だけここで、他は外層へ：

```typescript
formatError({ // [!code highlight]
  statusCodes: [422],
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  handler(err) {
    return {
      code: err.code ?? 'VALIDATION',
      message: err.message,
    };
  },
}),
```

## ルートの throw との組み合わせ

ルートで `ctx.throw(status, …)` によりリクエストを終了しエラーチェーンへ：リソースなし **404**、パラメータ業務検証 **400**、権限 **403** など。第二引数は文字列または `code` 付きオブジェクト。`formatError` の handler が `err` からコードと文言を取り `content` に組み込む。

```typescript
ctx.throw(404);
ctx.throw(400, 'name required');
ctx.throw(403, { code: 'FORBIDDEN' });
```

5xx の `message` をクライアントに見せる必要があるとき（既定では非公開）：

```typescript
ctx.throw(500, 'payment gateway timeout', { expose: true });
```

`expose: true` のときレスポンス body に `message` が出る——SQL や内部パスを入れない。業務で誤ってヘッダや body を書いたあと throw する場合は `formatError` に任せて丸ごと置き換え、action でエラー JSON を半分だけ組み立てない。

action／ミドルウェアで捕まえられない例外は、フレームワークが `app.emit('error', err, ctx)` し、既定で `expose` に応じて [logger](/ja/core/logger) に出す——日常はログ出口で足り、報告のためだけに `error` を購読する必要はない。**`app.on('error')` でレスポンス body を変えない**——タイミングが遅く、既に書き出した応答と衝突しやすい。[アプリ入口 · app.on('error')](/ja/web/#apponerror) 参照。

成功体と失敗体をさらに `{ success, data, statusCode }` で包み、外側 HTTP を 200 固定にするなら [レスポンスのエンベロープ](/ja/web/envelope)（`formatError` と併用が多い）。

## 次のステップ

- [レスポンスのエンベロープ](/ja/web/envelope)（統一外殻と HTTP 200）
- [レスポンスの制約](/ja/web/response)（send / throw / redirect の送り方とルートごとのステータス宣言）
- [アプリ入口](/ja/web/)（services / logger / language などグローバル設定）
- [WebApp.language](/ja/web/#language)（検証とエラー文言の言語）
