---
outline: deep
---

# Environment variables

Use `createEnvReader` to bind an Env map (usually `process.env`). Keys autocomplete when you read; missing required keys throw—easier to audit than scattered `process.env.XXX!`. Import from `@aomex/common`; no extra package.

The scaffold reads env in `src/configs/shared.ts` (and the per-environment files). The snippets below use the same API:

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

Three read styles:

| Call                      | When missing        |
| ------------------------- | ------------------- |
| `env(name)`               | throws (required)   |
| `env(name, defaultValue)` | returns the default |
| `env.optional(name)`      | returns `undefined` |

Values are returned **as-is**—no string parsing or `Number()`. An empty string `''` is not treated as missing. Only own properties of the given `source` are read; there is no fallback to another `process.env`.

## Typing the keys

`process.env` is typed as `string | undefined`. To treat `PORT` as `number` or an optional flag as `boolean`, pass an Env map to `createEnvReader`:

```typescript
type Env = {
  DATABASE_URL: string;
  PORT: number;
  FLAG?: boolean;
  API_TOKEN?: string;
};

const env = createEnvReader<Env>(process.env);

env('DATABASE_URL'); // string; throws if missing
env('PORT', 3000); // number
env.optional('FLAG'); // boolean | undefined
env.optional('API_TOKEN'); // string | undefined
```

Only declared keys are allowed; default values must match the map—`env('PORT', '3000')` is a type error. At runtime the actual value from `source` is still returned; the map only constrains **how you read**, it does not coerce env strings into numbers.

For tests or local fakes you can bind a plain object:

```typescript
const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
```

## Next steps

- [Logger](/en/core/logger) (DSN, webhooks, and other secrets often come from env)
- [Quick start](/en/starting/installation) (how scaffolded projects boot)
