---
outline: deep
---

# Common chains

`rule.int()`, `rule.string()` decide what type a value is. Common chains answer a different set of questions: can the field be missing, can it be `null`, is there a default when it is omitted, should the type be stricter, should you add a custom check, should you reshape the value, and how should OpenAPI describe it.

Factory-specific methods (for example `trim()` on strings, `min()` on integers) constrain that type itself. See each dedicated page in [Validator list](./builtins). This page covers the common chains that almost every factory can attach. If this is the first time you write `rule.string()`, start with [Validators](./).

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  q: rule.string().trim().optional(),
});
```

This is the most common combo on list endpoints: omit `page` and it falls back to `1`; `q` may be omitted.

You can remember the usual results of the chain:

- After `optional()`, the inferred type is often `T | undefined`
- After `default(...)`, the field type is usually “always present”
- `nullable()` allows JSON `null`, which is not the same as “omitted”
- `refine()` only adds a check; the inferred type stays the same
- The return type of `transform()` replaces the field type
- `docs()` only affects OpenAPI; runtime checks stay the same

Not every factory exposes every chain. For example `rule.file()` has no `default()` / `nullable()` / `refine()`; `rule.oneOf()` / `rule.anyOf()` / `rule.allOf()` have no `default()`; `rule.stream()` has no `default()`. Trust editor completion.

A common order: write the type and factory-specific constraints first, then `default` / `optional` / `nullable`, then `refine` / `transform`, and `docs` last. Whether `optional` / `nullable` sits before or after `refine` decides whether empty values enter that assert.

## optional()

The field may be omitted. By default, `undefined`, the empty string `''`, and `null` when `nullable()` is not on, all count as “no usable value”. With `optional()` on, those pass and the result is `undefined`.

List filters, PATCH that only changes some fields, and optional Console options often use this.

```typescript
import { rule } from '@aomex/common';

// GET /users?q=ada — q may be absent entirely
rule.string().trim().optional();
```

If you already wrote `default(...)`, you usually do not also write `optional()`: with a default, the field can already be omitted. If a string should treat the empty string as a real value, use [allowEmptyString()](./rules/string).

When [oneOf](./rules/one-of) / [anyOf](./rules/any-of) / [allOf](./rules/all-of) has `optional()` on, `''` and `null` (when the combinator itself is not `nullable`) go to the child rules first. If a child accepts the value, it stays. Only when every child treats the value as missing does it become `undefined`. For example `rule.oneOf([rule.literal(''), rule.int()]).optional()` still yields `''` when given `''`. If a child already treats the value as present but the combinator itself fails (`oneOf` matches more than one rule), the failure is returned as-is and is not turned into “missing”.

If a required register email is written as `optional()`, the client can omit it and still pass, and business code has to check again.

## required()

The reverse of `optional()`: make the field required again. Use it when a draft schema first calls `partial()`, then tightens again for a real submit.

```typescript
import { rule } from '@aomex/common';

const title = rule.string().optional();
title.required();
```

If the field already has `default(...)`, calling `required()` usually does not remove the default: missing values still take the default.

Using a PATCH draft as the real submit rule lets omitted fields into the database. Before a real submit, call `required()` on the fields you need.

## nullable()

Allow JSON `null`, and keep it separate from “omitted”. After `nullable()` is on, `null` is a legal value. When it is off, `null` is often treated as empty.

Use it on PATCH when “send `null` to clear, omit to leave unchanged”.

```typescript
import { rule } from '@aomex/common';

rule.string().nullable().optional();
```

The three inputs then become:

- Send `'Ada'` → `'Ada'`
- Send `null` → `null` (business code treats this as “clear”)
- Omit → `undefined` (business code skips the field)

If you only enable `nullable()` and not `optional()`, the field is still required; `null` is just allowed:

```typescript
import { rule } from '@aomex/common';

rule.int().nullable();
```

If you only use `optional()` and not `nullable()`, a client that sends `null` often fails or is treated as omitted, and clearing the field fails.

## default(value | () => value)

When the value is missing or empty, use the default instead, and the field is no longer required. After the default is filled in, it is still checked against the current rule, and later `refine()` still runs.

Pagination, sort order, and the initial state of a new resource often use this. The default can also be a function, called at check time, which fits “now”.

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1); // [!code highlight]
rule.enum(['asc', 'desc']).default('desc');
rule.date().default(() => {
  return new Date();
});
```

After pagination is `rule.int().min(1).default(1)`, the client can omit `page`, and `ctx.query.page` is still a `number`. In logs, “the client did not send it” shows up as the default, which you need to remember when debugging.

If the default type does not match the field (for example `rule.int().default('1')` in strict mode), a request that omits the field fails. Write the default as the type the field has after a successful check.

## strict(is?: boolean)

Turn on a harder type contract. The usual effect is less loose conversion: for example the string `'18'` is no longer quietly turned into a number. With no argument it is on by default. Pass `strict(false)` to turn it off.

Use it when a JSON body contract is hard and you want the client to send a number, not a numeric string. Query / forms are almost all strings, so the usual choice is to leave `strict()` off.

`strict()` appears on these factories: `rule.int()` / `rule.number()`, `rule.bigint()`, `rule.decimal()`, `rule.enum()`, `rule.object()`. `rule.string()` and similar factories do not have this chain.

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

Then `'18'` fails, and only `18` passes.

On objects, `strict()` mainly means a JSON string is no longer parsed into an object (unless you also turn on the object’s own parse option; see [object](./rules/object)):

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

