---
outline: deep
---

# AsyncAPI を生成

[OpenAPI](https://spec.openapis.org/oas/latest.html) が説明するのは HTTP の API です。どのパス、どのメソッド、リクエストボディはどんな形か。[AsyncAPI](https://www.asyncapi.com/docs) が説明するのはリアルタイム通路です。どんなイベントがあるか、受信ペイロードは何か、サーバーはどのメッセージを押し出すか。フロントや接続先は、先に Channel のソースを読まなくても、このドキュメントで契約を見られます。

Channel 上で `payload()` で受信を、`emit()` で送信を宣言します。生成器はこれらの宣言を走査し、一つの AsyncAPI 3.x ドキュメントにします。スクリプトの中でオブジェクトを取ることも、Console コマンドで `asyncapi.json` に落とし、[AsyncAPI UI](/ja/asyncapi/asyncapi-ui) でブラウザからめくることもできます。

`payload()` / `emit()` を載せていないイベントは、ドキュメントの対応する段が空になります。サービスはこれまでどおり動きます。契約は不完全で、つなぎ込みのとき相手は推測するしかありません。

まだ WebSocket の Channel が無いなら、先に [受信 payload](/ja/websocket/payload) と [送信 emit](/ja/websocket/emit) を見てください。Console で落とすには、プロジェクトがコマンドを実行できる必要もあります。入口は [Console アプリケーション入口](/ja/console/) です。`package.json` にはたいてい `aomex` スクリプトがあり、`@aomex/console/bin` を指しています。

`WebsocketApp` は、これまでどおり独立した `src/ws.ts` に置き、そこから export します。AsyncAPI の生成が読むのは Channel の宣言で、引数名は `channels` です。`WebsocketApp` インスタンスは**受け取りません**。`attach` も要りません。ドキュメントを生成するために HTTP を起動しないでください。Console プロセスは Channel ファイルだけを読みます。OpenAPI が `app` を渡すのは、HTTP のグローバル mount と包みを持ち出すためです。リアルタイムの契約は Channel に書かれ、その一式とは別の引数です。

## インストール

プロジェクトルートで：

```bash
pnpm add @aomex/asyncapi-generator
```

`@aomex/websocket` に依存します。プロジェクトがまだ `import { Channel } from '@aomex/websocket'` できないなら、先に [アプリケーション入口](/ja/websocket/) でリアルタイム通路を入れてください。

## 先に Channel 上で契約を書き切る

受信は `payload()`、送信は `emit()` です。実行時の検証、TypeScript の型、ドキュメントは、同じ宣言から来ます。フィールドを変えるときは Channel だけ変え、もう一度生成すれば足ります。

まだ例の Channel が無ければ、`src/channels/ping.channel.ts` を新規作成します。

```typescript
// src/channels/ping.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('ping', { // [!code focus:17]
  mount: [
    payload({
      at: rule.int().optional(),
    }),
    emit({
      event: 'pong',
      description: 'ハートビートの応答',
      data: {
        at: rule.int(),
      },
    }),
  ],
  action: async (ctx) => {
    await ctx.send('pong', { at: ctx.payload.at ?? Date.now() });
  },
});
```

生成器は Channel ディレクトリを走査し、各イベント上の宣言を読みます。`WebsocketApp` のグローバル `mount` は読まないので、アクセスログ、レート制限といったグローバルミドルウェアは、自動ではドキュメントのフィールドになりません。契約は Channel / イベントの `mount` に書きます。

`src/ws.ts` は、これまでどおり `ws` を作って export するだけにし、HTTP 入口の `attach`、ルートからの送信に使います。Console がドキュメントを落とすだけなら、`ws` を import する必要はありません。あるコマンドがさらに `ws.room().send` するなら import して構いませんが、`attach` はしないでください。

## スクリプトの中で直接生成する

`generateAsyncapi` は Channel ディレクトリ（または `Channel` インスタンスの配列）を受け取り、`channels` に書きます。`docs.asyncapi` のバージョンは自分で書く必要があり、`'3.0.0'` か `'3.1.0'` だけです。生成器は推測しません。仕様の説明は [AsyncAPI 3.1](https://www.asyncapi.com/docs/reference/specification/v3.1.0) です。

`info.title` / `info.version` は書かなくても構いません。空のときは、プロジェクトルートの `package.json` の `name` / `version` に戻ります。外向けのドキュメントでは、それでも手で書いておくことを勧めます。

`scripts/generate-asyncapi.ts` を新規作成します（ディレクトリが無ければ先に作ります）。

```typescript
// scripts/generate-asyncapi.ts
import { writeFile } from 'node:fs/promises';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

const document = await generateAsyncapi({ // [!code focus:9]
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});

await writeFile('asyncapi.json', JSON.stringify(document, null, 2));
```

プロジェクトルートで実行します。

```bash
node --import tsx/esm scripts/generate-asyncapi.ts
```

できたときは、ルートに `asyncapi.json` が現れます。エディタで開くと、`ping`、`pong` に関係する channels / operations が見えるはずです。ファイルの中がほとんど空の骨格なら、Channel が `export const channel = new Channel()` しているか、イベントが本当に登録されているかを戻って確認してください。`disabled: true` のイベントは出ません。

`channels` にはインスタンスの配列も直接渡せます。単体テストに向きます。

```typescript
import { generateAsyncapi } from '@aomex/asyncapi-generator';
import { channel } from '../src/channels/ping.channel';

const document = await generateAsyncapi({
  channels: [channel], // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

`ws` や、別に作った `WebsocketApp` を生成器に渡さないでください。型のうえに `app` という引数は無く、渡してもコンパイルは通りません。

## 生成器が扱わない servers などのフィールドを足す

生成器は `channels`、`operations`、`components` を書きます。`servers`、`id`、`defaultContentType`、それに `info` のほかのフィールドは、`docs` に書け、生成時に残ります。生成のあとでドキュメント全体を変えたいときは、`fix` を使います。

```typescript
await generateAsyncapi({
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
    servers: {
      local: {
        host: 'localhost:3000',
        pathname: '/ws',
        protocol: 'ws',
      },
    },
  },
  fix: (data) => { // [!code focus:9]
    data.servers = {
      production: {
        host: 'api.example.com',
        pathname: '/ws',
        protocol: 'wss',
      },
    };
  },
});
```

手元は `ws`、HTTPS のあとは外向けにだいたい `wss` です。`pathname` は `WebsocketApp` の `path` と一致させ、既定は `/ws` です。

`fix` は非同期関数でも構いません。返す直前（またはファイルへ落とす直前）のそのドキュメントオブジェクトを変えます。

## Console で落とし、CI に使う

OpenAPI を落とすのと同じやり方です。`asyncapi()` を `ConsoleApp` の `mount` に載せ、ターミナルで一つのコマンドを走らせます。ターミナルでは段階的に案内します。初期化、Channel ファイルの検索、解析、保存、検証。

Console の入口（よくあるのは `src/cli.ts`）を開き、`mount` に `asyncapi(...)` を足します。元の `commanders(...)` は残します。

```typescript
// src/cli.ts
import { asyncapi } from '@aomex/asyncapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'ja-JP',
  mount: [
    asyncapi({ // [!code focus:9]
      commandName: 'asyncapi',
      channels: './src/channels',
      docs: {
        asyncapi: '3.1.0',
        info: { title: 'Realtime', version: '1.0.0' },
      },
      saveToFile: 'asyncapi.json',
    }),
    commanders('./src/commanders'),
  ],
});

