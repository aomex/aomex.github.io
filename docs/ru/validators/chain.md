---
outline: deep
---

# Общие цепочки

`rule.int()`, `rule.string()` решают, какого типа значение. Общие цепочки отвечают на другой набор вопросов: можно ли поле не передавать, можно ли `null`, есть ли значение по умолчанию, нужен ли более жёсткий тип, своя дополнительная проверка, другая форма после проверки, как описать поле в OpenAPI.

Свои методы фабрики (например `trim()` у строки, `min()` у целого) ограничивают сам этот тип — см. отдельные страницы из [списка валидаторов](./builtins). Эта страница про общие цепочки, которые можно повесить почти на любую фабрику. Если вы впервые пишете `rule.string()`, начните с [валидаторов](./).

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  q: rule.string().trim().optional(),
});
```

Это самая частая комбинация на списке: если `page` не передали, будет `1`; `q` можно не передавать.

Частые результаты цепочки можно запомнить сразу:

- после `optional()` вывод типа обычно `T | undefined`
- после `default(...)` поле в типе почти всегда «точно есть»
- `nullable()` разрешает `null` в JSON — это не то же самое, что «не передали»
- `refine()` только добавляет проверку, вывод типа не меняется
- тип возврата `transform()` заменяет тип поля
- `docs()` влияет только на OpenAPI, рантайм-проверку не меняет

Не каждая фабрика показывает все цепочки. Например, у `rule.file()` нет `default()` / `nullable()` / `refine()`; у `rule.oneOf()` / `rule.anyOf()` / `rule.allOf()` нет `default()`; у `rule.stream()` нет `default()`. Ориентируйтесь на подсказки редактора.

Обычный порядок: сначала тип и свои ограничения, затем `default` / `optional` / `nullable`, потом `refine` / `transform`, в конце `docs`. Стоит ли `optional` / `nullable` до или после `refine`, решает, попадёт ли пустое значение в этот assert.

## optional()

Поле можно не передавать. По умолчанию `undefined`, пустая строка `''` и `null`, если не включён `nullable()`, считаются «нет полезного значения». С `optional()` такая передача проходит, результат — `undefined`.

Фильтры списка, PATCH, где меняется часть полей, необязательные параметры Console — частые места для этой цепочки.

```typescript
import { rule } from '@aomex/common';

// GET /users?q=ada —— q может вообще не появиться
rule.string().trim().optional();
```

Если уже есть `default(...)`, `optional()` обычно не нужен: при значении по умолчанию поле и так можно не передавать. Если у строки пустая строка должна считаться значением, см. [allowEmptyString()](./rules/string).

Когда у [oneOf](./rules/one-of) / [anyOf](./rules/any-of) / [allOf](./rules/all-of) включён `optional()`, `''` и `null` (если сам комбинатор не `nullable`) сначала отдаются дочерним правилам: если дочернее правило принимает значение, оно остаётся; только если все дочерние правила считают значение незаполненным, оно становится `undefined`. Например `rule.oneOf([rule.literal(''), rule.int()]).optional()` при `''` всё равно вернёт `''`. Если дочернее правило уже считает значение заполненным, но сам комбинатор не прошёл (`oneOf` попал сразу в несколько), ошибка возвращается как есть и не превращается в отсутствие.

Если обязательный email регистрации записать как `optional()`, клиент может его не прислать, и бизнес-коду придётся проверять ещё раз.

## required()

Обратное к `optional()`: снова сделать поле обязательным. Черновик schema сначала `partial()`, при финальной отправке поля ужесточают этой цепочкой.

```typescript
import { rule } from '@aomex/common';

const title = rule.string().optional();
title.required();
```

Если у поля уже есть `default(...)`, вызов `required()` обычно не убирает значение по умолчанию: пропуск по-прежнему идёт в default.

Если черновик PATCH использовать как правила финальной отправки, пропущенные поля всё равно попадут в базу. Перед финальной отправкой вызовите `required()` на нужных полях.

## nullable()

Разрешает `null` в JSON и отделяет его от «не передали». С `nullable()` значение `null` законно; без него `null` часто считается «пусто».

Для PATCH, где «передали `null` — очистить, не передали — не менять», нужна эта цепочка.

```typescript
import { rule } from '@aomex/common';

