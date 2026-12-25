---
outline: deep
---

# 静的リソース

ディスク上のディレクトリ（フロント dist、public、ダウンロード）を HTTP ファイル応答にマップ。未ヒット時は `next()` で後続 API へ。指定した `root` だけを配信し、プロジェクトルートや node_modules を指さない。

```bash
pnpm add @aomex/serve-static
```

## ルートの前に置く

静的ミドルウェアは業務ルートの**前**が一般的（先にファイル、次に API）。`root` は必須。フロント成果物やダウンロード先を指す。

```typescript
import { serveStatic } from '@aomex/serve-static';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    serveStatic({ root: './public' }), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

通常の WebMiddleware。ファイルヒット時は内容を返す。未ヒットは通過。パストラバーサル、`..`、NUL、ドットファイルなどは拒否（パッケージ内で検証）。

::: warning
`root: '.'` や node_modules を含むディレクトリはパス漏洩リスク。本番での誤設定例がある。
:::

ディレクトリアクセス時は既定で **`index.html`** にフォールバック。入口ファイル名が違うとき **`indexFile`** を変更。ディレクトリ一覧が要らないとき `false`：

```typescript
serveStatic({
  root: './public',
  indexFile: 'app.html', // [!code highlight]
});
```

```typescript
serveStatic({
  root: './downloads',
  indexFile: false, // [!code highlight]
});
```

ビルドが横に `file.js.br` / `file.js.gz` を出力しているなら **`useCompressedFile`** 既定 `true`：クライアントの `Accept-Encoding` が一致すると事前圧縮を優先。エッジが圧縮担当、またはディレクトリに横ファイルが無いときは OFF で無駄な探索を避ける：

```typescript
serveStatic({
  root: './dist',
  useCompressedFile: false, // [!code highlight]
});
```

## content hash 付き chunk：長期キャッシュ

content hash 付き JS/CSS chunk は長い `cacheControl` が向く。`index.html` など入口を同じ `immutable` にしない。配信後も古いシェルが残る。

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    // [!code highlight]
    maxAge: 86_400_000,
    immutable: true,
  },
});
```

既定 `maxAge: 0`。HTML 入口を毎回オリジンに再検証させる **`noCache`**：

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    noCache: true, // [!code highlight]
  },
});
```

## URL プレフィックスとディスクが一致しない

CDN / ゲートウェイが `/assets/...` を `./dist` に向けるとき、`formatPath` でプレフィックスを除いてからファイル検索：

```typescript
serveStatic({
  root: './dist',
  formatPath: (pathname) => {
    // [!code highlight]
    const trimmed = pathname.replace(/^\/assets/, '');
    return trimmed || '/';
  },
});
```

## API + SPA フォールバック

深いリンクのリフレッシュは静的ミドルウェアだけでは足りない。未ヒットパスは routers の後で `index.html` にフォールバック。`send` は `serveStatic` と同パッケージから export。

```typescript
import { middleware } from '@aomex/common';
import { send, serveStatic } from '@aomex/serve-static';

mount: [
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
  middleware.web(async (ctx) => {
    const ok = await send(ctx, {
      root: './dist',
      formatPath: () => {
        // [!code highlight]
        return '/index.html';
      },
    });
    if (!ok) {
      ctx.throw(404);
    }
  }),
];
```

| 環境 | 推奨                                                  |
| ---- | ----------------------------------------------------- |
| 本番 | 大流量は CDN/Nginx に静的を任せることも多い。Node はフォールバックやイントラネット向け |
| ローカル | `serveStatic` を Vite ビルド成果物に直接向ける             |

## 次のステップ

- 条件付きキャッシュ：[ETag](/ja/web/middleware/etag)
- 転送圧縮：[Compress](/ja/web/middleware/compress)
- Web 入口の組み立て：[アプリ入口](/ja/web/)