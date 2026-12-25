---
outline: deep
---

# ETag

成功した GET/HEAD/QUERY 応答にエンティティタグを付ける。クライアントが `If-None-Match` を持ち内容が変わっていなければ **304** で帯域を節約。半静的な設定やバージョン情報向き。高度にパーソナライズされた一覧では効果は小さいことが多い。

```bash
pnpm add @aomex/etag
```

## WebApp にサイト全体で載せる

`WebApp.mount` に `etag()` を載せると、成功した GET/HEAD/QUERY に自動で ETag。クライアントが `If-None-Match` を返し未変更なら 304。業務はいつもどおり `ctx.send`。

```typescript
import { etag } from '@aomex/etag';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    etag(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

業務は `ctx.send(data)` のまま。一致して「新鮮」ならミドルウェアが 304、body 空。

通常の WebMiddleware。ctx に新フィールドは書かない。効果：初回応答に ETag；再リクエストで `If-None-Match` が一致 → **304**。既に Etag ヘッダがある、2xx 以外、GET/HEAD/QUERY 以外は一般に書き換えない。

::: tip
サイト全体で [応答エンベロープ](/ja/web/envelope) を有効にしていると、エンベロープが body を書き換え外側を 200 にする。フレームワークは**元の ETag を外す**——ダイジェストがエンベロープ前の内容を指すのを防ぐ。条件付きキャッシュが要る出口は、ダイジェストがエンベロープ後に乗るか、その出口で `skipEnvelope`。
:::

## 半静的 API

公開設定やバージョンなど「短時間ほぼ不変」の GET はサイト全体に載せるだけでよい。業務はいつもどおり DB を読んで `send`：

```typescript
router.get('/api/config', {
  action: async (ctx) => {
    ctx.send(await loadPublicConfig());
  },
});
```

動的 JSON で意味が同じなら 304 でよいときは弱検証を ON（既定は強検証；`ReadStream` は弱検証になりがち）。「ユーザー注文」のような高度パーソナルな一覧にサイト全体強制は不要なことが多い。

```typescript
mount: [
  etag({ weak: true }), // [!code highlight]
  routers('./src/routers'),
],
```

## 静的 + 圧縮

静的ディレクトリと圧縮を並べるとき、ETag は通常前に置き、最終写出前の内容でダイジェストを見る（実際の 304 / サイズで確認）：

```typescript
mount: [
  etag(), // [!code highlight]
  compress(),
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
],
```

ローカルで JSON デバッグが 304 に隠れるときは一旦外すかハードリフレッシュ。条件リクエストを試すときだけ ON：

```typescript
mount: [
  ...(process.env.NODE_ENV === 'production' ? [etag()] : []),
  routers('./src/routers'),
],
```

| 環境 | 推奨                                              |
| ---- | ------------------------------------------------- |
| 本番 | 静的・半静的 API は ON 推奨；パーソナル API はサイト全体強制しない |
| ローカル | 304 に隠れたら外すかハードリフレッシュ                   |

大流量は CDN にキャッシュを任せることも多い。アプリ内 ETag は 304 意味を自分で制御したいとき向き。毎応答パーソナルでサイト全体強 ETag はダイジェスト計算が無駄になりがち。

## 次のステップ

- 圧縮：[Compress](/ja/web/middleware/compress)
- 静的ディレクトリ：[静的ファイル](/ja/web/middleware/serve-static)
- 応答形の制約：[制約付き応答](/ja/web/response)