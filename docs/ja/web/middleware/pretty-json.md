---
outline: deep
---

# JSON の整形

開発時にブラウザで**インデント付き JSON**を見られるようにし、1 行の長い文字列からフィールドを探す手間を減らす。本番は既定でオフ——そうしないと応答サイズが明らかに増える（モバイルほど損）。公開 API で query に頼って body を膨らませるべきでもない。

```bash
pnpm add @aomex/pretty-json
```

## 開発環境でサイト全体に載せる

`prettyJson()` は `await next()` の**後**で JSON 応答をインデント付きテキストにする。`WebApp.mount` に入れる。ローカルは環境で ON；本番は `enable: false`。

```typescript
import { prettyJson } from '@aomex/pretty-json';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:7]
    prettyJson({
      enable: process.env.NODE_ENV !== 'production', // [!code highlight]
      query: 'pretty',
    }),
    routers('./src/routers'),
  ],
});
```

通常の WebMiddleware。ctx に追加フィールドは無い。Content-Type が JSON のとき body は `JSON.stringify(..., null, spaces)` の読みやすいテキストになる。オブジェクトモードの Readable ストリームはストリーミング stringify を通る。既定のインデントはレベルあたり `2` スペース。チームが 4 スペースなら明示する：

```typescript
prettyJson({
  enable: true,
  spaces: 4, // [!code highlight]
});
```

## 本番は必要時だけ：`?pretty` のみ

サイト全体の整形を本番に入れられないときは `enable` を切り、query スイッチだけ残す。`/internal/debug/state?pretty` のときだけインデント。公開ルートで応答を膨らませる用途には使わない。

```typescript
prettyJson({
  enable: false,
  query: 'pretty', // [!code highlight]
});
```

| 環境 | 推奨 |
| --- | --- |
| ローカル | `enable: true`、または `?pretty` のみ |
| 本番 | `enable: false`；公開ルートで query に頼らない |

大きな一覧を丸ごと pretty にすると、コンパクト JSON の数倍のサイズになり Postman も重くなりがち。[Compress](/ja/web/middleware/compress) と重ねても多少は圧せるが、根本原因は pretty で body が長くなること。

## 次のステップ

- JSON の業務形：[制約付き応答](/ja/web/response)
- サイズ削減：[Compress](/ja/web/middleware/compress)
- 開発時のドキュメント UI：[Swagger UI](/ja/openapi/swagger-ui)