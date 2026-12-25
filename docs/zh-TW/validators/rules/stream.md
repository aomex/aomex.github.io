---
outline: deep
---

# rule.stream()

匯出任務的源流、子程序 stdout、內部 job 管道，手裡拿到的是 Node.js 的流物件（`stream.Stream` 的例項）。`rule.stream()` 檢查這一點。過關後型別是流。

JSON 反序列化出來的不會是真正的流。普通 HTTP JSON 路由上不要指望本規則。它更適合指令碼、內部任務、或你已經在程序裡拿到流的場景。上傳的檔案物件用 [file](./file)；已經讀進記憶體的位元組用 [buffer](./buffer)。

沒有 `default()`。需要「可以不傳」時用 [optional](../chain)。也沒有其它專屬鏈式方法。手動校驗寫法見 [validate](../validate)。

把這段貼進 `src/schemas/export.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const exportInput = schema({
  format: rule.literal('csv'),
  source: rule.stream(), // [!code highlight]
});
```

在腳本里校驗。新建 `src/scripts/check-export.ts`（匯入路徑按你放指令碼的位置改）：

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

- `Readable.from([...])` → 通過，`data.source` 是流
- `{ format: 'csv', source: { foo: 1 } }` → 校驗失敗
- 若你把同一份 schema 掛到 HTTP body，客戶端無法直接提交流物件，請求通常 **422**。檔案上傳請走 multipart 和 [rule.file()](./file)
