---
outline: deep
---

# rule.url()

Avatar addresses, home pages, payment callbacks, and doc links are full URLs. `rule.url()` requires the string to parse as a URL, with a scheme on the allow list. By default only `http` and `https` are accepted. After a pass you still get the address string you sent, type `string`.

Missing `://`, a scheme not on the list, or a value that is not a URL at all, usually returns **422** after mounting on [Request body](/en/web/body). Optional fields and defaults are on [Common chains](../chain).

When the avatar is optional, paste this into `src/schemas/profile.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  avatar: rule.url().optional(),
});
```

- `{ avatar: 'https://cdn.example.com/u/1.png' }` → pass
- `{ avatar: 'not a url' }` or `'ftp://files.example.com/a'` (ftp is not on the default scheme list) → 422

This rule’s dedicated method is `scheme()`.

## scheme(schemes: string[])

**Replace** the allowed scheme list (do not append to the default). Scheme names are case-insensitive. If you do not call it, the default is `['http', 'https']`.

Change it when production callbacks must be HTTPS, an internal mirror allows both http and https, or a less common scheme (such as ftp) must be listed explicitly.

```typescript
import { rule } from '@aomex/common';

rule.url().scheme(['https']);
rule.url().scheme(['https', 'http']);
```

A full callback-field example:

```typescript
import { rule, schema } from '@aomex/common';

export const webhookBody = schema({
  callback: rule.url().scheme(['https']),
});
```

- `'https://hooks.example.com/pay'` → pass
- `'http://hooks.example.com/pay'` → 422 (http is not on the list)

`scheme(['https'])` replaces the default list. If you still want http, include `'http'` as well.

Nearby: [email](./email), [string](./string), [ip](./ip).
