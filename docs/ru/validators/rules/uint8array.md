---
outline: deep
---

# rule.uint8array()

Сырые байты, подпись, шифротекст в общем рантайме чаще живут в `Uint8Array`, без привязки к Node `Buffer`. `rule.uint8array()` после успеха даёт `Uint8Array`. `Buffer` — подкласс `Uint8Array`, его тоже принимают.

По умолчанию принимается только настоящий `Uint8Array` (включая Buffer). JSON body бинарные данные не передаёт, публичный API почти всегда сочетают с `parseFrom()` и сначала принимают hex / base64 строку. Кодировку разобрать нельзя — на [теле запроса](/ru/web/body) обычно **422**.

Нужен только Node.js `Buffer`, без обычного `Uint8Array` — [buffer](./buffer). Проверить только форму hex, не превращая в байты — [hash](./hash) или [string](./string). Опциональность / default — [общие цепочки](../chain).

Вставьте фрагмент в `src/schemas/attestation.schema.ts`:

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.uint8array().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Uint8Array`
- без `parseFrom` та же строка → 422

## parseFrom(...encodings)

Пытается восстановить `Uint8Array` из строки. Можно писать `'hex'`, `'base64'` или оба. REST JSON шлёт hex-подпись, байты картинки в base64 — для этого. У hex разрешён префикс `0x`, длина должна быть чётной.

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64');
rule.uint8array().parseFrom('hex', 'base64');
```

- `'48656c6c6f'` при `parseFrom('hex')` → `Uint8Array`
- hex нечётной длины → 422
- значение, которое уже `Uint8Array` или `Buffer`, проходит сразу

Рядом: [buffer](./buffer), [file](./file), [hash](./hash), [string](./string).
