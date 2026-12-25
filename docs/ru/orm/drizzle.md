---
outline: deep
---

# Drizzle

Drizzle — это ORM на TypeScript: вы описываете SQL-таблицы в коде, затем по ним читаете, вставляете и обновляете данные. Запись близка к SQL; поддерживаются MySQL, PostgreSQL, SQLite и другие. Как объявлять таблицы, писать запросы и гонять миграции — в [официальной документации Drizzle](https://orm.drizzle.team/docs/overview).

Типичная боль SQL-проекта: **таблица уже описана в Drizzle, а для HTTP-входа и выхода всё ещё пишут вторую schema вручную** — одно изменение колонки расходится в двух местах. `@aomex/drizzle` строит `drizzleInput` / `drizzleOutput` по объекту таблицы, плюс контекст транзакции и обработку конфликта уникальности. На этой странице — от таблицы к маршрутам, затем Json, транзакции и 409.

Нужен `drizzle-orm` **не ниже 0.45.0 и меньше 1**. Драйвер выбирайте под базу: `mysql2`, `postgres`, `better-sqlite3` и т.д.

```bash
pnpm add @aomex/drizzle drizzle-orm
# Для примера MySQL нужен ещё драйвер:
pnpm add mysql2
```

## Описать таблицу

Пишите таблицу обычным для Drizzle способом: файл в `src/models/`, имя `xxx.model.ts`. Корневой `drizzle.config.ts` скаффолда читает эти файлы. Колонка `json` по умолчанию свободная (проходят и объект, и массив); чтобы зафиксировать форму, используйте [`withValidator`](#зафиксировать-форму-json-колонки) ниже. Автоинкрементный ключ и колонки с default можно не передавать при записи — правила генерации в следующем разделе.

```typescript
// src/models/article.model.ts
import { rule } from '@aomex/common';
import { withValidator } from '@aomex/drizzle';
import { boolean, int, json, mysqlTable, text, timestamp, varchar } from 'drizzle-orm/mysql-core';

export const articleModel = mysqlTable('article', {
  id: int().autoincrement().primaryKey(),
  title: varchar({ length: 191 }).notNull(),
  content: text().notNull(),
  summary: varchar({ length: 191 }),
  published: boolean().notNull().default(false),
  tags: withValidator(json(), rule.array(rule.string())),
  created_at: timestamp().notNull().defaultNow(),
  updated_at: timestamp().notNull().defaultNow().onUpdateNow(),
});
```

Сначала `.notNull()`, `.default()`, `.array()` на колонке, затем оборачивайте в `withValidator`. Если порядок обратный, настройки колонки могут не примениться.

## Сгенерировать проверку из модели

В `src/schemas/article.schema.ts` постройте schema записи и чтения по таблице, затем `pick` / `extend` / `partial` под каждый метод. `drizzleInput` / `drizzleOutput` возвращают обычную schema; цепочки те же, что у [schema](/ru/validators/schema).

```typescript
import { drizzleInput, drizzleOutput } from '@aomex/drizzle';
import { articleModel } from '@/models/article.model';

const input = drizzleInput(articleModel)
  .extend('title', (v) => {
    return v.trim().length({ min: 5, max: 50 }); // [!code highlight]
  })
  .extend('summary', (v) => {
    return v.trim().length({ max: 200 });
  });
const output = drizzleOutput(articleModel);

export const articleResponse = output;

export const articleCreateBody = input.pick(
  'title',
  'content',
  'summary',
  'published',
  'tags',
);

export const articleUpdateBody = articleCreateBody.partial();
```

Строка записи (`drizzleInput`):

- У колонки есть default или она nullable: поле optional, клиент может не передавать.
- Колонка nullable: ещё и nullable, можно явно передать `null`.
- Колонки `generatedAlways` / identity always: **не входят в schema записи**; даже если клиент их пришлёт, в выводе типов их нет.

Строка чтения (`drizzleOutput`): все колонки на месте; nullable-колонки — `T | null`, в типе их нельзя опустить как `undefined`. Представления тоже можно отдать в `drizzleOutput`; `drizzleInput` принимает только таблицы.

После этого у create `ctx.body.title` уже trimmed string; PATCH с `articleUpdateBody` делает поля optional.

## Повесить на маршруты

```typescript
import { body, params, response, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import {
  articleCreateBody,
  articleResponse,
  articleUpdateBody,
} from '@/schemas/article.schema';
import { createArticle, updateArticle } from '@/services/article.service';

export const router = new Router({ prefix: '/articles' });

router.post('/', { // [!code focus:12]
  mount: [
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
  ],
  action: async (ctx) => {
    const article = await createArticle(ctx.body);
    ctx.send(201, article);
  },
});

router.patch('/:id', {
  mount: [
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const article = await updateArticle(ctx.params.id, ctx.body);
    if (!article) return ctx.throw(404);
    ctx.send(article);
  },
});
```

После смены таблицы правьте модель и производные schema; маршрутам не нужно заново копировать типы колонок. Если забыть `withValidator` или список `pick`, новая колонка сама в create body не появится.

## Зафиксировать форму Json-колонки

Обычная `json` / `jsonb` без валидатора принимает только объект или массив; пустая строка `''` — ошибка типа, `optional` не считает её «не передано». `withValidator` вешает правило aomex на колонку и через `$type` подставляет вывод: наведите на `tags` при create / query — увидите `string[]`, а не `unknown`.

```typescript
import { rule, schema } from '@aomex/common';
import { withValidator } from '@aomex/drizzle';
import { json, pgTable, text } from 'drizzle-orm/pg-core';

const details = rule.object({
  a: rule.int(),
});

export const rows = pgTable('json_rows', {
  details: withValidator(json().notNull(), details), // [!code highlight]
  tags: withValidator(json().notNull(), rule.array(rule.string())),
  fields: withValidator(json().notNull(), { a: rule.int() }),
  fromSchema: withValidator(json().notNull(), schema({ a: rule.int() })),
  flag: withValidator(text().notNull(), rule.enum(['on', 'off'])),
});
```

Вывод валидатора должен быть присваиваем текущему data колонки, верхний уровень — не null. Nullable и можно ли опустить поле по-прежнему задают `.notNull()` / default-nullable; не навешивайте на валидатор `optional()` / `nullable()`, чтобы «сделать вид», что колонка nullable.

На обычной json-колонке навешенное правило **заменяет** умолчание «объект или массив». На других типах колонок правило складывается с собственным правилом колонки через allOf — например text сначала проверяется как строка, затем ваш enum.

Сначала `.notNull()`, потом `withValidator`:

```typescript
// [!code --]
tags: withValidator(json(), rule.array(rule.string())).notNull(),
// [!code ++]
tags: withValidator(json().notNull(), rule.array(rule.string())),
```

## Перечисления: drizzleEnum

`pgEnum`, enum builder MySQL / SingleStore или объект с `enumValues` можно превратить в одно поле `rule.enum` — без второй копии литералов:

```typescript
import { drizzleEnum } from '@aomex/drizzle';
import { pgEnum } from 'drizzle-orm/pg-core';

export const mood = pgEnum('mood', ['sad', 'ok', 'happy']);
export const moodRule = drizzleEnum(mood); // [!code highlight]
// вывод 'sad' | 'ok' | 'happy'
```

Если колонка уже enum, в `drizzleInput` / `drizzleOutput` это поле и так проверяется как enum. `drizzleEnum` нужен маршруту, которому достаточно одного поля и не хочется `pick` всей таблицы.

## Продолжать пользоваться тем же клиентом внутри транзакции: withDrizzleTransactionContext

Колбэк интерактивной транзакции Drizzle даёт вам `tx`. Если Service всё ещё пишет через `import { db }`, запросы уходят на соединение **вне** транзакции — половина закоммичена, половина откатилась. Обычно `tx` протаскивают вниз по слоям.

Оберните клиент в корне сборки через `withDrizzleTransactionContext`: пока идёт `transaction`, методы запросов на этом прокси автоматически попадают в **текущий клиент транзакции**, и `tx` не нужно передавать слой за слоем.

```typescript
// src/services/drizzle.service.ts
import { registerLifecycle } from '@aomex/common';
import { withDrizzleTransactionContext } from '@aomex/drizzle';
import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import { configs } from '@/configs';

const pool = mysql.createPool(configs.database);
const client = drizzle({ client: pool });

export const db = withDrizzleTransactionContext(client); // [!code highlight]

await registerLifecycle({
  onInit: async () => {
    await pool.query('SELECT 1');
  },
  onDestroy: () => {
    return pool.end();
  },
});
```

Открывайте транзакцию как обычно. Раньше `tx` передавали в Service; после обёртки в колбэке продолжайте пользоваться модульным `db` (повторный import того же клиента тоже попадает в транзакцию):

```typescript
import { db } from '@/services/drizzle.service';
import { articleModel } from '@/models/article.model';
import { writeAudit } from '@/services/audit.service';

await db.transaction(async (tx) => {
  await tx.insert(articleModel).values(row); // [!code --]
  await writeAudit(tx, row.title); // [!code --]
  await db.insert(articleModel).values(row); // [!code ++]
  await writeAudit(row.title); // [!code ++]
});
```

Прокси в колбэке привязан к этой транзакции: `transaction` на нём входит во вложенную транзакцию (savepoint). Если внутреннюю ошибку поймал внешний колбэк, следующие запросы всё ещё идут через внешний клиент транзакции. Если у клиента транзакции нет метода `transaction`, вызов сразу падает и не уходит тихо наружу.

⚠️ Не откладывайте запись через `setTimeout` внутри колбэка транзакции: задача регистрируется в async-контексте и после возврата колбэка всё ещё сидит на **той** транзакции — момент commit и границы ошибок трудно контролировать. Завершайте запись через `await` внутри колбэка:

```typescript
await db.transaction(async () => {
  await db.insert(articleModel).values(row);
  // [!code --]
  setTimeout(() => {
    void db.insert(articleModel).values(row); // [!code --]
  }, 0); // [!code --]
  await db.insert(articleModel).values(auditRow); // [!code ++]
});
```

⚠️ В уже открытой транзакции аргумент `transaction` должен быть **функцией-колбэком**; вложенность тоже через колбэк, другие формы не передавайте.

Во время транзакции методы, которые есть только у корневого клиента (например `end` / `close` нижнего соединения), сразу падают и не перенаправляются клиенту вне транзакции. У каждого клиента свой контекст; повторная обёртка того же клиента возвращает тот же прокси.

У синхронного драйвера SQLite `transaction` может вернуть значение, а не Promise; обёртка это сохраняет — оставляйте исходный sync / async стиль драйвера.

## Конфликт уникальности: drizzleUniqueConstraint

Когда create / update бьётся об уникальный ключ или первичный ключ, ошибка драйвера часто лежит в `cause` у Drizzle, а в тексте бывают SQL, параметры и чувствительные фрагменты. Отдавать это клиенту как есть — и неудобно, и небезопасно.

Повесьте `drizzleUniqueConstraint()`: конфликт уникальности, который продолжает всплывать наружу, станет `DrizzleUniqueConstraintError` — HTTP **409**, `expose: true`, фиксированный текст (по умолчанию «Запись уже существует» или ваша строка). Исходная ошибка остаётся в `cause`. Остальные ошибки пробрасываются как были.

```typescript
import { drizzleUniqueConstraint } from '@aomex/drizzle';
import { body, response, Router } from '@aomex/web';
import { articleCreateBody, articleResponse } from '@/schemas/article.schema';
import { createArticle } from '@/services/article.service';

export const router = new Router({
  prefix: '/articles',
  mount: [drizzleUniqueConstraint()], // [!code highlight]
});

router.post('/', {
  mount: [
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }), // [!code highlight]
  ],
  action: async (ctx) => {
    const article = await createArticle(ctx.body);
    ctx.send(201, article);
  },
});
```

Чтобы сменить публичный текст, передайте строку; пустая строка используется как есть и не откатывается к тексту по умолчанию:

```typescript
mount: [drizzleUniqueConstraint('Заголовок уже занят')],
```

Обрабатываются только конфликты, которые **продолжают лететь наружу**. `try/catch` в action / Service перехватит ошибку раньше этого middleware. Распознаются PostgreSQL (`23505`), MySQL (`ER_DUP_ENTRY` / `errno` 1062) и уникальный / первичный ключ SQLite; с 0.45 ошибка драйвера на `cause` тоже находится.

Чтобы в бизнес-коде проверить конфликт уникальности, используйте `isDuplicateKey` (идёт по `cause` на ограниченную глубину по коду ошибки, без `instanceof`). После переписывания middleware смотрите `instanceof DrizzleUniqueConstraintError` — `isDuplicateKey` его **не** узнаёт:

```typescript
import { isDuplicateKey, DrizzleUniqueConstraintError } from '@aomex/drizzle';

try {
  await createArticle(data);
} catch (error) {
  if (isDuplicateKey(error)) {
    // сменить текст / вернуть бизнес-результат; перехват скрывает конфликт от middleware
    throw new DrizzleUniqueConstraintError('Заголовок уже занят', error);
  }
  throw error;
}
```

Чтобы 409 попал в OpenAPI, явно объявите `response({ statusCode: 409 })`, как выше (форму ошибки можно взять из глобального [formatError](/ru/web/errors)).

Обёртка транзакции в `WebApp.mount` не нужна. Чтобы свернуть конфликт уникальности в 409, повесьте `drizzleUniqueConstraint()` на router или app, как выше.

## Экспорты

| Экспорт | Типичное использование на маршрутах |
| --- | --- |
| `drizzleInput` | schema записи по таблице, затем `pick` / `extend` |
| `drizzleOutput` | `response({ content })`; таблица или представление |
| `drizzleEnum` | правило одного поля, совпадающее с enum таблицы |
| `withValidator` | зафиксировать правило aomex и вывод на Json / колонке |
| `withDrizzleTransactionContext` | обернуть клиент: повторный доступ внутри `transaction` попадает в текущую транзакцию |
| `drizzleUniqueConstraint` | повесить на router / app; всплывающий конфликт уникальности → фиксированный текст 409 |
| `isDuplicateKey` | в бизнес-коде узнать исходный конфликт уникальности (переписанную ошибку не узнаёт) |
| `DrizzleUniqueConstraintError` | ошибка 409 от middleware; переписанную ошибку узнают через `instanceof` |

## См. также

- [Официальная документация Drizzle](https://orm.drizzle.team/docs/overview)
- [Обзор валидаторов](/ru/validators/)
- [Производные schema](/ru/validators/schema)
- [Prisma](/ru/orm/prisma) (та же задача на Prisma)
- [Mongoose](/ru/orm/mongoose)
- [Обработка ошибок](/ru/web/errors)
- [Генерация OpenAPI](/ru/openapi/)
