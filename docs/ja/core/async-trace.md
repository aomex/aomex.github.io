---
outline: deep
---

# 非同期トレース

アクセスログは、このリクエストが 800ms かかったことしか教えてくれません。**どの await が時間を食ったか**を知るには、このリクエストの中で各段の所要時間を一本の木にまとめる必要があります。`@aomex/async-trace` がやるのはそれです。遅いインターフェースの調査や、Service 内の一連の IO の分解に向きます。日常の CRUD では、既定で依存しなくて構いません。

複数サービスをまたぐ標準の全経路が欲しいなら、[OpenTelemetry](https://opentelemetry.io/docs/)（業界で広く使われるトレースと指標の仕組み）を使ってください。このパッケージはより軽く、今の Node プロセス内の非同期呼び出し木だけを扱い、分散トレースの代わりにはなりません。アクセスログは合計時間だけを記録します。[アクセスログ](/ja/web/middleware/access-log) を見てください。このページは子ステップを分解します。プロジェクトにすでに [ログ](/ja/core/logger) があるなら、遅いリクエストのコールバックから直接出せます。

## インストール

プロジェクト根で実行します。peer は `@aomex/common` です：

```bash
pnpm add @aomex/async-trace @aomex/common
```

プロジェクト作成時に async-trace を選んでいれば、たいていはすでに入っていて、`src/middleware/trace.md.ts` に遅いリクエストのコールバックもあります（既定では 1 秒を超えたときだけ出します）。なければ下の手順でゼロから掛けます。

## リクエスト全体を一枚で包む

`traceMiddleware` はリクエストごとに根ノードの木を開きます。第一引数はこの木のラベルで、`toStack` のテキストに出ます。第二引数は任意で、リクエスト終了後のコールバックです。遅いリクエストだけを出してログへ渡すのに向きます。

`src/middleware/trace.md.ts` を**新規作成**します（スキャフォールドがすでに置いていれば開く）：

```typescript
// src/middleware/trace.md.ts
import { asyncTrace, traceMiddleware } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

export const httpSlowTrace = traceMiddleware('request', (record) => {
  if (record.duration > 500) { // [!code focus:4]
    logger.warn(asyncTrace.toStack([record]));
  }
});
```

`src/web.ts` を開き、ミドルウェアを `mount` に掛けます。`routers` より**前**に置くと、ルート全体がこの木に入ります：

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { httpSlowTrace } from '@/middleware/trace.md';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    httpSlowTrace,
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`traceMiddleware` は mixin ミドルウェアで、Web の mount にそのまま置けます。Console の指令 mount にも掛けられます。一部の API だけ遅く、サイト全体のコストは避けたいときは、その [Router](/ja/web/router) の `mount` に掛ければ足ります。ミドルウェアの順番は [Web アプリケーション](/ja/web/)、手書きミドルウェアは [カスタムミドルウェア](/ja/advanced/middleware) を見てください。

掛けたあと、リクエスト内で `ctx.asyncTrace.record` が使えます（具体的なフィールドは型ヒントに従います）。根の記録は後続のタスクが終わってから作られるので、action の先頭で完全な所要時間がもう入っていると思わないでください。掛けずに `ctx.asyncTrace` を期待すると、型も実行時も根の記録はありません。ミドルウェアを掛けるか、局所の `traceBlock` だけを使います。

本番で閾値なしにスタックを全部出すと、実行時コストがあります。callback の中で `duration` やサンプリングを見てからログを書いてください。上の例は 500 ミリ秒を超えたリクエストだけを出します。

## できたかどうかの確認

先に起動します：

```bash
pnpm start
```

遅くなるインターフェースを探すか、action の中で一時的に 500ms を超える待ちを `await` し、リクエストを一度送ります。端末には次のような出力が出るはずです：

```text
request: 812ms
    loadUser: 640ms
```

遅いリクエストがなければ、この木は出ません。閾値が低すぎると画面が埋まり、高すぎると調査のときに見えません。

## Service の中でホットスポットを分解する

リクエスト全体では合計時間しか見えません。どの DB 照会が遅いかを分けるには、Service の中で `traceBlock` を使い、一段の await を包みます。入れ子にすると、`toStack` はインデント付きの構造で出ます。第一引数はラベル、第二引数は走らせる非同期関数、第三引数の任意コールバックでこの段の記録を受け取れます。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';
import { traceBlock } from '@aomex/async-trace';

export default class UserService extends Service {
  async loadUser(id: number) {
    return traceBlock('loadUser', async () => { // [!code focus:6]
      const profile = await db.profile.find(id);
      const prefs = await db.prefs.find(id);
      return { profile, prefs };
    });
  }
}
```

計算が終わったあと、この段の記録を自分で扱いたいときだけ、第三引数のコールバックを渡します：

```typescript
import { traceBlock } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

await traceBlock(
  'loadUser',
  async () => {
    return db.user.find(id);
  },
  (record) => {
    logger.debug(`loadUser ${record.duration}ms`); // [!code highlight]
  },
);
```

`traceBlock` の戻り値は、第二引数の中で `return` した値です。使い方は、そのロジックを直接 `await` するのと同じです。

## クラスメソッドにデコレータを付ける

クラスメソッドの中に await が複数あるときは、手書きの `traceBlock` よりデコレータのほうがきれいです。メソッドは必ず **async** です。label を渡さないときの既定は `ClassName.methodName` に近い形です。クラスに `Service` 接尾辞を除いた名前があるときはその短い名前を使うので、スタックを見るとき分かりやすいです。

```typescript
import { Service } from '@aomex/common';
import { traceMethod } from '@aomex/async-trace';

export default class UserService extends Service {
  @traceMethod() // [!code highlight]
  async load() {
    return [];
  }
}
```

ラベルを固定文字列にする：

```typescript
@traceMethod('load-user')
async load() {
  return [];
}
```

引数からラベルを作るか、メソッド終了後にこの段の所要時間を見る：

```typescript
import { Service } from '@aomex/common';
import { traceMethod } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

export default class UserService extends Service {
  @traceMethod( // [!code focus:8]
    (id: number) => {
      return `load-user:${id}`;
    },
    (record) => {
      logger.debug(`${record.label} ${record.duration}ms`);
    },
  )
  async load(id: number) {
    return db.user.find(id);
  }
}
```

`@traceMethod` はこの一回のメソッド呼び出しだけを包みます。メソッド内部でさらに `await` した `traceBlock` / `asyncTrace.run` は、その子ノードになります。

## 既存の木の中で子ノードを開く：run

`asyncTrace.run(label, callback)` は、すでに開いている木の中でもう一段の子ノードを開きます。サイト全体の `traceMiddleware` を掛けず、あるロジックだけ分解するときにも単独で使えます。コールバックは子ノードの `id` を受け取るので、`getRecord` と突き合わせやすいです。

```typescript
import { Router } from '@aomex/web';
import { asyncTrace } from '@aomex/async-trace';

export const router = new Router();

router.get('/report', {
  action: async (ctx) => {
    const data = await asyncTrace.run('build-report', async () => { // [!code focus:8]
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

`run` の戻り値はコールバックの戻り値です。コールバックが例外を投げると、この段の記録に `error` が付き、例外は外側へ続きます。

## 記録をインデント付きテキストにする：toStack

リクエスト終了後、または遅い経路のコールバックで記録を取ったら、`toStack` でインデント付きテキストにします。第一引数は記録の配列、第二引数は一段ごとのインデント空白数で既定は `4`、第三引数は現在の階層で、普通は渡しません。

```typescript
import { asyncTrace, type AsyncTraceRecord } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

function logSlow(record: AsyncTraceRecord) {
  if (record.duration > 500) {
    logger.warn(asyncTrace.toStack([record], 2)); // [!code highlight]
  }
}
```

既定の 4 空白インデント：

```typescript
logger.warn(asyncTrace.toStack([record]));
```

記録にはたいてい `id`、`label`、`start`、`end`、`duration`（ミリ秒）、`parent`、`children`、`error` があります。調査のときは `duration` と `label` を見れば足りることが多いです。

## id で記録を取る：getRecord

`run` のコールバックはこの段の `id` を受け取ります。木がまだ回収されていなければ、`asyncTrace.getRecord(id)` で対応する記録を取れます。取ったのが**根**の記録なら、内部リストから取り除かれ、溜まり続けません。日常では `traceMiddleware` / `traceBlock` / `traceMethod` のコールバックのほうが多く、自分で `getRecord` する必要は少ないです。

```typescript
import { asyncTrace } from '@aomex/async-trace';

await asyncTrace.run('once', async (id) => {
  const current = asyncTrace.getRecord(id);
  return current.label;
});
```

`asyncTrace.records` は、まだ木にまとめていない記録のリストです。フレームワークが後始末で整理します。業務コードはこれに依存して永続化しないでください。

アクセスログは合計時間、トレースは子ステップです。ログに `requestId` を載せる方法は [ログ · withBindings](/ja/core/logger#リクエスト単位のコンテキストwithbindings) を見てください。このパッケージは OpenTelemetry などの分散 trace の代わりにはなりません。サービスをまたぐときは標準の仕組みが必要です。
