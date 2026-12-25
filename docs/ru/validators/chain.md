---
outline: deep
---

# Общие цепочки

На любом `rule.xxx()` можно повесить **общие цепочки**: передано ли поле, допустим ли `null`, нужен ли default, strict, своя проверка, transform и docs. Это ортогонально специфичным методам вроде `trim` и `min` — см. отдельные страницы в [Список валидаторов](./builtins).

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1),
  q: rule.string().trim().optional(),
});

// GET ?page=2&q=ada  → { page: 2, q: 'Ada' }（若你还链了 transform）
// GET 省略 page     → { page: 1, q: undefined }
```

Пагинация по умолчанию плюс опциональный поиск — связка, которую вы почти всегда собираете первой.

- После `optional()` в выводе типов часто `T | undefined`; после `default(...)` поле обычно всегда есть — пропуск клиента даёт default.
- `nullable()` отдельно разрешает JSON `null`, это не то же самое, что «не передано»; при PATCH очистка — `null`, не `undefined`.
- При `strict()` строка `'18'` часто не проходит `rule.int()`; в query почти всегда строки — **обычно strict на query не включают**.
- `refine(fn)` добавляет проверку после того, как текущее значение прошло валидацию; **вывод типа не меняется**. Если писать после `optional()` / `nullable()`, пустые значения тоже попадут в проверку.
- `transform(fn)` подменяет тип поля типом возврата — после `rule.string().transform(...)` вывод следует за transform, а не за `string`. Несколько `transform` подряд выполняются в порядке вызова.
- `docs(...)` **не меняет** runtime-типы — только метаданные OpenAPI.

У части комбинаторов или `file` может не быть `default` / `strict` — смотрите отдельную страницу.

Ниже у каждого метода есть «когда использовать» и демо для копирования; типичный порядок: ограничения типа, затем `default` / `optional`, затем `refine` / `transform`, затем `docs`. Стоит ли `optional` / `nullable` до или после `refine`, решает, попадут ли пустые значения в эту проверку.

### optional()

Поле можно не передавать. `undefined` и пустая строка `''` по умолчанию часто считаются «пустым» — с `optional` проверка проходит, значение `undefined`.

**Когда использовать:** фильтры списков, частичный PATCH, необязательные флаги Console.

```typescript
import { rule } from '@aomex/common';

// GET /users?q=ada —— q 可以完全不出现
rule.string().trim().optional();
```

Если уже есть [default(...)](#defaultvalue--value), `optional()` обычно не нужен — хватает default. Для строк, где пустая строка — валидное значение, см. [allowEmptyString()](./rules/string).

Если у [oneOf](./rules/one-of) / [anyOf](./rules/any-of) / [allOf](./rules/all-of) включён `optional`, `''` и (`null`, когда сам комбинатор не `nullable`) сначала отдаются подправилам: если подправило принимает значение, оно сохраняется; только когда все подправила считают значение отсутствующим, комбинатор даёт `undefined`. Например `rule.oneOf([rule.literal(''), rule.int()]).optional()` для `''` по-прежнему вернёт `''`, а не `undefined`. Если подправило уже считает значение присутствующим, но сам комбинатор падает (`oneOf` совпал с несколькими ветками), ошибка возвращается как есть и не проглатывается как отсутствие.

### required()

Обратное `optional()` — снова обязательное поле.

**Когда использовать:** после чернового `partial()` на schema — формальная отправка снова ужесточает.

```typescript
import { rule } from '@aomex/common';

const title = rule.string().optional();
title.required();
```

При уже заданном `default(...)` вызов `required()` **обычно не** снимает default — пропуск всё равно даёт значение по умолчанию.

### nullable()

Разрешает JSON `null`, отдельно от «не передано».

**Когда использовать:** в PATCH «передать `null` чтобы очистить, не передавать — не менять».

```typescript
import { rule } from '@aomex/common';

rule.string().nullable().optional();
// null → 清空；没传 → undefined，业务里跳过该字段

rule.int().nullable();
```

Без `nullable` иногда `null` трактуют как пустое — ориентируйтесь на подсказки типов.

Для очистки в PATCH — `nullable()` и `null`; для «без изменений» — пропуск → `undefined`; не полагайтесь только на `optional()`, чтобы различать эти случаи.

### default(value | () => value)

При отсутствии или пустоте подставляется default; поле перестаёт быть обязательным; сам default **обычно не** проходит повторную проверку типа.

**Когда использовать:** пагинация, сортировка, начальное состояние при создании.

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1); // [!code highlight]
rule.enum(['asc', 'desc']).default('desc');
rule.date().default(() => {
  return new Date();
});
```

