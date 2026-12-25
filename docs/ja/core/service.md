# サービス層

ルートの action の中で DB 照会、第三者呼び出し、キャッシュの読み書きまでやると、インターフェースはどんどん厚くなり、Web・Console・Cron で同じロジックを共有できなくなります。**サービス層（Service）** はこれらの業務動作を一つのクラスにまとめ、外には普通のメソッドだけを出します。さらに `combineServices` で型付きの `services` 袋に組み、どこでも同じ名前で呼びます。

このあと `UserService` を新規作成し、`src/services/index.ts` に掛け、ルートで `await services.user.findById(1)` します。プロジェクトをすでに [クイックインストール](/ja/starting/installation) で立ち上げているなら、`src/services/` はたいていあります。なければ下の手順で空ファイルから作ります。サービス層は `@aomex/common` に入っているので、追加パッケージは不要です。

## まず最小の Service を書く

`src/services/user.service.ts` を**新規作成**します。クラス名は `Service` で終わらせ、`export default` で出します——あとの loader がいちばん楽で、モジュールがどのクラスを出しているか推測しなくて済みます。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  private cache = new Map<number, { name: string }>();

  protected override async onInit(): Promise<void> {
    this.cache.set(1, { name: 'Ada' });
  }

  protected override async onDestroy(): Promise<void> {
    this.cache.clear();
  }

  async findById(id: number) {
    return this.cache.get(id) ?? null;
  }
}
```

`onInit` はこのサービスが初めて使われたとき（または後述の `eager` に書いたとき）に一度走り、ウォームアップや設定の読み込みに向きます。`onDestroy` はプロセス停止時に `WebApp` / `ConsoleApp` が呼び、手元キャッシュの破棄や、このサービス自身が握っている資源の解放に向きます。二つのメソッドは `protected` のままにし、ルートからは見えません。業務は `findById` のような普通のメソッドだけを出します。外から呼ぶときは型上すべて Promise として扱い、一律 `await` します。

自分で `new UserService()` して `combineServices` を通さないと、停止フローはこのインスタンスを管理できず、握っている資源が漏れます。

## combineServices で一つの袋に組む

`src/services/index.ts` を**開きます**（なければ新規作成）。`combineServices` の各値は必ず非同期ファクトリです。本番コードは遅延読み込みで書きます：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  user: () => import('./user.service.js'), // [!code highlight]
});
```

`./user.service.js` の `.js` は TypeScript / Node ESM の書き方で、対応するソースは `user.service.ts` のままです。

業務コードは必要に応じて `import { services } from '@/services'` します。袋は初めて import されたときに作られます。入口にもう一度「副作用 import」を書く必要はありません。

停止時には次のことが起きます：

