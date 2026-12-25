---
outline: deep
---

# rule.uint8array()

校验 **Uint8Array** 字节：浏览器 / 通用运行时里的原始字节、签名、密文。Buffer 是 Uint8Array 的子类，也会被接受。

通用链见 [通用链式](../chain)，下文只写**本规则专属**方法。

```typescript
import { rule, schema } from '@aomex/common';

export const attestationSchema = schema({
  signature: rule.uint8array().parseFrom('base64').required(), // [!code highlight]
});
// 'SGVsbG8=' → Uint8Array
```

- 默认只收真 Uint8Array（含 Buffer）；未开 parseFrom 时 JSON 字符串不会自动转。
- parseFrom('hex', 'base64') 后字段推断仍为 Uint8Array。
- 只要 Node.js Buffer、不要普通 Uint8Array 时，用 [rule.buffer()](./buffer)。
- 浏览器 JSON body 不能直接传二进制——对外几乎都走字符串 + parseFrom。

### parseFrom(...encodings: 'hex' | 'base64')

**什么时候用：** REST JSON 传 hex 签名、base64 图片字节；可列多种按实现尝试。

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64').required();
rule.uint8array().parseFrom('hex', 'base64');
```

只验「像 hex 的字符串」不转字节时用 [string](./string) + match 或定长 [hash](./hash)。

通用链见 [通用链式](../chain)；[buffer](./buffer)、[file](./file)、[hash](./hash)、[string](./string)。