const code = await app.run();
await app.exit(code);
```

`commandName` の既定は `asyncapi` です。`saveToFile` の既定は `asyncapi.json` です。プロジェクトルートで実行します。

```bash
pnpm aomex asyncapi
```

まだスクリプトを設定していなければ、同じ意味です。

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs asyncapi
```

できたときは、ターミナルに保存パスとファイルサイズが出て、検証結果も出ます。ルートに `asyncapi.json` が現れます。検証がエラーや警告を出したら、ターミナルがパスと理由を並べます。先に Channel に戻り、`payload()` / `emit()` を補ってから、もう一度走らせてください。

Console で落とすときは、HTTP 入口を import して `listen` しないでください。`ws.attach` もしないでください。生成器に必要なのは Channel だけです。HTTP 入口が Console プロセスで実行されると、ポートを取りに行くことがあります。

自分でスクリプトから呼ぶときは、前の `generateAsyncapi` を優先してください。段階的なアニメーションが無く、断言を書きやすいです。Console コマンドは、人と CI がターミナルで実行するのに向きます。

## YAML に落とす、またはファイル権限を変える

契約を人の目で diff したい、またはリポジトリに YAML だけ置きたいときは、`saveToFile` を `.yaml` / `.yml` にし、生成器が拡張子で形式を選びます。

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.yaml', // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

落とすファイルのシステム権限を指定する必要があるときは、さらに `fileMode` を渡します。意味は Node がファイルを書くときの `mode` と同じです。特別な権限が要らなければ書かないでください。たとえば所有者だけ読み書き：

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.json',
  fileMode: 0o644, // [!code highlight]
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

変えたあとも `pnpm aomex asyncapi` を実行します。権限を間違えると、ほかの人もファイルを変えられる、または CI のアカウントが書き込めない、ということがあり得ます。

## 複数の Channel 組から、それぞれ一つのドキュメントを出す

公開の通路と管理の通路を二つのドキュメントに分けるときは、`asyncapi()` を複数回載せ、`commandName` と `saveToFile` を変えて、互いを上書きしないようにします。

```typescript
mount: [
  asyncapi({
    commandName: 'asyncapi:public',
    channels: './src/channels/public',
    saveToFile: 'asyncapi-public.json',
    docs: { asyncapi: '3.1.0', info: { title: 'Public WS', version: '1.0.0' } },
  }),
  asyncapi({
    commandName: 'asyncapi:admin',
    channels: './src/channels/admin',
    saveToFile: 'asyncapi-admin.json',
    docs: { asyncapi: '3.1.0', info: { title: 'Admin WS', version: '1.0.0' } },
  }),
  commanders('./src/commanders'),
],
```

```bash
pnpm aomex asyncapi:public
pnpm aomex asyncapi:admin
```

ディレクトリは本当に存在し、中のファイルが `Channel` を export している必要があります。パスを間違えると、生成結果はほとんどイベントの無いドキュメントになります。

ファイルができたら、[AsyncAPI UI](/ja/asyncapi/asyncapi-ui) でブラウザからめくります。Channel のイベントの宣言の仕方は、引き続き [受信 payload](/ja/websocket/payload) と [送信 emit](/ja/websocket/emit) に戻ってください。
