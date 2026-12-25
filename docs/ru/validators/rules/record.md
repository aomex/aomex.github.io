---
outline: deep
---

# rule.record()

Таблица фич-флагов, тексты на нескольких языках, отображение тега на вес: имена ключей заранее неизвестны, у каждого значения один тип. В TypeScript это `Record<string, V>`. `rule.record(правило значения)` — как раз эта форма. Это равно `rule.object().additional({ value: правило значения })`. После успеха получается объект: ключи string, значения — тип после правила значения.

Если какое-то значение не прошло правило, этого ключа **не будет в результате** (проверка объекта для лишних ключей — «оставить те, что прошли»). Если хотите «одно плохое значение — сразу 422», смените форму на список объектов [array](./array) или проверьте ещё раз в action. Если всё значение не объект (например пришёл массив), на [теле запроса](/ru/web/body) обычно **422**.

Объект с фиксированными именами ключей — [object](./object). Своих цепочек нет; опциональность / default — [общие цепочки](../chain). `min`, `optional` и подобное на значении пишутся на **правиле значения**.

Вставьте фрагмент в `src/schemas/flags.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const flagsBody = schema({
  features: rule.record(rule.boolean()),
});
```

- `{ features: { darkMode: true, beta: false } }` → проходит
- `{ features: ['darkMode'] }` (массив, не объект) → 422
- `{ darkMode: 'yes' }`, а `'yes'` нет в списке boolean по умолчанию → этого ключа в результате не будет

Значение может быть и формой объекта: `rule.record({ id: rule.int() })`. Тогда каждый ключ соответствует `{ id: number }`. В не-strict режиме целое правило приведёт `'1'` к `1`.

```typescript
import { rule, schema } from '@aomex/common';

export const i18nBody = schema({
  messages: rule.record(rule.string().trim()),
});
```

- `{ messages: { hello: '  Hi  ' } }` → `{ hello: 'Hi' }`
- `{ messages: 'hello' }` → 422
