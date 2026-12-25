---
outline: deep
---

# rule.file()

Аватар, фото документа, импорт CSV клиент загружает через **multipart**. `rule.file()` после успеха даёт файловый объект formidable (временный путь, размер, тип, MD5 и т.д.), а не `Buffer`.

`rule.file()` регистрирует [`@aomex/web`](/ru/web/). Если импортировать только `import { rule } from '@aomex/common'`, в редакторе `file()` может ещё не быть видно. После `import` `@aomex/web` в файле маршрута его уже можно использовать. Полный поток загрузки — [загрузка файлов](/ru/web/attach). На [теле запроса](/ru/web/body): это не файл, размер больше лимита или MIME не из списка — обычно **422**. Если само тело больше лимита приложения, сначала может прийти **413**.

Публичные общие цепочки у этого правила в основном `optional()` / `required()` / `transform()` / `docs()`. Если в подсказках типов нет `default()` / `nullable()` / `refine()`, ориентируйтесь на редактор. Байты base64 в JSON — [buffer](./buffer).

Чтобы `rule.file()` был доступен в типах, в начале `src/schemas/user.schema.ts` добавьте импорт `@aomex/web`:

```typescript
import { rule, schema } from '@aomex/common';
import '@aomex/web';

export const createUserBody = schema({
  name: rule.string().trim().length({ min: 1, max: 32 }),
  avatar: rule.file().maxSize('2mb').mimeTypes('image/jpeg', 'image/png'), // [!code highlight]
});
```

Клиент шлёт `multipart/form-data`: `name` — обычное поле, `avatar` — файл. После успеха часто берут `filepath`, `size`, `mimetype`, `hash`, `originalFilename`.

- загрузили JPEG меньше 2MB → проходит
- файл не выбрали, пришла обычная строка, больше 2MB или тип не JPEG / PNG → 422

После ответа временный файл удаляется. До возврата перенесите файл или загрузите в объектное хранилище. Несколько файлов в одном поле: `rule.array(rule.file()).length({ max: 5 })`.

## maxSize(byte: number | string)

Ограничивает максимальный размер этого поля. Число — байты; строка может быть `'15kb'`, `'2mb'`. Чтобы одно изображение не заполнило диск. Вместе с лимитом `formData` на уровне приложения действует более строгая сторона.

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().maxSize('2mb');
rule.file().maxSize(500_000);
```

Больше лимита → 422.

## mimeTypes(...tokens или tokens[])

Ограничивает разрешённые типы медиа. Можно писать расширение (`'.png'`, `'png'`) или MIME (`'image/jpeg'`, `'image/*'`). Если тип узнаётся по содержимому файла, опираются на содержимое. Аватар только картинка, импорт только CSV — для этого.

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file().mimeTypes('.png', 'image/jpeg');
rule.file().mimeTypes(['image/*']);
rule.file().mimeTypes('.csv', 'text/csv');
```

Неизвестное расширение даст ошибку на этапе конфигурации, чтобы список разрешённых тихо не опустел.

Если сигнатуру файла узнать нельзя, **по умолчанию отказ**. У чистого текста, HTML, CSV нет устойчивой шапки файла — тогда ещё вызовите `fallbackToMimetype()`.

## fallbackToMimetype(enable?: boolean)

Если сигнатуру узнать нельзя, берётся `Content-Type`, который заявил клиент, и сверяется с `mimeTypes()`. Аргумент по умолчанию `true`. Без вызова неизвестная сигнатура — отказ.

Включайте, когда действительно нужно принимать чистый текст, CSV, Markdown, CSS, JSON, HTML и часть SVG. Для публичного аватара обычно не включайте: клиент может заявить любой тип.

```typescript
import { rule } from '@aomex/common';
import '@aomex/web';

rule.file()
  .mimeTypes('.html', 'text/plain', 'text/csv')
  .fallbackToMimetype(); // [!code highlight]
```

- после включения CSV и другие файлы без узнаваемой сигнатуры судятся по типу, который заявил клиент
- без включения такой файл даже с расширением `.csv` может дать 422

Содержимое, начинающееся с `<?xml`, может быть распознано как `application/xml`. Если ограничение — `image/svg+xml`, несовпадение даст отказ.
