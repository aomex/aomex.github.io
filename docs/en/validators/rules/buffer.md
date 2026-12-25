---
outline: deep
---

# rule.buffer()

Signature bytes, ciphertext, and raw queue-job data are often a `Buffer` in Node.js. After `rule.buffer()` passes you get a `Buffer`. By default only a real `Buffer` is accepted. Browsers and ordinary JSON bodies cannot send a Buffer, so public APIs almost always pair this with `parseFrom()` and accept a hex / base64 string first.

If the value is not a Buffer and the encoding cannot be decoded, mounting on [Request body](/en/web/body) usually returns **422**. When you only need a generic `Uint8Array` and do not require a Node Buffer, use [uint8array](./uint8array). When you only check “does this look like hex” and do not convert to bytes, use [hash](./hash) or [string](./string). Optional fields and defaults are on [Common chains](../chain).

Paste this into `src/schemas/attestation.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.buffer().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Buffer` (contents are `Hello`)
- Without `parseFrom`, the same string → 422
- `{ signature: '!!!' }` → 422

## parseFrom(...encodings)

Try to restore a string into a `Buffer`. You can write `'hex'`, `'base64'`, or both; they are tried in the order you list. Use it when a REST JSON API sends a hex signature or base64 image bytes. Hex may include a `0x` prefix. Hex length must be even.

```typescript
import { rule } from '@aomex/common';

rule.buffer().parseFrom('base64');
rule.buffer().parseFrom('hex', 'base64');
```

- With `parseFrom('hex')`, `'48656c6c6f'` or `'0x48656c6c6f'` → `Buffer`
- Odd-length hex (for example `'abc'`) → 422
- A value that is already a `Buffer` does not go through string decoding; it passes directly

Nearby: [uint8array](./uint8array), [file](./file), [hash](./hash), [string](./string).
