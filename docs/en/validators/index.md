---
outline: deep
---

# Validators

Data from clients, scripts, and config files is not always the shape you expect: a page number may arrive as the string `'2'`, age may be written as `'eighteen'`, and JSON may carry keys you never declared. A **validator** checks the value against the rules you write, then narrows it to a type TypeScript can trust, so the rest of your code can use it.

Day to day you usually do four things, much like [Zod basics](https://zod.dev/basics): define the rules, run the data through them, read the error on failure, and use the narrowed type on success. Web `body()` / `query()`, Console `options()`, and OpenAPI docs typically share the same `rule`s.

If you do not have a project yet, create one with [Quick install](/en/starting/installation). Validation rules come from `@aomex/common`. Scaffolded projects usually already include it. If you install dependencies yourself, run this in the **project root**:

```bash
pnpm add @aomex/common
```

## What incoming data often looks like

Suppose you wrote a “create user” endpoint. Without a check, your business code might receive:

```json
{ "name": "  Ada  ", "age": "18", "hack": true }
```

`age` looks like a number, but it is a string. `name` has spaces on both sides. `hack` is a key you never declared. Adding ages, writing to the database, or sending the payload back to the frontend will surprise you later.

A validator checks each field against its rule: coerce types you can accept (for example `'18'` becomes the number `18`), drop undeclared keys, and explain why a check failed. Inventory, permissions, and “is this email already registered” still belong in the action or service layer after the shape check.

## Define the rules

Import `rule` from `@aomex/common`. `rule.string()` means this field must be a string. You can keep chaining methods, for example `.trim()` to drop leading and trailing spaces, or `.length({ min: 1, max: 32 })` to limit length. Multiple fields become a field table.

Paste the snippet below into any script to see what a rule looks like. The next section puts it in a file you can run.

```typescript
import { rule } from '@aomex/common';

const userRules = {
  name: rule.string().trim().length({ min: 1, max: 32 }),
  age: rule.int().min(0).optional(),
};
```

- `rule.int()` means an integer. In the default (non-strict) mode, the string `'18'` becomes the number `18`.
- `.optional()` means `age` may be omitted. When it is omitted, the result is `undefined`. Optional fields, defaults, and similar chains are covered in [Common chains](./chain).
- `hack` is not in the rules, so it is dropped by default. If you really need to keep extra keys, say so with [rule.record()](./rules/record).

Which factory to pick for each field is listed in [Validator list](./builtins). When a group of fields is reused, collect them with [schema](./schema) in `src/schemas/xxx.schema.ts`.

## Validate the data

`validate` takes untrusted data, checks it against the rules, and returns the narrowed value on success. This step does not start HTTP.

Create the directory `src/scripts/` if it does not exist yet, then create `src/scripts/check-user.ts` and paste the whole file:

```typescript
// src/scripts/check-user.ts
import { rule, validate } from '@aomex/common';

const input = { name: '  Ada  ', age: '18', hack: true };

const user = await validate(input, { // [!code highlight]
  name: rule.string().trim().length({ min: 1, max: 32 }),
  age: rule.int().min(0).optional(),
});

console.log(user);
```

Run this in the **project root** (scaffolded TypeScript projects usually use this command):

```bash
node --import tsx/esm src/scripts/check-user.ts
```

The terminal should print something like:

```text
{ name: 'Ada', age: 18 }
```

Spaces on `name` are gone, `age` is a number, and `hack` is not in the result. If you omit `await`, you get a Promise, not the validated object. For scripts, tests, and reading config files, “stop on failure” is enough. More options are on [Manual validation](./validate).

## What failure looks like

Break the input on purpose and confirm the failure. Change `check-user.ts` to:

```typescript
import { rule, validate } from '@aomex/common';

const input = { name: '  Ada  ', age: '18', hack: true }; // [!code --]
const input = { name: '', age: 'eighteen' }; // [!code ++]

const user = await validate(input, { // [!code --]
  name: rule.string().trim().length({ min: 1, max: 32 }), // [!code --]
  age: rule.int().min(0).optional(), // [!code --]
}); // [!code --]
console.log(user); // [!code --]

try { // [!code ++]
  await validate(input, { // [!code ++]
    name: rule.string().trim().length({ min: 1, max: 32 }), // [!code ++]
    age: rule.int().min(0).optional(), // [!code ++]
  }); // [!code ++]
} catch (error) { // [!code ++]
  console.error(error); // [!code ++]
} // [!code ++]
```

Run the same command again. By default `validate` throws, and the terminal shows the first failure (for example the name is too short). To collect every reason at once, see `throwOnError: false` on [Manual validation](./validate).

If a field rule has the wrong type (for example you used `rule.string()` where `rule.int()` belongs), even legal input can fail.

When the same rules sit on a Web route, the framework runs the same check internally: a failure returns **422** automatically, and the action does not run. To wrap that as a uniform JSON error envelope, see [Error format](/en/web/errors).

## Inferred types

After a successful check, the return type follows the rules. Hover `user` in the editor: `name` is `string`, `age` is `number | undefined`. There is no `hack`.

Once the rules are collected as a [schema](./schema), write the type as `Validator.Infer<typeof userSchema>`. When a route mounts the same rules, `ctx.body` matches that type, and you do not call `validate` again inside the action.

## Mount on a Web route

On HTTP APIs it is more common to mount validation middleware on the route. `body()` checks the request body: after it passes, `ctx.body` is already the narrowed object. Query parameters use `query()`; see [Query string](/en/web/query). Request-body details are on [Request body](/en/web/body).

Confirm that `src/web.ts` already mounts routes with `routers('./src/routers')` (see [Web app entry](/en/web/)). Then create `src/routers/users.router.ts` (the filename must end in `.router.ts`, or `routers()` will not pick it up):

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:12]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1, max: 32 }),
      age: rule.int().min(0).optional(),
    }),
  ],
  action: async (ctx) => {
    const { name, age } = ctx.body;
    ctx.send(201, { name, age });
  },
});
```

Start the app from the project root (scaffolds usually use `pnpm start`; you can also start it the way the getting-started docs show):

```bash
node --import tsx/esm --watch src/web.ts
```

In another terminal, send a valid request:

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"  Ada  ","age":"18","hack":true}'
```

