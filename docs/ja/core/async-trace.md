---
outline: deep
---

# 非同期トレース

アクセスログは「このリクエストが 800ms」としか言わない。**どの await が時間を食ったか**を 1 リクエスト内で木にまとめたい——遅い API の切り分けや、Service 内の IO 連鎖の内訳向け。日常の CRUD でデフォルト依存にする必要はない。標準の分散トレースなら OpenTelemetry を検討。本パッケージは軽量でアプリ内トラブルシュート寄り。

```bash
pnpm add @aomex/async-trace
```

## リクエスト全体を包む

`traceMiddleware` を `WebApp.mount`（または特定の Router 群）に載せる。各リクエストでルートノードが開く。第 2 引数はリクエスト終了後のコールバックで、「遅いものだけログ」に向く。

```typescript
import { asyncTrace, traceMiddleware } from '@aomex/async-trace';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:8]
    traceMiddleware('request', (record) => {
      if (record.duration > 500) {
        void asyncTrace.toStack([record]);
      }
    }),
    routers('./src/routers'),
  ],
});
```

載せたあとは Web コンテキストに **AsyncTraceMiddlewareProps** がマージされる。リクエスト内で `ctx.asyncTrace.record` が使える（詳細は型ヒントどおり）。ミドルウェア無しで `ctx.asyncTrace` を期待すると、型も実行時もルート記録は無い。載せるか、局所の `traceBlock` だけ使う。

`traceMiddleware` は **mixin** ミドルウェアで、`middleware.web` 専用ファクトリではないが、そのまま Web mount に入れられる。Console / command mount にも同様。一部 API だけ遅い、サイト全体のオーバーヘッドを避けたいときは、その Router の mount だけに載せる。

::: warning
本番でスタックを全件、閾値無しで出すと実行時コストがかかる。callback で duration やサンプリングを切ってログ基盤へ送る。
:::

## Service 内でホットスポットを分割

全リクエストでは合計時間しか見えない。「どの DB 問い合わせが遅いか」は Service で `traceBlock` が await 塊を包む。ネストすると `toStack` はインデント構造になる。

```typescript
import { traceBlock } from '@aomex/async-trace';

async loadUser(id: number) {
  return traceBlock('loadUser', async () => { // [!code focus:5]
    const profile = await db.profile.find(id);
    const prefs = await db.prefs.find(id);
    return { profile, prefs };
  });
}
```

クラスメソッドで await が複数あるときは、手書き `traceBlock` よりデコレータがすっきりする。label を渡さないと既定は `ClassName.methodName` 付近で、スタック上も識別しやすい：

```typescript
import { traceMethod } from '@aomex/async-trace';

class UserService {
  @traceMethod() // [!code highlight]
  async load() {
    return [];
  }
}
```

`asyncTrace.run(label, callback)` は既に開いている木の子ノードを開く。サイト全体 `traceMiddleware` なしで、一部ロジックだけ剖分するときも単独で使える（コールバックに子ノード `id` が渡り、`getRecord` と照合しやすい）：

```typescript
import { asyncTrace } from '@aomex/async-trace';

router.get('/report', {
  action: async (ctx) => {
    const data = await asyncTrace.run('build-report', async () => {
      const summary = await loadSummary();
      const details = await asyncTrace.run('load-details', async () => {
        return loadDetails();
      });
      return { summary, details };
    });
    ctx.send(data);
  },
});
```

リクエスト終了時や遅いパスの callback で `AsyncTraceRecord[]` を得たら、`toStack` でインデントテキストにしてログへ（第 2 引数は子のインデント空白数、既定 `4`）：

```typescript
traceMiddleware('request', (record) => {
  if (record.duration > 500) {
    void logger.warn(asyncTrace.toStack([record]));
  }
});
```

記録には label、duration、parent / children、error など——多くの切り分けでは duration と label だけで足りる。

[@aomex/access-log](/ja/web/middleware/access-log) と補完関係。アクセスログは合計時間、トレースは子ステップ。OpenTelemetry 等の分散 trace の代替ではない。サービス横断は標準手段を使う。

## 関連

- ミドルウェアの順序：[Web アプリ](/ja/web/)、[カスタムミドルウェア](/ja/advanced/middleware)
- requestId 付きログ：[ログ · withBindings](/ja/core/logger#リクエスト単位のコンテキストwithbindings)