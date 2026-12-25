---
outline: deep
---

# rule.decimal()

Суммы, курсы, налоговые ставки чувствительны к точности: обычный number сталкивается с ошибкой вроде `0.1 + 0.2`. `rule.decimal()` через [decimal.js](https://mikemcl.github.io/decimal.js/) приводит значение к экземпляру `Decimal`. По умолчанию `string` / `number` превращаются в `Decimal`. Сложение и вычитание продолжайте на `Decimal`.

Обычная оценка и доля — [number](./number). Опциональность — [общие цепочки](../chain). `default` у этого правила упаковывает строку / число в `Decimal`, смысл тот же, что на той странице. На [теле запроса](/ru/web/body) неверное число или выход за диапазон обычно **422**.

OpenAPI / фронт часто видят сумму как string. Перед ответом вызывайте `.toString()`. Объект `Decimal` с методами, если положить его в JSON как есть, превратится в кучу внутренних полей.

Вставьте фрагмент в `src/schemas/pay.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const payBody = schema({
  amount: rule.decimal().min('0.01').max('50000'),
});
```

- `{ amount: '19.99' }` → экземпляр `Decimal`
- `{ amount: '0' }` или `'abc'` → 422

## min(value, inclusive?: boolean)

Ограничивает минимум. `value` может быть string, number или `Decimal`. Второй аргумент по умолчанию `true`. Минимальная сумма платежа, баланс не может быть отрицательным — для этого.

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01');
rule.decimal().min(0, false);
```

При `min('0.01')` значение `'0.01'` проходит, `'0'` → 422.

## max(value, inclusive?: boolean)

Ограничивает максимум. Форма аргументов как у `min`. Потолок одной операции, скидка не больше 1 — для этого.

```typescript
import { rule } from '@aomex/common';

rule.decimal().min('0.01').max('50000');
```

`'50000'` проходит; `'50000.01'` → 422.

## strict(is?: boolean)

После включения string / number больше не превращаются в `Decimal`, принимается только уже `Decimal`. Внутренние функции уже передают `Decimal` — можно включить. Внешний HTTP обычно оставляют по умолчанию.

```typescript
import { rule } from '@aomex/common';

rule.decimal().strict();
```

`'1.5'` в strict → 422.
