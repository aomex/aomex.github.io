---
outline: deep
---

# セキュリティヘッダ Helmet

ブラウザ向け応答に、妥当な既定の HTTP セキュリティヘッダ一式（クリックジャッキングや MIME スニッフィング対策など）を付け、よくあるフロントリスクを下げる。純 JSON API では任意。H5・管理画面・ドキュメントサイトでは既定で載せ、CSP は実リソースに合わせて締めるのが一般的。

上流 [helmet](https://github.com/helmetjs/helmet) ベース。オプションは HelmetOptions と一致。詳細は [helmet ドキュメント](https://helmetjs.github.io/)。

```bash
pnpm add @aomex/helmet
```

## WebApp で既定パッケージ一式

引数なし `helmet()` で上流既定のブラウザ向けセキュリティヘッダを付与。HTML・ドキュメント・管理台があるときは `WebApp.mount` に入れるのが一般的。純 JSON API は必要に応じて省略。

```typescript
import { helmet } from '@aomex/helmet';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    helmet(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

[CORS](/ja/web/middleware/cors) と併用するときも両方 routers の前。ヘッダはリバースプロキシ層でも付けられるが、アプリ内の方が環境ごとの切り替えが楽。

通常の WebMiddleware。ctx の業務フィールドは変えない。ブラウザ開発者ツール → Network → 応答ヘッダで `X-Content-Type-Options`、`X-Frame-Options` など（具体の組み合わせは helmet 既定と子設定による）。

## CSP と環境分岐

フロントページがあるときは、引数なし一式の上で `contentSecurityPolicy` を締める。CDN / スクリプトドメインを許可リストに。Swagger / ReDoc のインラインスクリプトが動かないときは開発やドキュメントルートだけ一時的に `contentSecurityPolicy: false`。

本番で CSP を締める（骨格。実リソースで書き換え）：

```typescript
helmet({
  contentSecurityPolicy: {
    // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      scriptSrc: ["'self'"],
    },
  },
});
```

ローカルは摩擦を減らし本番で締める。環境分岐の典型：

```typescript
const security =
  process.env.NODE_ENV === 'production'
    ? helmet()
    : helmet({ contentSecurityPolicy: false }); // [!code highlight]

mount: [security, cors(), routers('./src/routers')];
```

| 環境                     | 推奨                                               |
| ------------------------ | -------------------------------------------------- |
| 本番（管理画面 / H5 あり）    | ON。CSP はフロント資産一覧と照合                         |
| 本番（JSON のみ、HTML なし） | 任意；ゲートウェイで統一済みなら省略                       |
| ローカル                     | ドキュメント / Swagger は `contentSecurityPolicy: false` も |

CSP を厳しいテンプレからコピーして CDN / スクリプトドメインを忘れると白画面、コンソールに CSP エラーが並ぶ。本番で手抜きのため CSP を切るとインラインスクリプト面が広がり、本番で締める目標と逆。Helmet は [CORS](/ja/web/middleware/cors) の**代替ではない**。クロスオリジンは別途設定。

## その他のよく使うヘッダ

`helmet()` のオプションは上流 [helmet](https://helmetjs.github.io/) と一致。純 JSON API でクロスオリジン分離を要らない、Referrer を締めたいときは子ミドルウェアだけ OFF/変更（CSP を動かさなくてよい）：

```typescript
// [!code focus:6]
helmet({
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  referrerPolicy: { policy: 'no-referrer' },
  xFrameOptions: { action: 'deny' },
});
```

各子項目は `false` で丸ごと OFF も可。変更後はブラウザ Network で応答ヘッダを確認。

## 次のステップ

- クロスオリジン：[CORS](/ja/web/middleware/cors)
- Cookie ログインの偽造防止：[CSRF](/ja/web/security/csrf)
- 公開 API ドキュメント UI：[Swagger UI](/ja/openapi/swagger-ui)、[Redoc UI](/ja/openapi/redoc-ui)
- ミドルウェアの載せ方：[ミドルウェア](/ja/core/middleware)