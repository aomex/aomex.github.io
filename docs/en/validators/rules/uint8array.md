---
outline: deep
---

# rule.uint8array()

Raw bytes, signatures, and ciphertext in a generic runtime more often use `Uint8Array`, not Node’s `Buffer`. After `rule.uint8array()` passes you get a `Uint8Array`. `Buffer` is a subclass of `Uint8Array`, so it is accepted too.

By default only a real `Uint8Array` (including Buffer) is accepted. A JSON body cannot send binary, so public APIs almost always pair this with `parseFrom()` and accept a hex / base64 string first. If the encoding cannot be decoded, mounting on [Request body](/en/web/body) usually returns **422**.

When you only want Node.js `Buffer` and not a plain `Uint8Array`, use [buffer](./buffer). When you only check hex shape and do not convert to bytes, use [hash](./hash) or [string](./string). Optional fields and defaults are on [Common chains](../chain).

Paste this into `src/schemas/attestation.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.uint8array().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Uint8Array`
- Without `parseFrom`, the same string → 422

## parseFrom(...encodings)

Try to restore a string into a `Uint8Array`. You can write `'hex'`, `'base64'`, or both. Use it when a REST JSON API sends a hex signature or base64 image bytes. Hex may include a `0x` prefix. Length must be even.

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64');
rule.uint8array().parseFrom('hex', 'base64');
```

- `'48656c6c6f'` under `parseFrom('hex')` → `Uint8Array`
- Odd-length hex → 422
- A value that is already a `Uint8Array` or `Buffer` passes directly

Nearby: [buffer](./buffer), [file](./file), [hash](./hash), [string](./string).