Default может быть функцией, вызываемой при валидации — удобно для «сейчас» или чтения конфига. В логах «клиент не передал» может отображаться как default — помните при отладке. `default` у комбинатора тоже сначала спрашивает подправила: `''` / `null`, принятые подправилом, сохраняются и не перекрываются default. Значение, подставленное `default`, всё равно проходит через более поздний [refine](#refinecheck-message).

### strict(is?: boolean)

Жёстче контракт типов — меньше мягкого приведения (например строки к числу).

**Когда использовать:** жёсткий JSON body; **query / формы** почти всегда строки — strict обычно выключают.

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
// '18' → 失败

rule.object({ id: rule.int() }).strict();
```

`strict(false)` отключает режим; не у каждой фабрики есть эта цепочка (многие boolean без strict).

::: warning
Query и формы почти всегда строки — `strict()` на query часто даёт массовые 400.
:::

### refine(check, message?)

После того как текущее правило (включая default) прошло, запускается своя проверка. `false` означает провал валидации; **вывод типа не меняется**. Второй аргумент — фиксированная строка или функция, которая строит текст по текущему значению; если его нет, используется «не соответствует пользовательскому правилу».

**Когда использовать:** проверки, которые встроенная цепочка не выражает, бизнес-инварианты (конец позже начала, подмножество enum). Права и квоты оставляйте в action / сервисе.

```typescript
import { rule } from '@aomex/common';

rule.string().refine((value) => {
  return value.length > 1;
}, 'слишком коротко'); // [!code highlight]

rule.string().optional().refine((value) => {
  return value === undefined || value.startsWith('id_');
});
```

Можно вернуть `Promise`. Если более раннее правило типа падает, `refine` не выполняется. Значение, подставленное `default`, тоже проходит `refine`.

Если `refine` стоит **после** `optional()` / `nullable()`, пустые значения (`undefined` / `null`) попадают в проверку. Если **до**, более поздний слой пустых значений их перехватывает, и этот `refine` их не видит. Значения, принятые или преобразованные подправилами комбинатора, тоже попадают в проверку.

```typescript
import { rule } from '@aomex/common';

// optional сначала: refine видит undefined, если поле не передано
rule.string().optional().refine((value) => {
  return value === undefined || value.length > 0;
});

// refine сначала: optional перехватывает пропуск, refine не запускается
rule.string().refine((value) => {
  return value.length > 0;
}).optional();
```

### transform(fn)

После проверки (включая default и `refine`) значение приводится к нужной форме; **выведенный тип следует за типом возврата**. Дальше можно продолжать `refine()` / `transform()`; несколько преобразований подряд идут в порядке вызова, следующее видит результат предыдущего.

**Когда использовать:** CSV в query, нормализация регистра, приведение к бизнес-enum на границе.

```typescript
import { rule } from '@aomex/common';

rule.string().transform((s) => {
  return s.split(',').map((x) => {
    return x.trim();
  });
}); // [!code highlight]

rule.string().optional().transform((s) => {
  return s ?? '';
});

rule.string()
  .transform((s) => {
    return s.length;
  })
  .transform((n) => {
    return `n=${n}`;
  });
```

После `transform()` в типе остаются только `refine` / `transform` / `optional` / `nullable` / `required` / `docs`; исходные методы вроде `length()` и `default()` пропадают. Проверяйте значение до преобразования, ставя `refine` перед `transform`; результат — после.

Можно вернуть `Promise`. Не кладите в `transform` права, квоты и бизнес-правила — путь ошибки неочевиден; оставьте в action / сервисе. Безымянный [partial()](./schema#partial) может быть ограничен, если у поля есть `transform` — делайте `partial` по именам полей.

### docs(schema, mode?)

Пишет в OpenAPI `description` / `example` и т.п. — **на runtime не влияет**.

**Когда использовать:** передача фронтенду, читаемые поля в сгенерированном OpenAPI.

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ description: '用户昵称', example: 'Ada' });
rule.string().docs({ title: 'Name' }, 'replace');
```

`docs()` меняет только метаданные OpenAPI — **не** меняет runtime-поведение проверки.

| Параметр | Когда использовать |
| --- | --- |
| `mode: 'merge'` (по умолчанию) | добавить к уже заданным docs |
| `mode: 'replace'` | полностью заменить |

### Validator.has(source, Type)

Статический помощник: есть ли в валидаторе или таблице полей **вложенный** экземпляр класса валидатора.

**Когда использовать:** плагины, codegen — изредка; в бизнес-action почти не нужен.

```typescript
import { Validator, rule, StringValidator } from '@aomex/common';

Validator.has(rule.string(), StringValidator);
Validator.has({ nest: { name: rule.string() } }, StringValidator);
```

## Дальше

- [schema](./schema) (partial / pick / extend)
- [Список валидаторов](./builtins) (выбрать `rule.xxx()` по задаче)
- [Строка запроса](/ru/web/query) / [Тело запроса](/ru/web/body) (цепочки на маршрутах)