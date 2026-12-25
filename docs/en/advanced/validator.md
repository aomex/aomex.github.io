---
outline: deep
---

# Custom validators

Built-in `rule.email()` and `rule.uuid()` cover common shapes. Employee IDs, serial numbers with a check digit, and internal enum codes show up again in body, query, schema, and OpenAPI. Writing `rule.string().match(/^E\d{6}$/)` each time works, but error copy drifts, docs only show a plain string, and changing the rule means searching the repo.

This page walks you through a first `rule.employeeId()`: check, type, and docs in one place. One-off fields can stay on [Validator list](/en/validators/builtins) plus [Common chains](/en/validators/chain). Mounting `body()` is covered on [Validators](/en/validators/) and [Request body](/en/web/body).

When you are done, a route looks like:

```typescript
mount: [body({ employeeId: rule.employeeId() })];
```

A legal employee id reaches the action. An illegal one returns **422**. The field type is `string`.

A custom validator has to hook up the runtime check, TypeScript chain types, and the short name `rule.employeeId()`. Miss one piece and mounting a schema or a route later gets stuck. The steps below follow that order.

## Write a check you can run

Create `src/validators/employee-id.validator.ts`. Runtime only for now: accept a good value, and return a reason when it fails.

```typescript
// src/validators/employee-id.validator.ts
import { Validator, ValidateResult } from '@aomex/common';

export class EmployeeIdValidator<T = string> extends Validator<T> { // [!code focus:12]
  protected validateValue(
    value: unknown,
    _key: string,
    label: string,
  ): ValidateResult.Any<string> {
    if (typeof value !== 'string' || !/^E\d{6}$/.test(value)) {
      return ValidateResult.deny(`${label} must be an employee id: E plus 6 digits`);
    }
    return ValidateResult.accept(value);
  }
}
```

`validateValue` is the check you implement:

- `value` is the raw value from the client
- `label` is the field name, useful in the error sentence
- `ValidateResult.accept(value)` means pass; later code uses the value you return here (you can normalize, for example force `E` to uppercase)
- `ValidateResult.deny('...')` means fail; the string goes into the error list. On a Web route it usually becomes **422**

Run a unit check with [Manual validation](/en/validators/validate) first. You do not need HTTP. Create `src/scripts/check-employee-id.ts`:

```typescript
import { validate } from '@aomex/common';
import { EmployeeIdValidator } from '@/validators/employee-id.validator';

const ok = await validate('E123456', new EmployeeIdValidator()); // [!code highlight]
console.log(ok);

try {
  await validate('bad', new EmployeeIdValidator());
} catch (error) {
  console.error(error);
}
```

Run this in the project root:

```bash
node --import tsx/esm src/scripts/check-employee-id.ts
```

The first line should print `E123456`. Then `'bad'` throws, and the message includes your “must be an employee id: E plus 6 digits” sentence.

If `accept` returns a value that does not match the check (for example you checked a string and returned a number), later types and business code disagree. If `deny` gets an empty string, the client sees a reason that is hard to read.

## Make chain methods show up in types

Base-class `optional` / `default` / `transform` and similar methods need to be declared again on your subclass as public. Without those `declare public` lines, chaining often falls back to the base type, and editor completion goes missing. The implementations already live on the base class. Copy the declarations the way built-in `rule.string()` does.

Open `src/validators/employee-id.validator.ts` and change it to:

