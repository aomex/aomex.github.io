---
outline: deep
---

# rule.stream()

The source of an export job, child-process stdout, and an internal job pipe hand you a Node.js stream object (an instance of `stream.Stream`). `rule.stream()` checks that. After a pass the type is a stream.

JSON deserialization never produces a real stream. Do not expect this rule on an ordinary HTTP JSON route. It fits scripts, internal jobs, or cases where the process already holds a stream. Uploaded file objects use [file](./file). Bytes already read into memory use [buffer](./buffer).

There is no `default()`. When the field may be omitted, use [optional](../chain). There are no other dedicated chain methods either. Manual checks are on [validate](../validate).

Paste this into `src/schemas/export.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const exportInput = schema({
  format: rule.literal('csv'),
  source: rule.stream(), // [!code highlight]
});
```

Validate in a script. Create `src/scripts/check-export.ts` (change the import path to match where you put the script):

```typescript
import { Readable } from 'node:stream';
import { validate } from '@aomex/common';
import { exportInput } from '../schemas/export.schema';

const input = { // [!code focus:6]
  format: 'csv' as const,
  source: Readable.from(['id,name\n', '1,Ada\n']),
};

const data = await validate(input, exportInput);
```

- `Readable.from([...])` → pass; `data.source` is a stream
- `{ format: 'csv', source: { foo: 1 } }` → validation fails
- If you mount the same schema on an HTTP body, the client cannot submit a stream object, and the request usually returns **422**. File uploads should go through multipart and [rule.file()](./file)
