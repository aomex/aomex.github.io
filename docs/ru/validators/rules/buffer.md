---
outline: deep
---

# rule.buffer()

Байты подписи, шифротекст, сырые данные задачи очереди в Node.js часто лежат в `Buffer`. `rule.buffer()` после успеха даёт `Buffer`. По умолчанию принимается только настоящий `Buffer`. Браузер или обычный JSON body Buffer передать не могут, публичный API почти всегда сочетают с `parseFrom()` и сначала принимают hex / base64 строку.

Это не Buffer и кодировку разобрать нельзя — на [теле запроса](/ru/web/body) обычно **422**. Нужен общий `Uint8Array`, без привязки к Node Buffer — [uint8array](./uint8array). Проверить только «похоже ли на hex», не превращая в байты — [hash](./hash) или [string](./string). Опциональность / default — [общие цепочки](../chain).

Вставьте фрагмент в `src/schemas/attestation.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.buffer().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Buffer` (содержимое `Hello`)
- без `parseFrom` та же строка → 422
- `{ signature: '!!!' }` → 422

## parseFrom(...encodings)

Пытается восстановить `Buffer` из строки. Можно писать `'hex'`, `'base64'` или оба — пробуются в том порядке, в котором вы их перечислили. REST JSON шлёт hex-подпись, байты картинки в base64 — для этого. У hex разрешён префикс `0x`; длина шестнадцатеричной записи должна быть чётной.

```typescript
import { rule } from '@aomex/common';

rule.buffer().parseFrom('base64');
rule.buffer().parseFrom('hex', 'base64');
```

- при `parseFrom('hex')` `'48656c6c6f'` или `'0x48656c6c6f'` → `Buffer`
- hex нечётной длины (например `'abc'`) → 422
- значение, которое уже `Buffer`, строковый разбор не проходит, сразу успех

Рядом: [uint8array](./uint8array), [file](./file), [hash](./hash), [string](./string).
