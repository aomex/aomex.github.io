---
outline: deep
---

# rule.stream()

Исходный поток задачи экспорта, stdout дочернего процесса, внутренний конвейер job — в руках объект потока Node.js (экземпляр `stream.Stream`). `rule.stream()` это проверяет. После успеха тип — поток.

Из JSON-десериализации настоящий поток не получится. На обычном HTTP JSON-маршруте на это правило не рассчитывайте. Оно лучше подходит скриптам, внутренним задачам или случаям, когда поток уже есть в процессе. Загруженный файловый объект — [file](./file); байты, уже прочитанные в память — [buffer](./buffer).

`default()` нет. Если поле можно не передавать — [optional](../chain). Других своих цепочек тоже нет. Ручная проверка — [validate](../validate).

Вставьте фрагмент в `src/schemas/export.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const exportInput = schema({
  format: rule.literal('csv'),
  source: rule.stream(), // [!code highlight]
});
```

Проверьте в скрипте. Создайте `src/scripts/check-export.ts` (путь импорта поправьте под место скрипта):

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

- `Readable.from([...])` → проходит, `data.source` — поток
- `{ format: 'csv', source: { foo: 1 } }` → проверка не проходит
- если ту же schema повесить на HTTP body, клиент не сможет напрямую передать объект потока, запрос обычно **422**. Загрузка файлов идёт через multipart и [rule.file()](./file)
