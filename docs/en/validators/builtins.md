---
outline: deep
---

# Validator list

`rule.xxx()` is a factory for “what this field should look like”. Write `rule.email()` when the field must be an email. Write `rule.int()` when it must be an integer. This page helps you find the factory for the job in front of you. After you pick one, open its dedicated page for that factory’s own methods (for example `trim` on strings, `min` on integers).

Almost every factory can also attach [Common chains](./chain), such as `optional()`, `default()`, `refine()`, `transform()`. Whether factory-specific methods and common chains can sit together is whatever the editor completes. Where a single `rule` is imported, and how to run a first check, is on [Validators](./).

```typescript
import { rule, schema } from '@aomex/common';

export const task = schema({
  email: rule.email(),
  page: rule.int().min(1).default(1),
  avatar: rule.file(),
});
```

Those three fields cover most daily work: an email identity, a pagination integer, an uploaded file. Match the rest against the task table below.

- `rule.file()` is registered only in `@aomex/web` projects. A Console-only entry usually does not have it. Upload endpoints are on [File upload](/en/web/attach).
- After combinators (`oneOf`, `array`, `tuple`…) pass, the type is a nested object, a tuple, or a union. See each dedicated page.
- When no built-in factory fits, write a [custom validator](/en/advanced/validator). Do not describe a whole public API with `rule.any()`.

Pagination often uses `default(1)`. PATCH often uses field-level `optional()`, or schema [partial](./schema).

## Write a field table you can run first

Put common factories in a schema so routes can reuse it later. Create `src/schemas/signup.schema.ts`:

```typescript
// src/schemas/signup.schema.ts
import { rule, schema, type Validator } from '@aomex/common';

export const signupSchema = schema({ // [!code focus:6]
  email: rule.email(),
  password: rule.string().length({ min: 8, max: 128 }),
  age: rule.int().min(0).max(150).optional(),
  role: rule.enum(['member', 'admin']).default('member'),
});

export type Signup = Validator.Infer<typeof signupSchema>;
```

`Validator.Infer<typeof signupSchema>` is the object type after a successful check. `email` is `string`, `age` is `number | undefined`, and `role` is always present (it falls back to `'member'` when omitted).

Run a check in a script. Create `src/scripts/check-signup.ts`:

```typescript
import { validate } from '@aomex/common';
import { signupSchema } from '@/schemas/signup.schema';

const data = await validate( // [!code highlight]
  {
    email: 'ada@example.com',
    password: 'correct-horse',
  },
  signupSchema,
);

console.log(data);
```

Run this in the project root:

```bash
node --import tsx/esm src/scripts/check-signup.ts
```

On success the terminal should show `role: 'member'`, because you did not send `role` and the default filled it in. The full script pattern is on [Manual validation](./validate).

Writing an email as `rule.string().match(...)` can reject some bad values, but the dedicated `rule.email()` gives clearer errors and OpenAPI. When a public resource id should be `rule.uuid()`, do not stop at a bare `rule.string()`.

## Find a factory by task

| You want to… | Go here |
| --- | --- |
| Username, notes, search terms | [`rule.string()`](./rules/string) |
| Pagination, counts, auto-increment ids | [`rule.int()`](./rules/int) |
| Amounts, ratios (decimals) | [`rule.decimal()`](./rules/decimal) or [`rule.number()`](./rules/number) |
| Toggles, agreeing to terms | [`rule.boolean()`](./rules/boolean) |
| Register email, login account | [`rule.email()`](./rules/email) |
| Callback URL, redirect link | [`rule.url()`](./rules/url) |
| Resource id (UUID / ULID) | [`rule.uuid()`](./rules/uuid) · [`rule.ulid()`](./rules/ulid) |
| Effective time, booking slot | [`rule.date()`](./rules/date) |
| Fixed enum (role, status) | [`rule.enum()`](./rules/enum) · [`rule.literal()`](./rules/literal) |
| Nested object in JSON body | [`rule.object()`](./rules/object) or a field-table literal |
| Tag list, batch of ids | [`rule.array()`](./rules/array) |
| Heterogeneous array by position (start/end pair, argv) | [`rule.tuple()`](./rules/tuple) |
| Config bag with dynamic keys | [`rule.record()`](./rules/record) |
| Payment method / multi-shape webhook | [`rule.oneOf()`](./rules/one-of) · [`rule.anyOf()`](./rules/any-of) |
| Avatar, attachment multipart | [`rule.file()`](./rules/file) + [File upload](/en/web/attach) |
| Big integers, hash strings, IP | [`rule.bigint()`](./rules/bigint) · [`rule.hash()`](./rules/hash) · [`rule.ip()`](./rules/ip) |
| Buffer / Uint8Array / stream fields | [`rule.buffer()`](./rules/buffer) · [`rule.uint8array()`](./rules/uint8array) · [`rule.stream()`](./rules/stream) |
| Leave the shape unconstrained (transition) | [`rule.any()`](./rules/any) |

When amounts or balances are precision-sensitive, use `rule.decimal()`. Ordinary counts and pagination can use `rule.int()`.

## A few easy mix-ups

Integer pagination. Query often arrives as the string `'2'`, and the default converts it to a number:

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
```

A toggle. Forms often send `'true'` / `'1'`, and `rule.boolean()` converts those to a boolean by default:

```typescript
import { rule } from '@aomex/common';

rule.boolean().default(false);
```

Nested profile. A field table can hold a bare object, which is the same as wrapping it with `rule.object(...)`:

```typescript
import { rule, schema } from '@aomex/common';

export const profileSchema = schema({
  name: rule.string().trim().length({ min: 1 }),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
    city: rule.string().optional(),
  },
});
```

A tag list:

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string().trim());
```

One or the other (for example an id can be a number or a UUID string); see [oneOf](./rules/one-of):

```typescript
import { rule } from '@aomex/common';

rule.oneOf([rule.int(), rule.uuid()]);
```

An endpoint that is all `rule.any()` is only for temporary integration. After a pass, the type helps almost nothing, and OpenAPI cannot describe the contract.

## Factory groups (quick lookup)

**Text and numbers:** [string](./rules/string) · [number](./rules/number) · [int](./rules/int) · [bigint](./rules/bigint) · [decimal](./rules/decimal) · [boolean](./rules/boolean)

**Time and identity:** [date](./rules/date) · [email](./rules/email) · [url](./rules/url) · [uuid](./rules/uuid) · [ulid](./rules/ulid) · [ip](./rules/ip) · [hash](./rules/hash)

**Enums and literals:** [enum](./rules/enum) · [literal](./rules/literal)

**Structure:** [object](./rules/object) · [record](./rules/record) · [array](./rules/array) · [tuple](./rules/tuple) · [buffer](./rules/buffer) · [uint8array](./rules/uint8array) · [stream](./rules/stream)

**Combinators:** [oneOf](./rules/one-of) · [anyOf](./rules/any-of) · [allOf](./rules/all-of) · [any](./rules/any)

**Web:** [file](./rules/file)
