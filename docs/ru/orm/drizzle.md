---
outline: deep
---

# Drizzle

[Drizzle](https://orm.drizzle.team/docs/overview) — TypeScript ORM: таблицы SQL пишешь кодом, затем по этим таблицам запрашиваешь, вставляешь и обновляешь. Стиль близко к SQL, поддерживаются MySQL, PostgreSQL, SQLite и другие. Как объявлять таблицы, писать запросы и гонять миграции: [документация Drizzle](https://orm.drizzle.team/docs/overview).

Если таблицы уже описаны в Drizzle, а HTTP-вход и выход всё ещё требуют второй рукописный валидатор, смена колонки разъезжается в двух местах. `@aomex/drizzle` по объекту таблицы собирает запись `drizzleInput(table)` и чтение `drizzleOutput(table | view)`, и даёт обёртку транзакций и обработку конфликтов уникальных ключей.

На этой странице через MySQL создаётся таблица `article`, затем вешается `/articles`. После push и старта открой этот адрес — должен быть JSON; пустая база — `[]`. Создание, которое упирается в уникальный ключ, показывает **409** и фиксированный текст. `@aomex/drizzle` требует `drizzle-orm` **`>=0.45.0 <1`**. Ниже 0.45 или до 1.x peer не совпадёт, установка или типы упадут.

Если ещё нет запускаемого проекта aomex, сначала пройди [быструю установку](/ru/starting/installation). Если маршруты, `body()` и `response()` ещё незнакомы, сначала смотри [маршруты API](/ru/web/router) · [тело запроса](/ru/web/body) · [ограничение ответа](/ru/web/response). Примеры на этой странице совпадают с MySQL-проектом скаффолда; полный аналог — шаблон Drizzle + MySQL, который генерирует `create-aomex`. Локально или в Docker ещё нужна MySQL; строку подключения позже запишешь в `DATABASE_URL` в `.env`. Если при создании проекта ты выбрал Drizzle, файлы ниже часто уже на месте.

## Установи Drizzle

Выполни из **корня проекта** (пример MySQL):

```bash
pnpm add @aomex/drizzle drizzle-orm mysql2
pnpm add -D drizzle-kit
```

`drizzle-kit` пушит таблицы в базу. Для PostgreSQL ставь `postgres`; для SQLite — `better-sqlite3`, и позже смени import определений таблиц. Версию держи в `drizzle-orm` `>=0.45.0 <1`.

## Настрой соединение и drizzle.config.ts

Смени `DATABASE_URL` в `.env` на свою базу:

```bash
DATABASE_URL=mysql://root:abcde@localhost:3306/snapshot-demo
```

Если в корне проекта ещё нет `drizzle.config.ts`, создай. Он говорит drizzle-kit, что файлы таблиц лежат в `src/models/*.model.ts`.

```typescript
import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  out: './drizzle',
  schema: './src/models/*.model.ts',
  dialect: 'mysql',
  dbCredentials: {
    url: process.env['DATABASE_URL']!,
  },
});
```

Если путь `schema` не совпадает с реальными файлами, последующий `push` таблицы не найдёт. Если диалект `postgresql` / `sqlite`, он должен совпасть с настоящей базой.

## Опиши таблицу article

Файлы таблиц лежат в `src/models/`, имя `xxx.model.ts`. Автоинкрементный первичный ключ и колонки со значениями по умолчанию при записи можно опустить. Колонка `json` по умолчанию свободная; чтобы зафиксировать форму, используй `withValidator`.

**Сначала** напиши на колонке `.notNull()`, `.default()`, `.array()`, **затем** оберни `withValidator`. Если порядок обратный, опции колонки могут не повеситься.

Создай `src/models/article.model.ts`:

```typescript
// src/models/article.model.ts
import { rule } from '@aomex/common';
import { withValidator } from '@aomex/drizzle';
import {
  boolean,
  int,
  json,
  mysqlTable,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/mysql-core';

export const articleModel = mysqlTable('article', {
  id: int().autoincrement().primaryKey(),
  title: varchar({ length: 191 }).notNull(),
  content: text().notNull(),
  summary: varchar({ length: 191 }),
  published: boolean().notNull().default(false),
  tags: withValidator(json(), rule.array(rule.string())), // [!code highlight]
  created_at: timestamp().notNull().defaultNow(),
  updated_at: timestamp().notNull().defaultNow().onUpdateNow(),
});
```

## Запушь таблицу в локальную базу

Выполни из корня проекта:

```bash
npx drizzle-kit push
```

При успехе в MySQL появится таблица `article`. Если база недоступна или `DATABASE_URL` неверный, этот шаг упадёт, и последующие API тоже не прочитают данные.

## Сгенерируй валидаторы из модели

Создай `src/schemas/article.schema.ts`. `drizzleInput(articleModel)` собирает правила записи; `drizzleOutput(articleModel)` — правила чтения. Возвращается обычный schema; цепочки те же, что у [schema](/ru/validators/schema). View можно отдать только в `drizzleOutput`; `drizzleInput` принимает только таблицы.

```typescript
// src/schemas/article.schema.ts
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

Строки записи (`drizzleInput`):

- Есть значение по умолчанию или колонка nullable: поле optional, клиент может не передавать.
- Колонка nullable: ещё и nullable, клиент может явно прислать `null`.
- Колонки, которые база всегда генерирует (например identity always): **не входят в write schema**; если клиент их пришлёт, в выведенном типе их не будет.

Строки чтения (`drizzleOutput`): все колонки на месте; nullable-колонка — `T | null`, тип не может опуститься до `undefined`.

На create API `ctx.body.title` уже обрезанная строка; после PATCH с `articleUpdateBody` каждое поле становится optional. Если `pick` пропустит новую колонку, create API это поле не примет.

## Экспортируй клиент базы

Создай или открой `src/services/drizzle.service.ts`. В корне композиции собери клиент Drizzle, оберни его `withDrizzleTransactionContext` и экспортируй. Позже, когда откроешь транзакцию, Service продолжит пользоваться этим `db`; клиента транзакции по слоям передавать не нужно.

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

Без `src/configs` можно временно написать строку подключения как `process.env.DATABASE_URL`. Обёртка должна случиться до экспорта: если бизнес сам сделает `drizzle(...)`, запись в транзакции через этот новый экземпляр не войдёт в текущую транзакцию.

## Положи запросы в Service

Не складывай бизнес-SQL в `action` маршрута. Создай `src/services/article.service.ts`:

```typescript
// src/services/article.service.ts
import { Service } from '@aomex/common';
import { desc, eq } from 'drizzle-orm';
import { articleModel } from '@/models/article.model';
import { db } from '@/services/drizzle.service';

export default class ArticleService extends Service {
  async findArticles() {
    return await db.select().from(articleModel).orderBy(desc(articleModel.id));
  }

  async findArticleById(id: number) {
    const [row] = await db
      .select()
      .from(articleModel)
      .where(eq(articleModel.id, id))
      .limit(1);
    return row ?? null;
  }

  async createArticle(data: typeof articleModel.$inferInsert) {
    const [created] = await db.insert(articleModel).values(data).$returningId();
    const row = await this.findArticleById(created!.id);
    if (!row) {
      throw new Error('Не удалось создать статью');
    }
    return row;
  }

  async updateArticle(
    id: number,
    data: Partial<typeof articleModel.$inferInsert>,
  ) {
    await db.update(articleModel).set(data).where(eq(articleModel.id, id));
    return await this.findArticleById(id);
  }
}
```

Если проект использует `combineServices`, открой `src/services/index.ts` и добавь `article` в мешок. В скаффолде обычно уже есть `passport` — его не удаляй:

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  passport: () => import('./passport.service.js'),
  article: () => import('./article.service.js'), // [!code ++]
});
```

Если в мешке уже есть другие сервисы, допиши только `article`. Как это писать: [сервисный слой](/ru/core/service). Маршруты ниже предполагают, что `article` уже в мешке services, как в скаффолде.

## Повесь /articles и прочитай данные

Создай `src/routers/article.router.ts`:

```typescript
// src/routers/article.router.ts
import { rule } from '@aomex/common';
import { body, params, response, Router } from '@aomex/web';
import { services } from '@/services';
import {
  articleCreateBody,
  articleResponse,
  articleUpdateBody,
} from '@/schemas/article.schema';

export const router = new Router({
  prefix: '/articles',
});

router.get('/', {
  mount: [
    response({
      statusCode: 200,
      content: rule.array(articleResponse),
    }),
  ],
  action: async (ctx) => {
    const articles = await services.article.findArticles();
    ctx.send(articles);
  },
});

router.post('/', { // [!code focus:13]
  mount: [
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
  ],
  action: async (ctx) => {
    const article = await services.article.createArticle(ctx.body);
    ctx.send(201, article);
  },
});

router.get('/:id', {
  mount: [
    params({ id: rule.int() }),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: 'Статья не найдена' }),
  ],
  action: async (ctx) => {
    const article = await services.article.findArticleById(ctx.params.id);
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});

router.patch('/:id', {
  mount: [
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: 'Статья не найдена' }),
  ],
  action: async (ctx) => {
    const article = await services.article.updateArticle(
      ctx.params.id,
      ctx.body,
    );
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});
```

Проверь, что в `mount` у `src/web.ts` есть `routers('./src/routers')`. Запуск:

```bash
pnpm start
```

В терминале должно быть что-то вроде `HTTP server is listening`; порт по умолчанию **3000**. Открой в браузере [http://localhost:3000/articles](http://localhost:3000/articles); пустая база покажет `[]`. Затем создай одну:

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello drizzle","content":"first article","tags":["aomex"]}'
```

При успехе статус **201**, в теле есть `id`, `title`, `tags` и т.д. Снова открой `/articles`; в списке должна быть только что созданная статья. `title` короче 5 символов вернёт **422** и в базу не запишется.

## Зафиксируй форму колонки Json

Обычная `json`-колонка без валидатора принимает только объект или массив; пустая строка `''` — ошибка типа. `withValidator` вешает правило aomex на колонку. После этого наведи курсор на `tags` при create / запросе — увидишь `string[]`.

Тип, который выводит валидатор, должен умещаться в значения, которые колонка сейчас допускает, и верхний уровень должен быть непустым значением. Nullable и можно ли опустить поле по-прежнему решают `.notNull()` / умолчание nullable. Не навешивай на валидатор `optional()` / `nullable()`, чтобы притвориться, что колонка nullable.

Обычная json-колонка: повешенное правило **заменяет** умолчание «объект или массив». Другие типы колонок: повешенное правило действует вместе с правилами самой колонки — например `text` сначала остаётся строкой, потом проходит твой enum.

Пример PostgreSQL (файлы по-прежнему в `src/models/`):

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

Сначала настрой колонку, потом оберни:

```typescript
tags: withValidator(json().notNull(), rule.array(rule.string())),
```

Не делай сначала `withValidator(json(), …)`, а потом снаружи дописывай `.notNull()`. После смены модели снова посмотри вывод `drizzleInput` / `drizzleOutput`; если сменил только таблицу, а производный schema нет, HTTP-проверка останется старой.

## Сверни enum в drizzleEnum

`pgEnum` на таблице, enum builder MySQL / SingleStore или объект с `enumValues` можно свернуть в одно поле `rule.enum`, чтобы не копировать литералы снова:

```typescript
import { drizzleEnum } from '@aomex/drizzle';
import { pgEnum } from 'drizzle-orm/pg-core';

export const mood = pgEnum('mood', ['sad', 'ok', 'happy']);
export const moodRule = drizzleEnum(mood);
```

Тогда `moodRule` принимает только `'sad' | 'ok' | 'happy'`. Когда колонка уже enum, это поле в `drizzleInput` / `drizzleOutput` и так проверяется как enum; `drizzleEnum` нужен маршруту, которому нужно только это одно поле и не хочется pick всей таблицы.

## В транзакции продолжай пользоваться исходным клиентом

Когда Drizzle открывает транзакцию, колбэк даёт клиента транзакции. Если Service по-прежнему `import { db }` для записи, но использует **необёрнутый** клиент, запись уйдёт вне транзакции — половина закоммитится, половина откатится. Обычный подход — тащить клиента транзакции в каждый Service.

После того как экспорт уже обёрнут `withDrizzleTransactionContext`: пока идёт `transaction`, запросы через модульный `db` автоматически входят в **текущую транзакцию**. Внутри транзакции продолжай пользоваться модульным клиентом; `tx` передавать не нужно.

```typescript
import { db } from '@/services/drizzle.service';
import { articleModel } from '@/models/article.model';
import { writeAudit } from '@/services/audit.service';

await db.transaction(async () => {
  await db.insert(articleModel).values(row); // [!code highlight]
  await writeAudit(row.title);
});
```

Внутри `writeAudit` по-прежнему `import { db }` для записи; в сигнатуре функции `tx` нет. `row` замени на строку, которую реально хочешь вставить.

::: warning
Не используй `setTimeout` в колбэке транзакции, чтобы отложить запись до после возврата колбэка. Колбэк уже закончился; транзакция могла уже закоммититься или откатиться, и отложенную запись трудно контролировать. Запись делай `await` внутри колбэка.
:::

Внутри уже открытой транзакции `transaction` должен принимать **колбэк**; вложенные вызовы тоже через колбэк:

```typescript
await db.transaction(async () => {
  await db.transaction(async () => { // [!code highlight]
    await db.insert(articleModel).values(row);
  });
});
```

Пока транзакция идёт, не вызывай `pool.end()` и не закрывай соединение с базой. Синхронные драйверы SQLite могут вернуть значение из `transaction`, а не Promise; после обёртки по-прежнему следуй исходному синхронному / асинхронному использованию этого драйвера. Бизнес-код всегда `import`ит клиента, экспортированного из корня композиции.

## Преврати конфликты уникальных ключей в 409

Когда create или update упирается в unique constraint или конфликт первичного ключа, текст драйвера часто содержит SQL и параметры. Пускать это к клиенту и некрасиво, и небезопасно.

Вешай `drizzleUniqueConstraint()` на маршруты, которые пишут в базу: на этой странице это `POST /` и `PATCH /:id`. Если обновление идёт через PUT, вешай на PUT. GET только читает, уникальный ключ не заденет, вешать не нужно. Если повесить на `Router({ mount })`, слой обернёт каждый маршрут в этом файле, включая GET. Такие конфликты, которые продолжают всплывать, станут фиксированной ошибкой. Клиент видит HTTP **409**, текст по умолчанию «Запись уже существует» (или строка, которую ты передашь). Другие ошибки продолжают всплывать как есть.

Открой `src/routers/article.router.ts`, который ты написал выше на этой странице, и измени так. Минус — прежние строки, плюс — новые:

```typescript
// src/routers/article.router.ts
import { rule } from '@aomex/common';
import { drizzleUniqueConstraint } from '@aomex/drizzle'; // [!code ++]
import { body, params, response, Router } from '@aomex/web';
import { services } from '@/services';
import {
  articleCreateBody,
  articleResponse,
  articleUpdateBody,
} from '@/schemas/article.schema';

export const router = new Router({
  prefix: '/articles',
});

router.get('/', {
  mount: [
    response({
      statusCode: 200,
      content: rule.array(articleResponse),
    }),
  ],
  action: async (ctx) => {
    const articles = await services.article.findArticles();
    ctx.send(articles);
  },
});

router.post('/', {
  mount: [
    drizzleUniqueConstraint(), // [!code ++]
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }), // [!code ++]
  ],
  action: async (ctx) => {
    const article = await services.article.createArticle(ctx.body);
    ctx.send(201, article);
  },
});

