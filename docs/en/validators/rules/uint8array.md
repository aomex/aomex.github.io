---
outline: deep
---

# rule.uint8array()

Validates **`Uint8Array`** bytes: raw bytes, signatures, and ciphertext in browsers / generic runtimes. `Buffer` is a subclass of `Uint8Array` and is accepted too.

For shared chaining methods see [Common chains](../chain); below covers **rule-specific** APIs only.

```typescript
import { rule, schema } from '@aomex/common';

export const attestationSchema = schema({
  signature: rule.uint8array().parseFrom('base64').required(), // [!code highlight]
});
// 'SGVsbG8=' → Uint8Array
```

- By default only real `Uint8Array` (including `Buffer`); JSON strings are not auto-converted without `parseFrom`.
- After `parseFrom('hex', 'base64')` the field still infers as `Uint8Array`.
- When you need Node.js `Buffer` only, not a generic `Uint8Array`, use [rule.buffer()](./buffer).
- Browser JSON bodies cannot carry binary—public APIs almost always use strings + `parseFrom`.

### parseFrom(...encodings: 'hex' | 'base64')

**When to use:** REST JSON with hex signatures or base64 image bytes; list several and they are tried in order.

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64').required();
rule.uint8array().parseFrom('hex', 'base64');
```

To accept hex-looking strings without producing bytes, use [string](./string) + `match` or fixed-length [hash](./hash).

For shared chains see [Common chains](../chain); see also [buffer](./buffer), [file](./file), [hash](./hash), [string](./string).
