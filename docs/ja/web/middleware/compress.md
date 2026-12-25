---
outline: deep
---

# 応答圧縮

大きな JSON やレポート系 API は、クライアントが `Accept-Encoding` を出せるとき gzip / br / zstd などで圧縮し、帯域を減らす。

**本番では Nginx（または CDN）で圧縮を優先**——Node プロセスの CPU を減らし、静的ファイルや TLS 終端とまとめやすい。ローカル直結、前段プロキシなし、ゲートウェイが特定エンコーディングをまだ扱えないときだけアプリに `@aomex/compress` を載せる。小さな応答と既に圧縮された素材（画像・動画）はスキップし、無駄な CPU を避ける。

```bash
pnpm add @aomex/compress
```

## WebApp にサイト全体で載せる

エッジが**同じ応答をまだ圧縮していない**ことを確認してから `compress()` を `WebApp.mount` に入れる。応答は `await next()` の**後**、`Accept-Encoding` に応じて圧縮する。業務はいつもどおり `ctx.send` で、gzip を action 内で判断する必要はない。

```typescript
import { compress } from '@aomex/compress';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    compress(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

`compress()` は CompressProps 付き。`ctx.needCompress` でルート単位に強制 ON/OFF できる（型を補完するとフィールドが出る）。応答に `Content-Encoding` が付く。`text/event-stream` などストリーム型は通常スキップし、バッファで流全体を止めない。既定の Content-Type 判定は compressible 準拠（`application/octet-stream` を含む）——octet-stream のバイナリ配布を圧縮したくないときは下記 `filter` か `ctx.needCompress = false`。

よくある mount 順：アクセスログ / 応答時間 → compress → ルート（圧縮は最終 body を見る）。クライアントが複数対応するときの優先：**zstd → br → gzip → deflate**。

## 大きな一覧で閾値を上げる

既定では約 `1024` バイト未満の body は圧縮しない（CPU 節約）。エクスポートや大きな一覧は `threshold` を `'4kb'` などに。数値や単位なしは byte。

```typescript
compress({ threshold: '4kb' }); // [!code highlight]
```

gzip だけにし Brotli を切る（CPU 節約、またはエッジが br を担当）ときは該当アルゴリズムを `false` に：

```typescript
compress({
  threshold: '4kb',
  br: false, // [!code highlight]
  zstd: false,
});
```

JSON だけ圧縮し画像など既エンコード型を避けるときは **`filter`**（引数は Content-Type 文字列）。ルート単位の `ctx.needCompress` はここより優先：

```typescript
compress({
  threshold: '2kb',
  filter: (contentType) => {
    // [!code highlight]
    return contentType.includes('json') || contentType.startsWith('text/');
  },
});
```

## SSE では圧縮を必ず切る

ストリーム API で圧縮を忘れるとバッファでリアルタイム性が壊れる。action で `ctx.needCompress` を `false` に：

```typescript
router.get('/events', {
  action: async (ctx) => {
    ctx.needCompress = false; // [!code highlight]
    ctx.send(sseStream);
  },
});
```

| 環境                     | 推奨                                                                 |
| ------------------------ | -------------------------------------------------------------------- |
| ローカルで Node 直結     | `compress()` でサイズを確認してよい                                  |
| 本番で Nginx / CDN あり  | **エッジ圧縮を優先**；アプリ層は載せない（二重圧縮防止）             |
| エッジがまだ圧縮できない | アプリ内 `compress()` を検討し、ゲートウェイ側の同種モジュールは切る |

::: tip
Nginx では `gzip on;`（および必要なら Brotli モジュール）が一般的。アプリとゲートウェイは**どちらか一方**でよい。
:::

::: warning
ゲートウェイとアプリの両方で圧縮すると、サイズが小さくならないこともあり、遅延と CPU は二重になりがち。
:::

[ETag](/ja/web/middleware/etag) と重ねるときは順序を決め打ちしない。実リクエストで 304 とサイズを確認する。

## 次のステップ

- 条件付きキャッシュ：[ETag](/ja/web/middleware/etag)
- 静的の事前圧縮：[静的ファイル](/ja/web/middleware/serve-static)
- 応答ヘッダの所要時間：[応答時間](/ja/web/middleware/response-time)