router.get('/:id', {
  mount: [
    params({ id: rule.int() }),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: 'Статья не найдена' }),
  ],
  action: async (ctx) => {
    const article = await services.article.findArticleById(ctx.params.id);
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});

router.patch('/:id', {
  mount: [
    drizzleUniqueConstraint(), // [!code ++]
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: 'Статья не найдена' }),
    response({ statusCode: 409 }), // [!code ++]
  ],
  action: async (ctx) => {
    const article = await services.article.updateArticle(
      ctx.params.id,
      ctx.body,
    );
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});
```

Чтобы сменить публичный текст, передай строку. Пустая строка используется как ты её передал; к фразе по умолчанию не откатывается. Так же вешай на POST / PATCH (или PUT):

```typescript
router.post('/', {
  mount: [
    drizzleUniqueConstraint('Заголовок уже занят'),
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }),
  ],
  action: async (ctx) => {
    const article = await services.article.createArticle(ctx.body);
    ctx.send(201, article);
  },
});
```

Обрабатываются только конфликты, которые **продолжают всплывать**. Если action / Service поймали их через `try/catch`, этот middleware их не увидит.

Чтобы в бизнес-коде проверить, сырой ли это unique-конфликт, используй `isDuplicateKey`. После того как middleware переписал ошибку, используй `instanceof DrizzleUniqueConstraintError` — `isDuplicateKey` не считает её сырым конфликтом:

```typescript
import {
  isDuplicateKey,
  DrizzleUniqueConstraintError,
} from '@aomex/drizzle';
import { services } from '@/services';