rule.string().nullable().optional();
```

Тогда три входа дают:

- передали `'Ada'` → `'Ada'`
- передали `null` → `null` (в бизнесе это «очистить»)
- не передали → `undefined` (в бизнесе поле пропускают)

Если включить только `nullable()` без `optional()`, поле остаётся обязательным, но значение может быть `null`:

```typescript
import { rule } from '@aomex/common';

rule.int().nullable();
```

Если включить только `optional()` без `nullable()`, клиентский `null` часто не пройдёт или будет принят как «не передали», и очистить поле не получится.

## default(значение | () => значение)

Если поле не передали или значение пустое, подставляется значение по умолчанию, и поле перестаёт быть обязательным. После подстановки значение всё ещё проверяется текущими правилами и проходит последующий `refine()`.

Пагинация, сортировка, начальный статус новой записи — частые места. Значение по умолчанию может быть функцией: она вызывается в момент проверки, удобно для «текущего времени».

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1); // [!code highlight]
rule.enum(['asc', 'desc']).default('desc');
rule.date().default(() => {
  return new Date();
});
```

После `rule.int().min(1).default(1)` клиент может не слать `page`, а `ctx.query.page` всё равно будет `number`. В логах «клиент не передал» будет выглядеть как значение по умолчанию — это стоит помнить при отладке.

Если значение по умолчанию не того типа, что поле (например `rule.int().default('1')` в strict), запрос без поля упадёт. Пишите default в типе, который поле имеет после проверки.

## strict(is?: boolean)

Включает более жёсткий контракт типа. Обычно меньше мягких преобразований: например строка `'18'` больше не станет числом сама. Без аргумента цепочка включается; `strict(false)` выключает.

Нужна, когда контракт JSON body жёсткий и клиент должен слать число, а не строку с цифрами. В query / форме почти всё строки, поэтому `strict()` обычно не включают.

`strict()` есть у этих фабрик: `rule.int()` / `rule.number()`, `rule.bigint()`, `rule.decimal()`, `rule.enum()`, `rule.object()`. У `rule.string()` и ряда других этой цепочки нет.

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

Тогда `'18'` не пройдёт, пройдёт только `18`.

На объекте `strict()` в основном перестаёт разбирать JSON-строку в объект (если вы отдельно не включили разбор объекта, см. [object](./rules/object)):

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

На enum `strict()`: если в наборе есть числа или булевы, строковая форма больше не преобразуется перед сравнением. Подробнее — [enum](./rules/enum).

Если на query повесить `rule.int()` с `strict()`, страница часто отвечает 422 целиком.

## refine(check, message?)

После того как текущие правила (включая default) прошли, запускается ещё один свой assert. Колбэк возвращает `true` — успех, `false` — отказ; вывод типа не меняется. Второй аргумент — фиксированная строка или функция, которая собирает текст по текущему значению. Без него берётся текст фреймворка (язык следует `language` приложения).

Сюда кладут проверки, которые встроенные цепочки не выражают: «должно начинаться с `id_`», инвариант до и после преобразования. Права и квоты по-прежнему в action / сервисном слое.

```typescript
import { rule } from '@aomex/common';

rule.string().refine((value) => {
  return value.length > 1;
}, 'слишком коротко');
```

Колбэк может вернуть `Promise`. Если раньше не прошло правило типа, `refine` не запустится. Значение, подставленное `default`, тоже должно пройти `refine`.

Если `refine` стоит **после** `optional()` / `nullable()`, пустые значения (`undefined` / `null`) попадут в assert. Если **до**, слой пустых значений, добавленный позже, перехватит их, и этот `refine` пустое значение не увидит. Значения, которые приняли или преобразовали дочерние правила комбинатора, тоже попадут в assert.

```typescript
import { rule } from '@aomex/common';

// optional сначала: если не передали, refine видит undefined // [!code focus:12]
rule.string().optional().refine((value) => {
  return value === undefined || value.startsWith('id_');
});

// refine сначала: если не передали, optional перехватывает, refine не запускается
rule
  .string()
  .refine((value) => {
    return value.length > 0;
  })
  .optional();
```

Текст ошибки по текущему значению:

```typescript
import { rule } from '@aomex/common';

rule.int().refine(
  (value) => {
    return value % 2 === 0;
  },
  (value) => {
    return `${value} должно быть чётным`; // [!code highlight]
  },
);
```