```typescript
// src/validators/employee-id.validator.ts
import { Validator, ValidateResult } from '@aomex/common'; // [!code --]
import { // [!code ++]
  Validator, // [!code ++]
  ValidateResult, // [!code ++]
  type TransformedValidator, // [!code ++]
} from '@aomex/common'; // [!code ++]

export declare namespace EmployeeIdValidator { // [!code ++]
  export interface Options<T> extends Validator.Options<T> {} // [!code ++]
} // [!code ++]

export class EmployeeIdValidator<T = string> extends Validator<T> {
  declare protected config: EmployeeIdValidator.Options<T>; // [!code ++]

  declare public docs: ( // [!code ++]
    docs: Validator.PartialOpenAPISchema, // [!code ++]
    mode?: Validator.DocumentMergeMode, // [!code ++]
  ) => this; // [!code ++]
  declare public optional: () => EmployeeIdValidator<T | Validator.TOptional>; // [!code ++]
  declare public required: () => EmployeeIdValidator< // [!code ++]
    Exclude<T, Validator.TOptional> // [!code ++]
  >; // [!code ++]
  declare public nullable: () => EmployeeIdValidator<T | null>; // [!code ++]
  declare public default: ( // [!code ++]
    value: Validator.ParameterOrFn<T>, // [!code ++]
  ) => EmployeeIdValidator<T | Validator.TDefault>; // [!code ++]
  declare public refine: ( // [!code ++]
    check: Validator.RefineCheck<T>, // [!code ++]
    message?: Validator.RefineMessage<T>, // [!code ++]
  ) => EmployeeIdValidator<T>; // [!code ++]
  declare public transform: <T1>( // [!code ++]
    fn: Validator.TransformFn<T, T1>, // [!code ++]
  ) => TransformedValidator<T1>; // [!code ++]

  declare protected copy: () => EmployeeIdValidator<T>; // [!code ++]

  protected validateValue(
    value: unknown,
    _key: string,
    label: string,
  ): ValidateResult.Any<string> {
    if (typeof value !== 'string' || !/^E\d{6}$/.test(value)) {
      return ValidateResult.deny(`${label} must be an employee id: E plus 6 digits`);
    }
    return ValidateResult.accept(value);
  }
}
```

These declarations match the chains you write in business code:

| Declaration | You can then write |
| --- | --- |
| `docs` | `rule.employeeId().docs({ description: 'Employee id' })` |
| `optional` / `required` | Field may be missing, or tighten it back to required |
| `nullable` | Allow `null` |
| `default` | Use a default employee id when omitted |
| `refine` | Add another custom check |
| `transform` | Reshape the value after it passes |

`declare protected copy` keeps later dedicated chains (for example `allowLowerE()`) returning `EmployeeIdValidator` when they clone. There is no dedicated chain yet; write it anyway.

At this point a script should accept `new EmployeeIdValidator().optional()`, and the editor should no longer say “optional does not exist”. If the class is missing `declare public optional` and similar lines, types after `.optional()` are wrong and completion disappears.

## Register as rule.employeeId()

Business code would rather write `rule.employeeId()` than `new EmployeeIdValidator()` every time. You need both:

1. `declare module '@aomex/common'` to extend the `Rule` interface, so the editor knows `rule.employeeId()`
2. `Rule.register('employeeId', EmployeeIdValidator)`, so the factory exists at runtime

Append this to the same file:

```typescript
import { Rule } from '@aomex/common';

declare module '@aomex/common' {
  export interface Rule {
    employeeId(): EmployeeIdValidator;
  }
}

Rule.register('employeeId', EmployeeIdValidator); // [!code highlight]
```

`Rule.register` mounts a no-argument factory. For “another mode”, use a chain method or default config. Do not expect `rule.employeeId('v2')`. Built-in `rule.uuid('v4')` is written on `Rule`; it is not produced by `register`.

If you only wrote the class and skipped `register`: with a manual module augmentation the types may look right, and runtime reports `rule.employeeId is not a function`. If you only `register` and skip `declare module`: it runs, but completion is missing and the field can widen.

Registration must run before any `rule.employeeId()`. A common habit is `import '@/validators/employee-id.validator'` at the top of a schema file, or one import in `src/web.ts` / `src/cli.ts`. If `Rule.register` never ran before use, or the schema did not import the validator file, you still get `is not a function`.

## Add the OpenAPI shape

When generating API docs, the framework asks the validator for a field description. Override `toDocument()` so the docs include `pattern` and an example. Skip it and the docs are mostly a plain `string`.

