---
outline: deep
---

# rule.int()

Номер страницы, размер страницы, автоинкрементный ID, остаток на складе — целые числа. `rule.int()` после успеха даёт number, и в рантайме это целое. Query почти всегда приходит строкой; по умолчанию `'2'` пытаются превратить в `2`. Дробь, `Infinity` и не-число не пройдут.

Суммы — [decimal](./decimal); целые больше `Number.MAX_SAFE_INTEGER` — [bigint](./bigint). Оценка с дробью — [number](./number). Опциональность / default — [общие цепочки](../chain). На [строке запроса](/ru/web/query) неверное значение обычно **422**.

Query пагинации пишите в `src/schemas/list-query.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
});
```

- `GET /users?page=2` → `page` равен `2`, тип number
- `page` не передали → `page` равен `1`
- `?page=1.5` или `?page=abc` → 422

## min(n, inclusive?: boolean)

Ограничивает минимум. Второй аргумент по умолчанию `true` (нижняя граница включена); `false` значит строго **больше** n. Страницы с 1, количество в заказе хотя бы 1 — для этого. Если нужно «строго больше 0, сам 0 нельзя», пишите `min(0, false)`.

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
rule.int().min(0, false);
```

- `min(1)`: `1` проходит, `0` → 422
- `min(0, false)`: `1` проходит, `0` → 422

## max(n, inclusive?: boolean)

Ограничивает максимум. Второй аргумент по умолчанию `true` (верхняя граница включена); `false` значит строго **меньше** n. Потолок `pageSize`, лимит пачки за раз — для этого.

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).max(100).default(20);
```

`100` проходит; `101` → 422.

## strict(is?: boolean)

После включения строка **больше не** превращается в число: принимается только настоящий number. В JSON body поле уже число — можно включить. Query / форма почти всегда строки, обычно не включайте.

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

- `18` в body → проходит
- `'18'` или `18.5` → 422

Если на query пагинации включить `strict()`, `'1'` не пройдёт, и страница целиком ответит 422.
