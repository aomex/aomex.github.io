---
outline: deep
---

# rule.ip()

Client addresses on an allowlist, VPN peers, and resolver addresses want an IP **literal**, not a hostname. `rule.ip()` picks the version in the factory: `'v4'`, `'v6'`, or both. After a pass the type is `string`. This rule does not resolve names such as `example.com`.

A bad format or the wrong version usually returns **422** after mounting on [Request body](/en/web/body). Optional fields and defaults are on [Common chains](../chain). CIDR range checks belong in the action, with a dedicated library.

Paste this into `src/schemas/allowlist.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const allowlistBody = schema({
  peer: rule.ip('v4'),
});
```

- `{ peer: '203.0.113.10' }` → pass
- `{ peer: '2001:db8::1' }` (you required v4) or `'example.com'` → 422

## Factory argument: version

The version is chosen only in the factory. There is no `.v6()` chain method.

```typescript
import { rule } from '@aomex/common';

rule.ip('v4');
rule.ip('v6');
rule.ip(['v4', 'v6']);
```

When both are allowed, v4 and v6 literals both pass.

## match(pattern: RegExp)

After the IP is already legal, add a regex. You can use it to allow only an obvious private prefix (for example starting with `10.`). Full CIDR belongs in the action.

```typescript
import { rule } from '@aomex/common';

rule.ip('v4').match(/^10\./);
```

- `'10.0.0.1'` → pass
- `'203.0.113.1'` → IP is legal, but match fails → 422

Nearby: [string](./string), [url](./url).
