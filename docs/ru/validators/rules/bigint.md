---
outline: deep
---

# rule.bigint()

wei в сети, Snowflake ID, счётчики больше `Number.MAX_SAFE_INTEGER` — JavaScript `bigint`. `rule.bigint()` после успеха даёт bigint. В HTTP JSON нет нативного bigint, клиент часто шлёт число **строкой**; по умолчанию пытаются привести `string` и `number` в безопасном диапазоне к bigint.

Обычные целые в безопасном диапазоне — [int](./int). Опциональность / default — [общие цепочки](../chain). На [теле запроса](/ru/web/body) неверный формат или выход за диапазон обычно **422**.

Перед тем как положить bigint в JSON-ответ, вызовите `.toString()`, иначе `JSON.stringify` упадёт.

Вставьте фрагмент в `src/schemas/ledger.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const ledgerBody = schema({
  amountWei: rule.bigint().min(0n),
});
```

- `{ amountWei: '9007199254740992' }` → `9007199254740992n`
- `{ amountWei: '-1' }` или `'1.5'` → 422

Аргументы `min` / `max` должны быть литералами bigint, пишите `0n`, а не число `0`.

## min(value: bigint, inclusive?: boolean)

Ограничивает минимум. Второй аргумент по умолчанию `true`; `false` значит строго больше. Минимальное пополнение, курсор должен быть больше id предыдущей страницы — для этого.

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(100n);
rule.bigint().min(100n, false);
```

При `min(100n)` значение `100n` проходит; при `min(100n, false)` значение `100n` → 422.

## max(value: bigint, inclusive?: boolean)

Ограничивает максимум. Второй аргумент по умолчанию `true`. Потолок одной операции, потолок квоты — для этого.

```typescript
import { rule } from '@aomex/common';

rule.bigint().min(0n).max(10_000_000_000_000_000_000n);
```

Больше верхней границы → 422.

## strict(is?: boolean)

После включения `string` / `number` больше не превращаются в bigint, принимается только настоящий bigint. Внутри уже передают bigint — можно включить. Внешний HTTP обычно оставляют по умолчанию, иначе строковое число в body даст 422.

```typescript
import { rule } from '@aomex/common';

rule.bigint().strict();
```

Настоящий `123n` проходит; `'123'` → 422.
