---
outline: deep
---

# Environment variables

**Environment variables** are a set of “name → string” values the operating system hands to the Node process. Do not put the database URL, port, or third-party secrets in source. Put them in the environment before start, then read them from the program. In Node that table is `process.env`. Local development often stores the pairs in a `.env` file at the project root, and the start script loads it (the scaffold `aomex` script already includes `--env-file-if-exists=.env`).

`createEnvReader` binds one Env map (commonly `process.env`). When you read, key names autocomplete; a missing required key throws. That is easier to audit than `process.env.XXX!` scattered around. Import from `@aomex/common`; no extra package. If you already started the project with [Quick start](/en/starting/installation), the scaffold usually already wrote `src/configs/`. DSN, webhook, and similar secrets are often read the same way; see [Logger](/en/core/logger).

## Write a read that can run

The scaffold puts env reads in `src/configs/shared.ts` (and the per-environment files). If it is missing, **create** this file. Use all three read styles first:

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

| Call | When missing | When to use |
| --- | --- | --- |
| `env(name)` | throws (required) | the process should not start without it, e.g. the database URL |
| `env(name, defaultValue)` | returns the default | local can omit it, e.g. the port |
| `env.optional(name)` | returns `undefined` | feature flags, optional tokens |

Values come back **as-is**—no string parsing or `Number()`. Values in `process.env` are all strings, so `port` is still typed as `string`. Convert it yourself when you need a number:

```typescript
export const httpPort = Number(env('PORT', '3000'));
```

An empty string `''` **is not missing**: `env('PORT', '3000')` returns `''` when `PORT=` is set, and does not fall back to `'3000'`. Only own properties of the given `source` are read; there is no fallback to another `process.env`.

## Add .env and start

**Create** `.env` at the project root (do not commit it to git):

```bash
DATABASE_URL=mysql://root:pass@127.0.0.1:3306/app
PORT=3000
```

Confirm the start command in `package.json` loads `.env` (the scaffold already does). Then:

```bash
pnpm start
```

If `DATABASE_URL` is missing and the code uses `env('DATABASE_URL')`, the process throws while reading config. The message is similar to “Missing environment variable: DATABASE_URL”. That fails earlier than connecting to the database with an empty URL.

If you want local runs to omit `PORT`, use the read that takes a default. In production, inject it explicitly from the orchestrator; do not rely on “whatever happens to be set on this machine”.

## Type the keys

`process.env` is typed as `string | undefined`. To restrict keys to a table, pass an Env map to `createEnvReader`:

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

type Env = {
  DATABASE_URL: string;
  PORT: number;
  FLAG?: boolean;
  API_TOKEN?: string;
};

const env = createEnvReader<Env>(process.env);

env('DATABASE_URL'); // string, throws if missing
env('PORT', 3000); // number
env.optional('FLAG'); // boolean | undefined
env.optional('API_TOKEN'); // string | undefined
```

Then key names can only be ones declared in the table. Default values must match the table too—`env('PORT', '3000')` is a type error. At runtime the actual value from `source` is still returned: the table only constrains **how you read**, it does not coerce env strings into numbers. To get a real number from `process.env`, still use `Number(...)`, or bind a plain object in tests as below.

The scaffold keeps `PORT` as `string` in the table, then converts with `Number(...)`:

```typescript
import process from 'node:process';
import { createEnvReader } from '@aomex/common';

const env = createEnvReader<{
  NODE_ENV?: 'development' | 'production' | 'integration';
  PORT?: string;
}>(process.env);

export const environment = env('NODE_ENV', 'development');
export const http_port = Number(env('PORT', '3000'));
```

Read secrets in the per-environment files. Development, for example, must have the database URL:

```typescript
// src/configs/development.ts
import { createEnvReader } from '@aomex/common';

const secrets = createEnvReader<{
  DATABASE_URL: string;
}>(process.env);

export const development = {
  database: secrets('DATABASE_URL'), // [!code highlight]
};
```

Redis host and password on [Cache](/en/core/cache), and Kafka credentials on [Kafka](/en/core/kafka), are read from env the same way.

## Bind a plain object in tests

When testing code or using local fakes, you do not need to change the real `process.env`. Bind a plain object. Then values can be number / boolean, matching the object you pass:

```typescript
import { createEnvReader } from '@aomex/common';

const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
env('NAME'); // 'aomex'
env.optional('MISSING'); // undefined
```

`env('MISSING')` throws. When testing a missing required key, assert that it throws.
