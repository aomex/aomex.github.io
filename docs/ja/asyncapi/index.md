---
outline: deep
---

# AsyncAPI の生成

OpenAPI が HTTP を述べるのに対し、リアルタイムチャンネルは **AsyncAPI** です。Channel 上で `payload()` / `emit()` をすでに宣言していれば——生成器がそれを AsyncAPI 3.x にスキャンし、フロント、連携先、[AsyncAPI UI](/ja/asyncapi/asyncapi-ui) 向けのドキュメントになります。

payload / emit を掛けていないイベントは、ドキュメント上の該当箇所が空になります。サービスは動きますが契約は欠けており、連携側は推測するしかありません。

```bash
pnpm add @aomex/asyncapi-generator
```

## まず Channel に契約を書き切る

入站は `payload()`、出站は `emit()` です。実行時の検証と型の絞り込みは同じソースです——一箇所変えれば両方とも変わります。

```typescript
// src/channels/chat.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:18]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().max(2000),
    }),
    emit({
      event: 'chat.message',
      description: '房间内聊天消息',
      data: {
        from: rule.string(),
        text: rule.string(),
      },
    }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
  },
});
```

## スクリプトで直接生成

`generateAsyncapi` は Channel ディレクトリ（またはインスタンス配列）を受け取ります。`docs.asyncapi` のバージョン（`3.0.0` または `3.1.0`）は自分で書く必要があります——生成器は推測しません：

```typescript
import { writeFile } from 'node:fs/promises';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

const document = await generateAsyncapi({ // [!code focus:8]
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});

await writeFile('asyncapi.json', JSON.stringify(document, null, 2));
```

生成器が触れないフィールド（`servers` など）が要るときは `fix` で Document を直します：

```typescript
await generateAsyncapi({
  channels: './src/channels',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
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

## Console で落盤（CI 向け）

OpenAPI 落盤と同じ型：`ConsoleApp` に載せ、ターミナルで 1 コマンド。`commandName` のデフォルトは `asyncapi`；`saveToFile` のデフォルトは `asyncapi.json`。`.yaml` / `.yml` も可（拡張子で形式を選びます）。

```typescript
import { asyncapi } from '@aomex/asyncapi-generator';
import { commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
  mount: [ // [!code focus:12]
    asyncapi({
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
```

```bash
pnpm aomex asyncapi
# 或：node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs asyncapi
```

人が diff しやすい、YAML だけリポジトリに置きたいときは `saveToFile` を `.yaml` / `.yml` に（OpenAPI 落盤と同じ規則）：

```typescript
asyncapi({
  commandName: 'asyncapi',
  channels: './src/channels',
  saveToFile: 'asyncapi.yaml',
  docs: {
    asyncapi: '3.1.0',
    info: { title: 'Realtime', version: '1.0.0' },
  },
});
```

複数の Channel ツリーごとに別ドキュメントが要るときは、`asyncapi()` を複数回マウントし `commandName`（と `saveToFile`）を変えます：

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

CLI 実行時はスピナーで数ステップ出ます（探索 → 解析 → 保存 → 検証）。自分のスクリプトでは上の `generateAsyncapi` を優先するとアサートしやすく、スピナーもありません。

## 次のステップ

- [AsyncAPI UI](/ja/asyncapi/asyncapi-ui) —— ブラウザで閲覧
- 出站 [emit](/ja/websocket/emit) / 入站 [payload](/ja/websocket/payload)
- [イベントルーティング](/ja/websocket/channel)