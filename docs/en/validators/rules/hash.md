---
outline: deep
---

# rule.hash()

Validates **hex hash string shape** (fixed length per algorithm): `contentMd5`, `etag`, sha256 fingerprints (does not compute a hash—only format).

For shared chaining methods see [Common chains](../chain); below covers **rule-specific** APIs only.

```typescript
import { rule, schema } from '@aomex/common';

export const callbackSchema = schema({
  contentMd5: rule.hash('md5').required(), // [!code highlight]
});
// 'd41d8cd98f00b204e9800998ecf8427e' → passes
```

- Infers as `string` after success.
- Algorithm is chosen only at the factory: md5 / sha1 / sha256 / sha512, etc.; `0x` prefixes or Base64 usually fail.

Pick the algorithm in the factory parameter: `md5`, `sha1`, `sha256`, `sha512`, etc. Upload callbacks and object-storage etags often use **sha256** (64 hex chars):

```typescript
import { rule, schema } from '@aomex/common';

export const objectSchema = schema({
  etag: rule.hash('sha256').required(),
});
// 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' → passes
```

For unknown algorithms, follow type hints and runtime errors.

For shared chaining see [Common chains](../chain); similar shapes: [string](./string), [buffer](./buffer), [file](./file).