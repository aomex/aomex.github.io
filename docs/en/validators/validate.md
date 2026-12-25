---
outline: deep
---

# Manual validation

`validate` takes untrusted data, checks it against the rules, and returns the narrowed value on success. Web routes’ `body()` / `query()` run the same check internally. This page is for calling it yourself in scripts, tests, and middleware you write.

Rules can be a single field, a field table, or a [schema](./schema). The project needs `@aomex/common` installed. If you have not run a first check yet, start with [Validators](./).

## Stop on failure

Create `src/scripts/validate-user.ts`. Assume you already have `src/schemas/user.schema.ts` (if not, create it from [schema](./schema), or write the rules as a field table):

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, userSchema); // [!code highlight]
console.log(user);
```

If you do not have a schema file yet, you can write the rules as the second argument:

```typescript
import { rule, validate } from '@aomex/common';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, {
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
});

console.log(user);
```

Run this in the **project root**:

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

On success the terminal prints the validated object. The type of `user` is `Validator.Infer<typeof userSchema>` (or the inferred type of the field table), no longer the wide input type.

`validate` returns a Promise. If you omit `await`, you treat the Promise as the result.

The default is to throw on failure (`throwOnError: true`). Catch that error with `ValidateDeniedError` and read every reason:

```typescript
import { validate, ValidateDeniedError } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try { // [!code focus:10]
  await validate({ name: '', email: 'not-email' }, userSchema);
} catch (error) {
  if (error instanceof ValidateDeniedError) {
    console.error(error.message);
    console.error(error.getValidateErrors());
  } else {
    throw error;
  }
}
```

Run the same command again. The terminal shows the failure text. `getValidateErrors()` returns an array of strings.

On a route, `mount: [body(userSchema)]` is also “stop if it does not pass”; the error is collected as HTTP **422**.

`validate` only checks shape. Inventory, permissions, and duplicate registration still belong in the service / action.

## Collect every error at once

Admin forms often need every red message at once. Pass `{ throwOnError: false }`. The return value is `{ data, errors }`:

- Success: `errors === null`, and `data` is the validated value
- Failure: `data === null`, and `errors` is `string[]`

To detect failure, check `errors === null`. Do not use `data === null`: if a field is `nullable()`, a legal result can be `null`.

Change the script to:

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' }; // [!code --]
const input = { name: '', email: 'not-email' }; // [!code ++]

const user = await validate(input, userSchema); // [!code --]
console.log(user); // [!code --]
const result = await validate(input, userSchema, { throwOnError: false }); // [!code ++]

if (result.errors === null) { // [!code ++]
  console.log('passed', result.data); // [!code ++]
} else { // [!code ++]
  console.log('failed', result.errors); // [!code ++]
} // [!code ++]
```

Run it again:

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

When the name is empty and the email is malformed, `errors` should contain more than one reason (the count depends on the rules). Change the input back to a legal value, and you should take the “passed” branch.

## Join the message yourself when throwing

On the default throw, the error message is the first reason. To collect every reason into one sentence before throwing, pass `errorFormatter`. It only runs when `throwOnError` is `true` (the default).

```typescript
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try {
  await validate({ name: '', email: 'not-email' }, userSchema, {
    errorFormatter: (errors) => { // [!code highlight]
      return errors.join('; ');
    },
  });
} catch (error) {
  console.error(error);
}
```

Then `error.message` is one sentence with the reasons joined by semicolons. If the form needs an array, still use `throwOnError: false` from the previous section.

If you also write `errorFormatter` with `throwOnError: false`, the collect-errors path does not call that formatter. When you need custom array contents, handle the returned `errors` yourself.

## Which of the three to use

| Form | When to use |
| --- | --- |
| `await validate(input, schema)` | Scripts, tests, middleware: stop on failure |
| `validate(input, schema, { throwOnError: false })` | Forms that must show every error at once |
| `validate(..., { errorFormatter })` | Still throw, but put every reason in the message |

HTTP entry points use `body` / `query` / `params`. Reading a config file, checking before a cron job, or building test fixtures uses `validate`. Keep the rules in `src/schemas/` so the same schema serves both routes and `validate`.

Writing `validate` by hand everywhere in a Web API and then throwing 422 yourself tends to drift types and OpenAPI. Mount the middleware when you can. The JSON envelope after a throw is on [Error format](/en/web/errors). Optional fields and defaults are on [Common chains](./chain).