- `WebApp` が `SIGINT` / `SIGTERM`（および停止の後始末）を受け取ると、**すでに読み込んだ**インスタンスを破棄し、`onDestroy` を走らせ、続いて `exit` イベントを発火します（自動では `process.exit` しません）。詳しくは [Web アプリケーション入口 · shutdown](/ja/web/#shutdown)。
- `ConsoleApp` は明示の `await app.exit()`、および `SIGINT` / `SIGTERM` / `beforeExit` で、同じく読み込み済みインスタンスを破棄して `onDestroy` を走らせ、続いて `exit` を発火し、自動では `process.exit` しません。

停止が始まったあと、まだ読み込んでいないサービスを呼ぶと、すぐに例外になります。

## ルートで呼ぶ

ルートファイルでこの袋を import すれば足ります。プロジェクトにすでに [ログ](/ja/core/logger) があるなら、一緒に一行出せます：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { params } from '@aomex/web';
import { services } from '@/services';
import { logger } from '@/services/logger.service';

export const router = new Router();

router.get('/users/:id', {
  mount: [
    params({
      id: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id); // [!code focus:3]
    logger.info(`ユーザーを照会しました ${user?.name ?? ''}`);
    ctx.send(user);
  },
});
```

`await services.user.findById(1)` では引数と戻り値の補完が効きます。`onInit`、`onDestroy`、`private` フィールドは `services.user` には出ません。クラス内の相互呼び出しは今までどおり `this.foo()`；クラスをまたぐときだけ `await services.other.foo()` です。

## できたかどうかの確認

プロジェクト根で起動します：

```bash
pnpm start
```

ブラウザで `http://localhost:3000/users/1` を開きます（ポートはプロジェクトの `PORT` に合わせます）。`onInit` に `{ name: 'Ada' }` を書いてあれば、次のような JSON が見えます：

```json
{ "name": "Ada" }
```

logger を掛けていれば、端末には「ユーザーを照会しました Ada」の一行も出ます。`/users/2` がキャッシュになければ `null` になります。

## テストでは偽実装に差し替える

本番コードは読み込みを遅らせ、コールドスタートを軽くします：

```typescript
user: () => import('./user.service.js'),
```

テストで偽実装に差し替えるときは、非同期ファクトリでクラスを直接返せます：

```typescript
user: async () => {
  return FakeUserService;
},
```

業務コードを `async () => { return UserService; }` と書かないでください。クラスはすでに現在のモジュールと一緒にメモリへ入り、遅延読み込みが形だけになります。本番は常に `() => import('./user.service.js')`；「クラスを直接返す」のはテストだけです。loader に `UserService` というクラス自体を渡すこともできず、型で止められます。

## プロセス起動と同時に用意したいとき：eager

既定のサービスは遅延読み込みです。初めて `await services.xxx` したときに実体化し、`onInit` を走らせます。`eager` に列挙した名前は `combineServices` が返る前に作られます——「プロセス起動と同時に用意したい」業務 Service 向けです。

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  {
    user: () => import('./user.service.js'),
  },
  { eager: ['user'] }, // [!code highlight]
);
```

ローカル試行や極小 CLI では `eager` を書かなくても動きます。A の `onInit` の中で `await services.user.xxx` が要り、`user` が `eager` に入っていないと、初期化が初回の業務呼び出しまで遅れ、起動段階で順番が合いにくくなります。

データベースクライアントはこの袋に入れないでください。スキャフォールドはモジュール直下で export します（例：`export const prisma`）。接続の扱いは [Prisma](/ja/orm/prisma)、[Drizzle](/ja/orm/drizzle)、[Mongoose](/ja/orm/mongoose) を見てください。

## サービス袋に入れないが、停止時に切断したい

`UserService` のようなクラスではなく、モジュール直下で export するクライアントもあります。起動時に繋ぎ、プロセス終了時に切りたい。このときは `registerLifecycle` を使います。呼んだ瞬間に `onInit` が走り、`WebApp` / `ConsoleApp` の停止時に `onDestroy` が走ります。`@aomex/common` から import するので、追加パッケージは不要です。

スキャフォールドが生成した `src/services/prisma.service.ts` を開くと、ファイル末尾はたいていこうなっています（クライアントの作り方は [Prisma](/ja/orm/prisma)）：

```typescript
// src/services/prisma.service.ts の末尾
import { registerLifecycle } from '@aomex/common';

await registerLifecycle({
  onInit: () => {
    return prisma.$connect();
  },
  onDestroy: () => {
    return prisma.$disconnect();
  },
});
```

上の塊はファイル末尾に貼ります。`prisma` はこのファイルですでに作ったクライアントをそのまま使います。データベースのスキャフォールドがなければ、自分のクライアントファイルでもこの形で登録できます。

`onInit` が失敗すると、今回の登録は効かず、停止時にも `onDestroy` は走りません。起動スクリプトで自分で `await registerLifecycle(...)` していると、失敗はその場で投げられます。「登録取消」のメソッドはありません。

## 大きなリポジトリではドメインごとに袋を分ける

業務はドメインごとに複数の `combineServices` を分けて足ります。業務側はドメインごとに対応する袋を `import` します：

```typescript
// src/services/billing.ts
import { combineServices } from '@aomex/common';

export const billing = await combineServices({
  invoice: () => import('./invoice.service.js'),
});
```

```typescript
// src/services/identity.ts
import { combineServices } from '@aomex/common';

export const identity = await combineServices({
  user: () => import('./user.service.js'),
});
```

入口では使う袋をすべて import してください。起動時に袋が作られ、`eager` に書いたサービスも用意されます。クラス名が `Service` で終わるとき、[`createRemember`](/ja/core/cache#キャッシュデコレータ) などは接尾辞を除いた名前でキャッシュキーを分けます（`UserService` → `User`）。

サービス同士の呼び出しは、クラス内で `import { services } from '@/services'` し、`await services.other.method()` します。

業務メソッドで「先にキャッシュを読み、なければ計算し、また書く」を繰り返すときは、[キャッシュ](/ja/core/cache) の `@remember` を使います。ルートを薄く書く方法は [HTTP ルート](/ja/web/router) を見てください。