On success the status is **201**, and the body looks like:

```json
{ "name": "Ada", "age": 18 }
```

Then send an invalid request:

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"","age":"eighteen"}'
```

The status is **422**, and the action does not run. Validation messages follow the app `language`; see [Web app entry](/en/web/#language).

If the route file is not named `*.router.ts`, `routers()` will not pick it up and the request returns 404. If you read `ctx.body` without mounting `body()`, neither the type nor the runtime is narrowed by your rules. On Web APIs that can mount `body()` / `query()`, prefer the middleware: types and error handling stay consistent.

## Where to go next by task

The first time around, `validate` or mounting `body()` is enough. After that, open the page that matches what you are doing:

| You want to | Use |
| --- | --- |
| Pick a rule for one field | [Validator list](./builtins) |
| Optional, defaults, custom asserts, reshape | [Common chains](./chain) |
| Reuse a group of fields, or derive a PATCH shape | [schema](./schema) |
| Validate in a script or test | [Manual validation](./validate) |
| Nested objects, arrays, tuples, exclusive unions | [object](./rules/object) / [array](./rules/array) / [tuple](./rules/tuple) / [oneOf](./rules/one-of) |
| Generate checks from table models | [Prisma](/en/orm/prisma) / [Drizzle](/en/orm/drizzle) |
| Built-in rules are not enough | [Custom validators](/en/advanced/validator) |

`rule.any()` runs, but types and OpenAPI both go fuzzy. It is fine during a transition; public APIs should switch to a concrete shape as soon as you can.