Если внутри `refine` ходить в базу или проверять права, путь ошибки и HTTP-код смешаются с обычным отказом проверки. Форму оставляйте валидатору, бизнес-решение — action.

## transform(fn)

После успешной проверки (включая default и `refine`, написанный раньше) значение приводится к нужной форме. Вывод типа следует возвращаемому значению. Дальше можно снова `refine()` / `transform()`; несколько преобразований идут в порядке вызова, следующее видит результат предыдущего. Колбэк может вернуть `Promise`.

Нужна, когда query приходит строкой через запятую, нужно нормализовать регистр или на входе получить форму, удобную бизнесу.

```typescript
import { rule } from '@aomex/common';

rule.string().transform((s) => {
  return s.split(',').map((x) => {
    return x.trim();
  });
});
```

После успеха тип — `string[]`, а не `string`.

При преобразовании опционального поля следите за `undefined`:

```typescript
import { rule } from '@aomex/common';

rule.string().optional().transform((s) => {
  return s ?? '';
});
```

Два преобразования подряд:

```typescript
import { rule } from '@aomex/common';

rule
  .string()
  .transform((s) => {
    return s.length;
  })
  .transform((n) => { // [!code highlight]
    return `n=${n}`;
  });
```

После `transform()` в типах остаются только `refine` / `transform` / `optional` / `nullable` / `required` / `docs`. Прежние `length()`, `default()` больше не видны. Чтобы проверить значение до преобразования, пишите `refine` до `transform`; чтобы проверить результат — после.

```typescript
import { rule } from '@aomex/common';

rule // [!code focus:11]
  .string()
  .refine((value) => {
    return value.includes('@');
  })
  .transform((value) => {
    return value.toLowerCase();
  })
  .refine((value) => {
    return value.endsWith('.com');
  });
```

Если в `transform` проверять права или квоту, при отказе трудно отличить «форма не та» от «бизнес отказал». Поле с `transform` по-прежнему можно `schema.partial()`, см. [schema](./schema).

## docs(schema, mode?)

Пишет пояснения в поля OpenAPI `description` / `example` и похожие. Рантайм-проверка не меняется.

Нужна, когда фронту или сгенерированной документации нужны читаемые описания полей.

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ description: 'Ник пользователя', example: 'Ada' });
```

Второй вызов по умолчанию сливается с уже записанным текстом. Чтобы заменить объект целиком, передайте `'replace'`:

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ title: 'Name' }, 'replace');
```

| Параметр | Когда использовать |
| --- | --- |
| `mode: 'merge'` (по умолчанию) | Дописать или перезаписать одноимённые ключи в уже существующих docs |
| `mode: 'replace'` | Целиком заменить объект тем, что передали сейчас |

Ключи, которые умеет `docs()`: `title`, `description`, `deprecated`, `example`, `externalDocs`.

Если менять только `docs()`, а правила проверки нет, документация станет красивее, но рантайм по-прежнему будет резать запросы старыми правилами. Документацию и правила меняйте вместе.

## Validator.has(source, Type)

Статический метод: проверяет, содержит ли валидатор или таблица полей вложенный экземпляр указанного класса валидатора. Возвращает `boolean`. Иногда нужен плагинам и генерации кода. В бизнес-action почти не используется.

```typescript
import { Validator, rule, StringValidator } from '@aomex/common';

Validator.has(rule.string(), StringValidator);
Validator.has({ name: rule.string(), age: rule.int() }, StringValidator);
```

Первая строка проверяет один валидатор; вторая заходит в каждое поле таблицы и во вложенные дочерние правила.

## Повесить на маршрут и проверить

Повесьте пагинацию со значением по умолчанию и необязательный поисковый запрос на query. Убедитесь, что в проекте уже есть `src/web.ts` и `routers('./src/routers')`. Создайте `src/routers/search.router.ts`:

```typescript
// src/routers/search.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/search', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      q: rule.string().trim().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, q: ctx.query.q });
  },
});
```

После старта сервиса запросите:

```bash
curl -s 'http://localhost:3000/search'
curl -s 'http://localhost:3000/search?page=2&q=ada'
```

В первом ответе `page` должен быть `1`, `q` — отсутствовать. Во втором `page` — `2`, `q` — `'ada'`. `page=0` даст 422. `partial` / `pick` / `extend` — [schema](./schema); как повесить цепочку на body / query — [тело запроса](/ru/web/body) и [параметры строки запроса](/ru/web/query).