try {
  await services.article.createArticle(data);
} catch (error) {
  if (isDuplicateKey(error)) {
    throw new DrizzleUniqueConstraintError('Заголовок уже занят', error);
  }
  throw error;
}
```

Чтобы OpenAPI показал 409, явно объяви `response({ statusCode: 409 })`, как выше. Форму ошибки можно взять из глобального [формата ошибок](/ru/web/errors). Без middleware unique-конфликт может стать 500 и выпустить текст базы наружу.

Обёртку транзакций не нужно вешать на `WebApp.mount`. Чтобы unique-конфликты стали 409, вешай `drizzleUniqueConstraint()` на пишущие POST / PATCH (или PUT).

## Какие файлы трогать после смены таблицы

| Что изменил | Что сделать дальше |
| --- | --- |
| добавить или убрать колонки в `src/models/*.model.ts` | `npx drizzle-kit push`, затем обновить `pick` / `extend` в `src/schemas/*.schema.ts` |
| зафиксировать форму Json | сначала настроить колонку, затем `withValidator` |
| `drizzle-orm` до 1.x или ниже 0.45 | остановись; peer требует `>=0.45.0 <1` |
| schema на маршруте изменилась | снова запусти [генерацию OpenAPI](/ru/openapi/) |

Две другие ORM: [Prisma](/ru/orm/prisma) · [Mongoose](/ru/orm/mongoose). Как поля выводятся из schema: [производные schema](/ru/validators/schema).
