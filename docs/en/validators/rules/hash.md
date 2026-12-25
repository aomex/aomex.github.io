---
outline: deep
---

# rule.hash()

`contentMd5` on an upload callback, an object-storage etag, and a file sha256 fingerprint look like a hex digest. `rule.hash(algorithm)` does **not** compute the hash for you. It only looks at the characters: the length must match that algorithm, and only `0-9`, `a-f` are allowed (either case). After a pass the type is `string`.

Wrong length, a `0x` prefix, or a non-hex character such as `g` usually returns **422** after mounting on [Request body](/en/web/body). This rule has no dedicated chain methods. The algorithm is chosen only in the factory argument. Optional fields and defaults are on [Common chains](../chain).

“Any hex, no algorithm length” uses [string](./string) plus `match`. To convert to bytes, use [buffer](./buffer) or [uint8array](./uint8array). If the client sends Base64, this rule does not decode it.

Paste this into `src/schemas/callback.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const callbackBody = schema({
  contentMd5: rule.hash('md5'),
});
```

- `'d41d8cd98f00b204e9800998ecf8427e'` (32 hex characters) → pass
- One character short, one extra, or containing `g` → 422

## Factory argument: algorithm

The algorithm goes inside the parentheses of `rule.hash(...)`. If you misspell a name, trust the type hint.

| Algorithm | Hex length | Common use |
| --- | --- | --- |
| `md5` / `md4` | 32 | Legacy checksums |
| `sha1` | 40 | Git, old etags |
| `sha256` | 64 | File fingerprints, object storage |
| `sha384` | 96 | Longer SHA-2 |
| `sha512` | 128 | Longer SHA-2 |
| `ripemd128` / `tiger128` | 32 | Less common integrations |
| `ripemd160` / `tiger160` | 40 | Less common integrations |
| `tiger192` | 48 | Less common integrations |
| `crc32` / `crc32b` | 8 | Short checksums |

Object-storage etags often use sha256:

```typescript
import { rule, schema } from '@aomex/common';

export const objectBody = schema({
  etag: rule.hash('sha256'),
});
```

64 hex characters pass. Switching to an md5-length 32-character string returns 422.
