---
outline: deep
---

# rule.string()

Nicknames, titles, search terms, and notes are all a stretch of text. `rule.string()` requires this field to be a string. After a pass the type is `string`. By default the empty string `''` counts as “omitted”: if the field is required, submitting `''` fails.

How to write a schema (field table) is on [schema](../schema). Optional fields and defaults are on [Common chains](../chain). Mounting on a route is on [Request body](/en/web/body) or [Query string](/en/web/query). When validation fails, the route usually returns **422**.

Paste this into `src/schemas/profile.schema.ts` (create the file if it does not exist):

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  displayName: rule.string().trim().length({ min: 1, max: 32 }), // [!code highlight]
  bio: rule.string().trim().optional(),
});
```

- `{ displayName: '  Ada  ' }` → `displayName` is `'Ada'` (trim spaces first, then measure length)
- `{ displayName: '' }` or more than 32 characters → 422
- `bio` omitted or sent as `''` → `undefined` (`optional()` treats the empty string as omitted)

For emails, links, and UUIDs, use the dedicated factories listed at the end. The rest of this page covers string’s own methods.

## trim(is?: boolean)

Drop leading and trailing spaces, then run later length and regex checks. Forms, paste, and IMEs often include spaces. Without trim, `' Ada'` and `'Ada'` look the same but miss in the database.

```typescript
import { rule } from '@aomex/common';

rule.string().trim();
rule.string().trim().length({ min: 1, max: 32 });
```

The default is **not** to trim. If you need to keep the spaces, skip this call. If it is already on and you want it off, write `trim(false)`.

## length(n | { min?, max? })

Limit length. `length(6)` means exactly 6 characters. `length({ min: 8, max: 128 })` means at least 8 and at most 128. Length uses JavaScript `.length` (UTF-16 code units).

Fixed-length codes, a minimum password length, and a notes cap all fit here.

```typescript
import { rule } from '@aomex/common';

rule.string().length(6);
rule.string().length({ min: 8, max: 128 });
```

When used with `trim()`, length is measured on the string **after trim**. Too short or too long → 422.

## match(pattern: RegExp)

Require the string to match the regex you give. Usernames that must start with a letter, or invite codes with a fixed format, can use this.

```typescript
import { rule } from '@aomex/common';

rule.string().trim().match(/^[a-z][a-z0-9_]{2,31}$/i);
```

- `'ada_01'` → pass
- `'Ada!'` → 422

For “must be an email”, use [rule.email()](./email). For “must be a link”, use [rule.url()](./url). A hand-rolled regex often leaves the OpenAPI `format` inaccurate.

## allowEmptyString()

By default `''` counts as omitted. After `allowEmptyString()`, the empty string is a legal string and stays as-is.

A search box that still submits `q=` when cleared, notes that may store an explicit empty string, and a controlled frontend component with `value=""`, all need this.

```typescript
import { rule } from '@aomex/common';

rule.string().allowEmptyString().default('');
```

- Send `''` → `''`
- If `allowEmptyString()` is off and `optional()` is on, `''` often becomes `undefined`

If the field may be omitted and the empty string should still be legal, remember to call `allowEmptyString()`.

Dedicated shapes: [email](./email) · [url](./url) · [uuid](./uuid) · [ulid](./ulid) · [ip](./ip) · [hash](./hash).
