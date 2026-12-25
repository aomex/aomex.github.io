---
outline: deep
---

# rule.uint8array()

通用运行时里的原始字节、签名、密文，更常见的类型是 `Uint8Array`，不绑死 Node 的 `Buffer`。`rule.uint8array()` 过关后得到 `Uint8Array`。`Buffer` 是 `Uint8Array` 的子类，也会被接受。

默认只接受真正的 `Uint8Array`（含 Buffer）。JSON body 传不了二进制，对外接口几乎都要配合 `parseFrom()`，先收 hex / base64 字符串。解不出编码时，挂到 [请求实体](/zh/web/body) 后通常 **422**。

只要 Node.js 的 `Buffer`、不要普通 `Uint8Array` 时，用 [buffer](./buffer)。只检查 hex 形态、不转字节时，用 [hash](./hash) 或 [string](./string)。可选 / 默认值见 [通用链式](../chain)。

把这段贴进 `src/schemas/attestation.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.uint8array().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Uint8Array`
- 没开 `parseFrom` 时，同样的字符串 → 422

## parseFrom(...encodings)

尝试从字符串还原成 `Uint8Array`。可以写 `'hex'`、`'base64'`，也可以两种都写。REST JSON 传十六进制签名、base64 图片字节时用它。hex 允许 `0x` 前缀，长度必须是偶数。

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64');
rule.uint8array().parseFrom('hex', 'base64');
```

- `'48656c6c6f'` 在 `parseFrom('hex')` 下 → `Uint8Array`
- 奇数长度 hex → 422
- 已经是 `Uint8Array` 或 `Buffer` 的值直接通过

相近：[buffer](./buffer)、[file](./file)、[hash](./hash)、[string](./string)。
