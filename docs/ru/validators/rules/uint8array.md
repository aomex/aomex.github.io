---
outline: deep
---

# rule.uint8array()

Проверяет байты **`Uint8Array`**: сырые байты, подписи и шифротекст в браузере / универсальных runtime. `Buffer` — подкласс `Uint8Array` и тоже принимается.

Для общих методов цепочки см. [Общие цепочки](../chain); ниже — только **специфичные для rule** API.

```typescript
import { rule, schema } from '@aomex/common';

export const attestationSchema = schema({
  signature: rule.uint8array().parseFrom('base64').required(), // [!code highlight]
});
// 'SGVsbG8=' → Uint8Array
```

- По умолчанию только настоящий `Uint8Array` (включая `Buffer`); строки JSON без `parseFrom` сами не конвертируются.
- После `parseFrom('hex', 'base64')` поле по-прежнему выводится как `Uint8Array`.
- Если нужен только Node.js `Buffer`, а не общий `Uint8Array`, используйте [rule.buffer()](./buffer).
- JSON body браузера не может нести бинарные данные — публичные API почти всегда используют строки + `parseFrom`.

### parseFrom(...encodings: 'hex' | 'base64')

**Когда использовать:** REST JSON с hex-подписью или base64 байтами картинки; можно перечислить несколько — реализация пробует по порядку.

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64').required();
rule.uint8array().parseFrom('hex', 'base64');
```

Чтобы принять строки, похожие на hex, не превращая их в байты, используйте [string](./string) + `match` или фиксированную длину [hash](./hash).

Для общих цепочек см. [Общие цепочки](../chain); см. также [buffer](./buffer), [file](./file), [hash](./hash), [string](./string).
