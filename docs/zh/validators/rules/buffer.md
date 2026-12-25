---
outline: deep
---

# rule.buffer()

签名字节、密文、队列任务里的原始数据，在 Node.js 里常常是 `Buffer`。`rule.buffer()` 过关后得到 `Buffer`。默认只接受真正的 `Buffer`。浏览器或普通 JSON body 传不了 Buffer，对外接口几乎都要配合 `parseFrom()`，先收 hex / base64 字符串。

不是 Buffer、也解不出编码时，挂到 [请求实体](/zh/web/body) 后通常 **422**。只要通用 `Uint8Array`、不限定 Node Buffer 时，用 [uint8array](./uint8array)。只检查「像不像 hex」、并不转成字节时，用 [hash](./hash) 或 [string](./string)。可选 / 默认值见 [通用链式](../chain)。

把这段贴进 `src/schemas/attestation.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.buffer().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Buffer`（内容是 `Hello`）
- 没开 `parseFrom` 时，同样的字符串 → 422
- `{ signature: '!!!' }` → 422

## parseFrom(...encodings)

尝试从字符串还原成 `Buffer`。可以写 `'hex'`、`'base64'`，也可以两种都写，按你列出的顺序尝试。REST JSON 传十六进制签名、base64 图片字节时用它。hex 允许带 `0x` 前缀；十六进制长度必须是偶数。

```typescript
import { rule } from '@aomex/common';

rule.buffer().parseFrom('base64');
rule.buffer().parseFrom('hex', 'base64');
```

- `parseFrom('hex')` 时 `'48656c6c6f'` 或 `'0x48656c6c6f'` → `Buffer`
- 奇数长度的 hex（例如 `'abc'`）→ 422
- 已经是 `Buffer` 的值，不必经过字符串解码，直接通过

相近：[uint8array](./uint8array)、[file](./file)、[hash](./hash)、[string](./string)。
