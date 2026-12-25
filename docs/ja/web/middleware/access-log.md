---
outline: deep
---

# アクセスログ

アプリ内で「誰がどの HTTP ルートを叩き、何ミリ秒かかったか」を見たい——`@aomex/access-log` の `httpAccessLog()` を使う。リクエスト終了時に 1 行書く。

**本番では Nginx の access_log を優先**（またはゲートウェイ同梱）。本パッケージが向くのはローカル開発、前段にリバースプロキシが無いとき、そして **userId / テナント / traceId** のように Node に入ってからしか取れないフィールドを行に載せたいとき。

```bash
pnpm add @aomex/access-log
```

## routers の前に載せる

`httpAccessLog()` は `routers` の**前**に置く。玉ねぎ一通り終わったあと 1 行書く。404 や検証 422 も記録される。後ろすぎると、所要時間や早期 return が「サイト全体の監査」と揃わない。

```typescript
import { httpAccessLog } from '@aomex/access-log';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    httpAccessLog(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

何も渡さないと既定でコンソールへ、だいたい combined 風：ip、method、url、statusCode、duration、contentLength。ローカル直結ならこれで十分。遅いルートを追うときは [応答時間](/ja/web/middleware/response-time) も足す。

::: warning
routers の**後ろ**に載せると、鎖全体の所要時間や早期 404 が「サイト全体の監査」と合わないことがある。
:::

## 形式を変え、ファイルに落とす

本番で ELK / Loki のフィールド順に合わせる、またはファイルに書くときは `format` + `transports`。`format` は `HttpAccessLogToken` を並べて組み立てるのが安全。手打ちプレースホルダは打ち間違いやすい。

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';
import { FileTransport } from '@aomex/logger';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
    HttpAccessLogToken.contentType,
  ].join(' '),
  transports: [new FileTransport({ file: './logs/access.log' })], // [!code highlight]
});
```

前段に Nginx があり、アプリ層の行が要らないときは、既定のコンソール出力を残したままにしない——次のどちらかで十分（ミドルウェアは `next()` だけして行を書かない）：

```typescript
httpAccessLog({ transports: [] });
```

```typescript
httpAccessLog({ disabled: true });
```

本番で Nginx があるときは**優先**してゲートウェイの `access_log` を使う。カスタム token が要る、または前段にプロキシが無いときだけアプリ層で落とす／収集に流し、業務ログとは分離する。

## userId を行に載せる

ログは `await next()` の**後**に書くため、内側の認証で付いた `ctx.auth` は通常読める。`customTokens` で `format` に業務フィールドを差し込む。コールバックにはフルの `WebContext` が渡る。

```typescript
httpAccessLog({
  format: `${HttpAccessLogToken.method} ${HttpAccessLogToken.url} [userId] ${HttpAccessLogToken.statusCode}`,
  customTokens: { // [!code highlight]
    userId: (ctx) => {
      return String(ctx.auth?.bearer?.data?.userId ?? '-');
    },
  },
});
```

[応答時間](/ja/web/middleware/response-time) と併用することも多い。ヘッダの `X-Response-Time` はクライアント／ゲートウェイ向け、ログの duration は収集基盤向け。

アクセスログはトラフィックと所要時間の把握向け。**機微な操作の唯一の監査**にはしない——注文や権限変更は業務ログや監査テーブルへ。

## 次のステップ

- 応答ヘッダの所要時間：[応答時間](/ja/web/middleware/response-time)
- WebSocket の接続／メッセージアクセスログ：[アクセスログ（WebSocket）](/ja/websocket/access-log)
- レベル別出力／requestId：[ログ](/ja/core/logger)