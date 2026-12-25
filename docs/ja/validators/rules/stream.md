---
outline: deep
---

# rule.stream()

エクスポートジョブの源流、子プロセスの stdout、内部 job のパイプでは、手元にあるのは Node.js のストリームオブジェクト（`stream.Stream` のインスタンス）です。`rule.stream()` はこれを確認します。通過後の型はストリームです。

JSON をデシリアライズしても、本物のストリームにはなりません。普通の HTTP JSON ルートでこのルールを期待しないでください。スクリプト、内部ジョブ、またはすでにプロセス内でストリームを持っている場面に向きます。アップロードしたファイルオブジェクトは [file](./file)。すでにメモリへ読み込んだバイトは [buffer](./buffer)。

`default()` はありません。「省略してよい」ときは [optional](../chain) を使います。ほかの専用チェーンメソッドもありません。手動検証の書き方は [validate](../validate) を見てください。

この断片を `src/schemas/export.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const exportInput = schema({
  format: rule.literal('csv'),
  source: rule.stream(), // [!code highlight]
});
```

スクリプトで検証します。`src/scripts/check-export.ts` を新規作成します（import パスはスクリプトの置き場所に合わせて変えます）。

```typescript
import { Readable } from 'node:stream';
import { validate } from '@aomex/common';
import { exportInput } from '../schemas/export.schema';

const input = { // [!code focus:6]
  format: 'csv' as const,
  source: Readable.from(['id,name\n', '1,Ada\n']),
};

const data = await validate(input, exportInput);
```

- `Readable.from([...])` → 通過。`data.source` はストリーム
- `{ format: 'csv', source: { foo: 1 } }` → 検証失敗
- 同じ schema を HTTP の body に載せると、クライアントはストリームオブジェクトを直接送れず、リクエストはふつう **422**。ファイルアップロードは multipart と [rule.file()](./file) を使う