Import `OpenAPI` from `@aomex/common`. If your project’s export path and the editor jump disagree, trust the editor jump.

Add this to the class:

```typescript
import type { OpenAPI } from '@aomex/common';

protected override toDocument(): OpenAPI.SchemaObject { // [!code focus:7]
  return {
    type: 'string',
    pattern: '^E\\d{6}$',
    example: 'E123456',
  };
}
```

When the field also writes `.docs({ description: 'Employee id' })`, that note merges with the shape here. `toDocument()` only affects docs. It does not change who passes at runtime.

If `pattern` disagrees with the runtime regex, docs allow values that the API rejects with 422, and integration will not line up. If you never override `toDocument()`, or generation never sees a route that uses the rule, the docs still show a plain string.

## Mount on schema and routes

Create `src/schemas/staff.schema.ts`:

```typescript
// src/schemas/staff.schema.ts
import '@/validators/employee-id.validator';
import { schema, rule } from '@aomex/common';

export const staffSchema = schema({
  employeeId: rule.employeeId(), // [!code highlight]
  name: rule.string().trim().length({ min: 1 }),
});
```

Then mount it on a route. Open or create `src/routers/staff.router.ts`:

```typescript
// src/routers/staff.router.ts
import { body, Router } from '@aomex/web';
import { staffSchema } from '@/schemas/staff.schema';

export const router = new Router();

router.post('/staff', { // [!code focus:6]
  mount: [body(staffSchema)],
  action: async (ctx) => {
    ctx.send(201, { id: ctx.body.employeeId });
  },
});
```

After the service starts (for example `pnpm start`):

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"E123456","name":"Ada"}'
```

On success the status is **201**, and the body looks like `{ "id": "E123456" }`.

Then try an illegal employee id:

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"abc","name":"Ada"}'
```

You should get **422**, with the sentence you wrote in `deny`. If the project generated OpenAPI, the field should include `pattern` and the example. If a legal employee id still returns 422, first check that the regex matches real ids, and that the body field name is `employeeId`.

## Add a dedicated chain

If you also want to allow a lowercase `e`, add your own chain the same way built-in `trim` / `min` work: `copy()` a new instance, change config, then return.

Add the field on `Options` first, then implement the method, and let `validateValue` read the switch:

```typescript
export declare namespace EmployeeIdValidator {
  export interface Options<T> extends Validator.Options<T> {
    allowLowerE?: boolean;
  }
}

allowLowerE(is: boolean = true): this { // [!code focus:5]
  const validator = this.copy();
  validator.config.allowLowerE = is;
  return validator;
}

protected validateValue(value: unknown, _key: string, label: string) {
  const pattern = this.config.allowLowerE ? /^[Ee]\d{6}$/ : /^E\d{6}$/;
  if (typeof value !== 'string' || !pattern.test(value)) {
    return ValidateResult.deny(`${label} must be an employee id: E plus 6 digits`);
  }
  return ValidateResult.accept(value);
}
```

Usage: `rule.employeeId().allowLowerE()`. If you do not call it, only uppercase `E` is accepted.

If a dedicated method mutates `this.config` without `copy()`, two references to the same rule overwrite each other. Chain methods always clone first, then change.

## Error copy from the product locale pack

`deny` can import the project’s own copy pack:

```typescript
import { i18n } from '@/i18n';

return ValidateResult.deny(i18n.t('errors.badEmployeeId'));
```

The framework `language` covers built-in validation messages. Product sentences are a separate set; see [Business i18n](/en/advanced/i18n).

## How to arrange the file

When everything lives in one file, a useful order is: `namespace Options` → the class (chain declarations, `validateValue`, `toDocument`, dedicated chains) → `declare module` → `Rule.register`.

Similar writing also appears on:

- [rule.file()](/en/validators/rules/file) (`@aomex/web`, with `maxSize` and similar methods)
- [Mongoose](/en/orm/mongoose) `rule.mongoObjectId()`
