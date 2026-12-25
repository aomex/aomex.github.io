---
outline: deep
---

# rule.stream()

导出任务的源流、子进程 stdout、内部 job 管道，手里拿到的是 Node.js 的流对象（`stream.Stream` 的实例）。`rule.stream()` 检查这一点。过关后类型是流。

JSON 反序列化出来的不会是真正的流。普通 HTTP JSON 路由上不要指望本规则。它更适合脚本、内部任务、或你已经在进程里拿到流的场景。上传的文件对象用 [file](./file)；已经读进内存的字节用 [buffer](./buffer)。

没有 `default()`。需要「可以不传」时用 [optional](../chain)。也没有其它专属链式方法。手动校验写法见 [validate](../validate)。

把这段贴进 `src/schemas/export.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const exportInput = schema({
  format: rule.literal('csv'),
  source: rule.stream(), // [!code highlight]
});
```

在脚本里校验。新建 `src/scripts/check-export.ts`（导入路径按你放脚本的位置改）：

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

- `Readable.from([...])` → 通过，`data.source` 是流
- `{ format: 'csv', source: { foo: 1 } }` → 校验失败
- 若你把同一份 schema 挂到 HTTP body，客户端无法直接提交流对象，请求通常 **422**。文件上传请走 multipart 和 [rule.file()](./file)
