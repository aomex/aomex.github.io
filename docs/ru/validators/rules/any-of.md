---
outline: deep
---

# rule.anyOf()

Логин может быть email или `@табельный`; поисковая строка — UUID или slug. `rule.anyOf([правилоA, правилоB, ...])` требует, чтобы вход **удовлетворял хотя бы одному**. Несколько сразу тоже успех, результат — значение, оставшееся в ходе проверки. Если ни одно не подошло, на [теле запроса](/ru/web/body) обычно **422**.

После успеха тип — **объединение** веток, обычно шире одной `string`. Если выходы веток разного типа, в action сначала сузьте. У комбинатора должно быть хотя бы два правила. Своих цепочек нет. Опциональность / nullable — [общие цепочки](../chain). Нужно «ровно одно» — [oneOf](./one-of).

Вставьте фрагмент в `src/schemas/login.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const loginBody = schema({
  account: rule.anyOf([ // [!code focus:4]
    rule.email(),
    rule.string().match(/^@[a-z0-9_-]+$/i),
  ]),
  password: rule.string().length({ min: 8 }),
});
```

Обе ветки после успеха дают string.

- `{ account: 'ada@example.com', password: 'secret123' }` → проходит
- `{ account: '@ada_01', password: 'secret123' }` → проходит
- `{ account: 'not-an-account', password: 'secret123' }` → 422

Если два правила пересекаются и одно значение проходит оба, anyOf всё равно успех; в той же ситуации [oneOf](./one-of) откажет.

Когда у комбинатора включён `optional()`, если дочернее правило принимает `''` или `null`, значение сохранится. Подробнее — [общие цепочки](../chain).
