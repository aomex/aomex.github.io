---
outline: deep
---

# 応答時間

「この API は遅いのか」を調べるとき、いちばん手早いのは**その応答自身が何を載せているか**を見ることです。`@aomex/response-time` の `responseTime()` は、各 HTTP 応答ヘッダにサーバー側の処理時間を書き込みます。ヘッダ名は `X-Response-Time`、値は `12.345ms` のような形です。ブラウザの Network パネル、ゲートウェイ、API テストから直接読めます。

設定項目はありません。このヘッダが欲しければ載せ、要らなければ載せないだけです。**ログファイルには書きません**。処理時間をログ基盤へ送り、ルート単位でアラートしたいときは、[HTTP アクセスログ](/ja/web/middleware/access-log) の `duration` を使います。ヘッダは今このリクエストを見ている人向け、ログはあとから集計する向けです。すでに動く [Web アプリ](/ja/web/) がある前提です。ミドルウェアは `src/web.ts` の `mount` 配列に置き、前にあるほど先にリクエストを受けます。不慣れなら先に [ミドルウェア](/ja/core/middleware) を見てください。

プロジェクトのルートで実行します：

```bash
pnpm add @aomex/response-time
```

## 載せれば curl で処理時間が見える

`responseTime()` にオプションはありません。オブジェクトを渡さないでください。`routers` の前、アクセスログの近くに置きます。成功も失敗もヘッダが付くようにするためです。アクセスログがまだなら、`responseTime()` と `routers` だけでも構いません。

```typescript
// src/web.ts
import { responseTime } from '@aomex/response-time';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    responseTime(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

すでに [HTTP アクセスログ](/ja/web/middleware/access-log) に沿って `httpAccessLog()` を載せているなら、処理時間ヘッダはその隣で十分です：

```typescript
import { httpAccessLog } from '@aomex/access-log';
import { responseTime } from '@aomex/response-time';

mount: [ // [!code focus:5]
  responseTime(),
  httpAccessLog(),
  routers('./src/routers'),
],
```

プロジェクトのルートで `pnpm start` を実行し、続けて：

```bash
curl -i http://localhost:3000/users
```

成功時、応答ヘッダに次のような行があります（大文字小文字は区別されず、数字は毎回変わります）：

```http
X-Response-Time: 3.421ms
```

同じアドレスをブラウザで開き、Network でそのリクエストをクリックしても応答ヘッダで読めます。わざと 400 になる API を叩いても、このヘッダは出るはずです。業務の action では使わず、手で書く必要もありません。

`responseTime()` は `ctx` にフィールドを足しません。

`routers` の**後ろ**に載せると、ルートがすでに応答を出しているのでヘッダは付かず、`curl -i` に `X-Response-Time` は見えません。

## この数字が測っている区間

`X-Response-Time` が測るのは、**リクエストがこのミドルウェアに入ってから、フレームワークが応答を渡す準備ができるまで**です。「ルートを変える前後で、同じ呼び出しが Node の中で何ミリ秒かかったか」を比べるのに向いています。

ユーザーがクリックして画面が見えるまでの合計時間**ではありません**。前段には DNS、TLS、ゲートウェイ待ち、body のダウンロードがあります。ヘッダが `5ms` なのにユーザーは 2 秒待った、というときは、遅い箇所がこの Node プロセスの外かもしれません。経路全体は [非同期トレース](/ja/core/async-trace) を使います。

公開 API で呼び出し側にサーバー処理時間を見せたくないときは、Nginx / ゲートウェイで `X-Response-Time` を剥がせます。社内や自分のフロントなら残してよいことが多いです。ヘッダだけ出してディスクに残さない場合、ピーク時の調査はアクセスログやゲートウェイログの処理時間に頼ります。毎回の応答ヘッダを全部保存できないからです。

| 見えるもの | 誰が使うか | 無いとどうなるか |
| --- | --- | --- |
| 応答ヘッダ `X-Response-Time` | ブラウザ、ゲートウェイ、テストのアサーション | ログか自分で計測するしかない |
| アクセスログの処理時間 | ログ基盤、ルート単位の集計 | [HTTP アクセスログ](/ja/web/middleware/access-log) を参照 |

本番では `httpAccessLog()` と一緒に開くことが多いです。アクセスログ自体は、やはりゲートウェイ側を優先します。ローカルで端末ログだけ見るならアクセスログだけで足り、Network で処理時間を突き合わせたいときに本ミドルウェアを載せます。

「閾値」「サンプリング率」のようなオプションはありません。遅いリクエストに追加のトレースを付けたいときは、非同期トレースか自分のミドルウェアを使います。
