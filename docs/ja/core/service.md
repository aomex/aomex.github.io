# サービス層

「DB 照会、第三者 API、キャッシュ読み書き」をルートの action から切り離し、再利用できる **Service** にまとめます。**combineServices** で型付きの services 袋を組み、Web・Console・Cron で同じ名前を呼びます。

業務クラスは Service を継承し、外向きは普通の async メソッドだけにします。接続・ウォームアップは `onInit`、解放は `onDestroy`（protected のまま、外から直接呼ばない）。

```typescript
import { Service } from '@aomex/common';

export default class UserService extends Service {
  private cache = new Map<number, { name: string }>();

  protected override async onInit(): Promise<void> {
    // [!code highlight]
    // 接続ウォームアップ、設定読み込み…
  }

  protected override async onDestroy(): Promise<void> {
    this.cache.clear();
  }

  async findById(id: number) {
    return this.cache.get(id) ?? null;
  }
}
```

ファクトリ + `combineServices` で登録します。**プロセス起動と同時に用意しておきたい業務 Service**は eager へ。Prisma クライアントは下の `registerLifecycle` を使い、この袋には入れない：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  // [!code highlight]
  {
    user: () => import('@/services/user.service'),
  },
  { eager: ['user'] },
);
```

`combineServices` **作成時点でシャットダウン登録**します：`WebApp` は `SIGINT` / `SIGTERM`（およびシャットダウン完了時）で破棄し、続いて `exit` イベントを発火します（自動では `process.exit` しません）。`ConsoleApp` は明示の `await app.exit()`、ならびに `SIGINT` / `SIGTERM` / `beforeExit` で**読み込み済み**インスタンスを破棄し `onDestroy` を走らせ、同じく `exit` を発火して `process.exit` は呼びません。

ルート・コマンドなどが初めて `import { services } from '@/services'` したときに袋が作られます（eager 含む）。普段は業務コードが必要になったら import すればよく、入口に副作用 import を書く必要はありません。

services の型は `combineServices` のキー名と各 Service の**公開メソッド**から来ます：`await services.user.findById(1)` で引数・戻り値の補完が効きます。`onInit`・`onDestroy`・private フィールドは `services.user` には出ません。同期メソッドを書いても外からは型上 **Promise** として扱われ、どちらも `await` で揃えれば十分です。

::: tip
業務で `new UserService()` して `combineServices` を通さないと——シャットダウンでフレームワークが管理できず、接続が漏れることがあります。シャットダウン中の遅延読み込みは即例外になります。
:::

ルートやミドルウェア内：

```typescript
import { services } from '@/services';
import { logger } from '@/services/logger.service';

const user = await services.user.findById(1);
logger.info(`ユーザーを照会しました ${user?.name ?? ''}`);
```

別ファイルで `import { services } from '@/services'` すればよく、モジュールごとの拡張は不要です。

## 遅延読み込みとテスト注入

本番は `() => import('@/services/xxx.service')` で読み込みを遅らせ、コールドスタートを軽くします：

```typescript
user: () => import('@/services/user.service'),
```

テストで偽実装を入れるときは非同期ファクトリでクラスを返せます：

```typescript
user: async () => FakeUserService,
```

::: warning
業務コードを `async () => UserService` と書かないでください。クラスはすでにモジュールと一緒にメモリへ入り、遅延の意味がなく無駄なメモリも使います。本番は常に `() => import('@/services/user.service')`；上の形はテスト注入専用です。
:::

各ファイルは `export default class XxxService` がいちばん楽で、ローダーが複数 export を推測する必要がありません。

## eager

既定は**遅延**：初めて `await services.xxx` したときに実体化・`onInit` です。`eager` に列挙した名前は `combineServices` が返る前に作られます——「プロセス起動と同時に用意したい」業務 Service 向け。Prisma クライアントは**この袋に入れず**、下の `registerLifecycle` を使う（スキャフォールドでは `import { prisma } from '@/services/prisma.service'`）。

```typescript
{ eager: ['user'] },
```

ローカル試行や極小 CLI では eager なしでも動きます。A の `onInit` 内で `await services.user.xxx` が要り、user が eager でないと、初期化が初回業務呼び出しまで遅れ、起動順で躓きやすくなります。

## ライフサイクルフック

services 袋に入らないリソース（モジュール直下の PrismaClient、プラグイン内 Redis store など）も、起動時に繋ぎ、シャットダウンで切りたいときは `registerLifecycle`——登録時にすぐ `onInit`。`WebApp` のシャットダウン完了時、および `ConsoleApp` の `exit()` / シグナル / `beforeExit` で `onDestroy` です。

遅延接続（アダプター、自作クライアント）では「ラッチ + 失敗時クリア」がよくある書き方で、次回再接続しやすくなります。この関数自体は**自動リトライしません**：

```typescript
import { registerLifecycle } from '@aomex/common';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
let ready: Promise<void> | undefined;

function ensureReady() {
  ready ??= registerLifecycle({
    // [!code focus:7]
    onInit: () => prisma.$connect(),
    onDestroy: () => prisma.$disconnect(),
  }).catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}
```

一度だけ繋ぐ（起動スクリプト、モジュール先頭）なら `await registerLifecycle({ … })` でも構いません。戻り値は **`onInit` 完了の Promise**；`onInit` 失敗時は reject し **`onDestroy` は登録されません**。`onDestroy` は `WebApp` / `ConsoleApp` シャットダウン時にフレームワークが一斉に呼びます。「登録取消」API はなく、`onInit` 失敗後にリトライするなら `ready ??= registerLifecycle(…).catch(…)` でラッチを空にしてから再接続します。レート制限などプラグイン内部も同じフックを使い、業務側で二重登録する必要は通常ありません。

すでに `combineServices` に入れたクラスは `onInit` / `onDestroy` のままでよく、`registerLifecycle` でさらに包まないでください。

## 複数袋

大きなリポジトリはドメインごとに `combineServices` を分けられます——呼ぶたびにシャットダウン登録され、シグナルでまとめて破棄されます。業務はドメインごとに import します：

```typescript
// src/services/billing.ts
export const billing = await combineServices({
  invoice: () => import('@/services/invoice.service'),
});

// src/services/identity.ts
export const identity = await combineServices({
  user: () => import('@/services/user.service'),
});
```

入口では使う袋をすべて import して作成と eager を走らせます。クラス名が `Service` で終わるとき、[`createRemember`](/ja/core/cache#キャッシュデコレータ) などは接尾辞を除いた名前でキャッシュキーを分けます（`UserService` → `User`）。

サービス同士の呼び出しは、クラス内で `import { services } from '@/services'` し `await services.other.method()` すればよい。クラス内の `this.foo()` は今までどおり；**クラスをまたぐ**ときだけ `await services.other.foo()` を使います。

## 次のステップ

- 共有 `Caching`・`createRemember`：[キャッシュ](/ja/core/cache)
- サイト全体の `Logger`：[ログ](/ja/core/logger)
- トピックの生産・消費：[Kafka](/ja/core/kafka)
- 薄いルートの書き方：[HTTP ルート](/ja/web/router)
- シャットダウンと `exit`：[Web アプリケーション入口 · shutdown](/ja/web/#shutdown)
