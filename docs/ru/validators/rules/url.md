---
outline: deep
---

# rule.url()

Адрес аватара, главная, платёжный callback, ссылка на документ — полный URL. `rule.url()` требует, чтобы строка разбиралась как URL и протокол был в списке разрешённых. По умолчанию принимаются только `http` и `https`. После успеха остаётся та же строка адреса, тип — `string`.

Нет `://`, протокол не из списка или это вообще не URL — на [теле запроса](/ru/web/body) обычно **422**. Опциональность / default — [общие цепочки](../chain).

Когда аватар можно не заполнять, вставьте фрагмент в `src/schemas/profile.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  avatar: rule.url().optional(),
});
```

- `{ avatar: 'https://cdn.example.com/u/1.png' }` → проходит
- `{ avatar: 'not a url' }` или `'ftp://files.example.com/a'` (ftp в списке протоколов по умолчанию нет) → 422

Свой метод этого правила — `scheme()`.

## scheme(schemes: string[])

**Заменяет** список разрешённых протоколов, а не дописывает к списку по умолчанию. Имена протоколов без учёта регистра. Без вызова по умолчанию `['http', 'https']`.

Продакшен-callback только HTTPS, внутренний зеркальный контур принимает и http, и https, редкий протокол (например ftp) нужно явно перечислить — тогда меняйте.

```typescript
import { rule } from '@aomex/common';

rule.url().scheme(['https']);
rule.url().scheme(['https', 'http']);
```

Полный пример поля callback:

```typescript
import { rule, schema } from '@aomex/common';

export const webhookBody = schema({
  callback: rule.url().scheme(['https']),
});
```

- `'https://hooks.example.com/pay'` → проходит
- `'http://hooks.example.com/pay'` → 422 (в списке нет http)

`scheme(['https'])` заменяет список по умолчанию. Если http всё ещё нужен, допишите `'http'` в тот же вызов.

Рядом: [email](./email), [string](./string), [ip](./ip).
