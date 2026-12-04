---
outline: deep
---

# rule.hash()

Проверяет **строку в виде hex-хеша фиксированной длины** (по алгоритму): contentMd5, etag, отпечаток sha256 — **не вычисляет** хеш, только формат.

Общая цепочка — в [общей цепочке](../chain); ниже только **методы этого правила**.

```typescript
import { rule, schema } from '@aomex/common';

export const callbackSchema = schema({
  contentMd5: rule.hash('md5').required(), // [!code highlight]
});
// 'd41d8cd98f00b204e9800998ecf8427e' → ok
```

- После успеха тип — `string`.
- Алгоритм только в фабрике: md5 / sha1 / sha256 / sha512 и др.; префикс `0x` или Base64 обычно не проходят.

Алгоритм в аргументе фабрики: `md5`, `sha1`, `sha256`, `sha512` и т.д. Для колбэков загрузки и etag в S3 часто **sha256** (64 hex-символа):

```typescript
import { rule, schema } from '@aomex/common';

export const objectSchema = schema({
  etag: rule.hash('sha256').required(),
});
// 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' → ok
```

Неизвестный алгоритм — смотрите подсказки типов и ошибку в рантайме.

Общая цепочка: [общая цепочка](../chain); близкие формы: [string](./string), [buffer](./buffer), [file](./file).