On enums, with `strict()` on, if the enum contains numbers or booleans, the string form is no longer converted before comparison. Details are on [enum](./rules/enum).

Chaining `strict()` onto `rule.int()` in query often makes the whole page return 422.

## refine(check, message?)

After the current rule (including the default) passes, run a custom assert. The callback returns `true` to pass and `false` to fail. The inferred type stays the same. The second argument can be a fixed string, or a function that builds the message from the current value. If you omit it, the framework default copy is used (language follows the app `language`).

Checks that built-in chains cannot express, such as “must start with `id_`”, or a business invariant before and after a transform, belong here. Permissions and quotas still belong in the action / service layer.

```typescript
import { rule } from '@aomex/common';

rule.string().refine((value) => {
  return value.length > 1;
}, 'too short');
```

The callback may return a `Promise`. If the type rule in front fails, `refine` does not run. A value filled in by `default` must also pass `refine`.

When `refine` is written **after** `optional()` / `nullable()`, empty values (`undefined` / `null`) enter the assert. When it is written **before**, the empty-value layer added later intercepts empty values, and this `refine` never sees them. Values accepted or converted by combinator child rules also enter the assert.

```typescript
import { rule } from '@aomex/common';

// optional first: when omitted, refine sees undefined // [!code focus:12]
rule.string().optional().refine((value) => {
  return value === undefined || value.startsWith('id_');
});

// refine first: when omitted, optional intercepts, and refine does not run
rule
  .string()
  .refine((value) => {
    return value.length > 0;
  })
  .optional();
```

Build the failure message from the current value:

```typescript
import { rule } from '@aomex/common';

rule.int().refine(
  (value) => {
    return value % 2 === 0;
  },
  (value) => {
    return `${value} must be even`; // [!code highlight]
  },
);
```

If you query the database or check auth inside `refine`, the failure path and HTTP status get tangled with ordinary validation failures. Keep shape checks in the validator, and business decisions in the action.

## transform(fn)

After the check (including the default and any `refine` written before it) succeeds, reshape the value. The inferred type follows the return value. You can still chain `refine()` / `transform()` after that. Multiple transforms run in call order, and each later one sees the previous result. The callback may return a `Promise`.

Use it when query arrives as a comma-separated string, when you normalize case, or when the entry point needs the business shape.

```typescript
import { rule } from '@aomex/common';

rule.string().transform((s) => {
  return s.split(',').map((x) => {
    return x.trim();
  });
});
```

After a pass, the type is `string[]`, no longer `string`.

When transforming an optional field, watch for `undefined`:

```typescript
import { rule } from '@aomex/common';

rule.string().optional().transform((s) => {
  return s ?? '';
});
```

Two transforms in a row:

```typescript
import { rule } from '@aomex/common';

rule
  .string()
  .transform((s) => {
    return s.length;
  })
  .transform((n) => { // [!code highlight]
    return `n=${n}`;
  });
```

After `transform()`, the type only still has `refine` / `transform` / `optional` / `nullable` / `required` / `docs`. The original `length()`, `default()` no longer appear. To assert the value before the transform, write `refine` in front of `transform`. To assert the result, write it after.

```typescript
import { rule } from '@aomex/common';

rule // [!code focus:11]
  .string()
  .refine((value) => {
    return value.includes('@');
  })
  .transform((value) => {
    return value.toLowerCase();
  })
  .refine((value) => {
    return value.endsWith('.com');
  });
```

If you check permissions or quotas inside `transform`, a failure is hard to tell from “wrong shape” versus “business rejected”. Fields with `transform` can still use `schema.partial()`; see [schema](./schema).

## docs(schema, mode?)

Write notes into OpenAPI `description` / `example` and similar fields. Runtime checks stay the same.

Use it when you talk to a frontend or generate docs and need readable field notes.

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ description: 'User nickname', example: 'Ada' });
```

A second call merges with existing notes by default. To replace the whole object, pass `'replace'`:

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ title: 'Name' }, 'replace');
```

| Argument | When to use |
| --- | --- |
| `mode: 'merge'` (default) | Add keys on existing docs, or overwrite the same key |
| `mode: 'replace'` | Replace the whole object with the one you pass this time |

`docs()` accepts these keys: `title`, `description`, `deprecated`, `example`, `externalDocs`.

If you only change `docs()` and leave the rules alone, the docs look nicer but runtime still rejects requests with the old rules. Change docs and rules together.

## Validator.has(source, Type)

A static method: test whether a validator, or a field table, contains a given validator class, including nested ones. Returns a `boolean`. You occasionally need this when writing plugins or code generation. Business actions almost never need it.

```typescript
import { Validator, rule, StringValidator } from '@aomex/common';

Validator.has(rule.string(), StringValidator);
Validator.has({ name: rule.string(), age: rule.int() }, StringValidator);
```

The first line checks a single validator. The second walks every field in the table, plus their nested child rules.

## Try it on a route

Mount pagination defaults and an optional search term on query. Confirm the project already has `src/web.ts` and `routers('./src/routers')`. Create `src/routers/search.router.ts`:

```typescript
// src/routers/search.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/search', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      q: rule.string().trim().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, q: ctx.query.q });
  },
});
```

After the service is running, send:

```bash
curl -s 'http://localhost:3000/search'
curl -s 'http://localhost:3000/search?page=2&q=ada'
```

The first request should show `page` as `1` and `q` omitted. The second should show `page` as `2` and `q` as `'ada'`. `page=0` returns 422. `partial` / `pick` / `extend` are on [schema](./schema). Mounting chained rules on body / query is on [Request body](/en/web/body) and [Query string](/en/web/query).
