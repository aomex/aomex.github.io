---
outline: deep
---

# Mongoose

[Mongoose](https://mongoosejs.com/docs/) — способ читать и писать [MongoDB](https://www.mongodb.com/docs/) из Node.js: сначала в Schema описываешь поля документа, компилируешь в Model, затем создаёшь, читаешь, обновляешь и удаляешь. `@aomex/mongoose` требует mongoose **`^9`**. Как писать Schema, Model и запросы: [документация Mongoose](https://mongoosejs.com/docs/).

Частая боль MongoDB-проектов: HTTP-вход — один рукописный валидатор, Mongoose Schema — другой, и смена поля разъезжается в двух местах. `defineMongooseModel` собирает Mongoose Schema из тех же `rule`, что и маршруты, и добавляет проверки только для Mongo, вроде ObjectId / Decimal128.

Ниже ты подключишься к MongoDB, опишешь `article` через `defineMongooseModel`, затем повесишь `/articles`. После старта открой этот адрес: пустая база покажет `[]`; успешное создание вернёт `id` строкой. Сложные индексы, middleware Mongoose и поля, которые есть только в базе, по-прежнему дописывай на модели или в `response()` маршрута. Этот пакет соединяет «rule → Schema → Model»; публичный DTO за тебя он не обрезает.

Если ещё нет запускаемого проекта aomex, сначала пройди [быструю установку](/ru/starting/installation). Если маршруты, `body()` и `response()` ещё незнакомы, сначала смотри [маршруты API](/ru/web/router) · [тело запроса](/ru/web/body) · [ограничение ответа](/ru/web/response). Если `rule` ещё незнаком, сначала смотри [обзор валидаторов](/ru/validators/). Локально или в Docker ещё нужна MongoDB; строку подключения позже запишешь в `DATABASE_URL` в `.env`. Если при создании проекта ты выбрал Mongoose, файлы ниже часто уже лежат в репозитории.

## Установи Mongoose

Выполни из **корня проекта**:

```bash
pnpm add @aomex/mongoose mongoose
```

Если поставить mongoose 8 или раньше, peer не совпадёт, и сломаться могут и типы, и рантайм.

## Подключись к MongoDB

Смени `DATABASE_URL` в `.env` на свою базу, например:

```bash
DATABASE_URL=mongodb://root:abcde@localhost:27017/snapshot-demo?authSource=admin
```

Создай или открой `src/services/mongoose.service.ts`; подключайся при старте приложения, отключайся при остановке:

```typescript
// src/services/mongoose.service.ts
import { registerLifecycle } from '@aomex/common';
import mongoose from 'mongoose';
import { configs } from '@/configs';

await registerLifecycle({
  onInit: async () => {
    const uri = configs.database;
    if (!uri) {
      throw new Error('DATABASE_URL is required');
    }
    await mongoose.connect(uri);
  },
  onDestroy: () => {
    return mongoose.disconnect();
  },
});

export { mongoose };
```

Без `src/configs` можно временно написать `uri` как `process.env.DATABASE_URL`. Если база не поднята или логин/пароль неверны, `pnpm start` упадёт на старте, и API тоже не прочитает данные.

## Опиши модель теми же правилами

Создай `src/models/article.model.ts`. Правила полей пиши в `schemas`; вложенный голый объект сам станет объектным валидатором, в том же стиле, что route `body({ ... })`. `timestamps`, `indexes`, `versionKey` и другие опции Schema передаются в Mongoose.

```typescript
// src/models/article.model.ts
import { rule } from '@aomex/common';
import { defineMongooseModel } from '@aomex/mongoose';

export const ArticleModel = defineMongooseModel('article', {
  schemas: { // [!code focus:7]
    title: rule.string(),
    content: rule.string(),
    summary: rule.string().optional().nullable(),
    published: rule.boolean().default(false),
    tags: rule.array(rule.string()).optional().nullable(),
  },
  timestamps: {
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  },
  indexes: [{ fields: { title: 1 } }],
});
```

`defineMongooseModel` возвращает обычный Mongoose Model. При создании или запросе наведи курсор на поля документа — типы часто совпадут с правилами выше. `timestamps: true` использует умолчания `createdAt` / `updatedAt`; чтобы имена колонок были с подчёркиванием, пиши объект, как выше.

Если хочешь оставить поле оптимистичной блокировки, но переименовать колонку, задай `versionKey` строкой (например `'version'`). При `false` в документах больше нет `__v`. При умолчании результаты запросов всё ещё могут содержать `__v` — перед публичным JSON используй `formatMongoResult` ниже.

Когда нужен уникальный индекс:

```typescript
indexes: [{ fields: { title: 1 }, unique: true }],
```

Этот пакет **не** middleware; не вешай его на `WebApp.mount`.

## ObjectId и Decimal128

ObjectId и Decimal128 не входят в `@aomex/common`. Перед использованием этот файл уже должен импортировать `@aomex/mongoose` (например уже `import { defineMongooseModel }`). Если есть только `import { rule } from '@aomex/common'`, типы и рантайм не найдут `rule.mongoObjectId()`.

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

const ownerId = rule.mongoObjectId();
const amount = rule.mongoDecimal128();
```

Можно писать их и на полях модели:

```typescript
schemas: {
  owner_id: rule.mongoObjectId(),
  price: rule.mongoDecimal128(),
},
```

Если HTTP-клиент шлёт строку, по подсказкам типов реши, нужен ли ещё `transform`. Свои правила: [свой валидатор](/ru/advanced/validator).

## На маршрутах используй те же поля

`@aomex/mongoose` не генерирует автоматически «create body». Чтобы делить правила между полями модели и HTTP-входом, вынеси их в `src/schemas/` и импортируй с обеих сторон. Если описать только модель, а на маршруте руками написать другую форму, смена поля всё равно значит две правки.

Создай `src/schemas/article.schema.ts`:

```typescript
// src/schemas/article.schema.ts
import { rule } from '@aomex/common';

export const articleCreateBody = {
  title: rule.string().trim().length({ min: 5, max: 50 }),
  content: rule.string(),
  summary: rule.string().trim().length({ max: 200 }).optional().nullable(),
  published: rule.boolean().optional(),
  tags: rule.array(rule.string()).optional().nullable(),
};

export const articleUpdateBody = {
  title: rule.string().trim().length({ min: 5, max: 50 }).optional(),
  content: rule.string().optional(),
  summary: rule.string().trim().length({ max: 200 }).optional().nullable(),
  published: rule.boolean().optional(),
  tags: rule.array(rule.string()).optional().nullable(),
};

export const articleResponse = rule.object({
  id: rule.string(),
  title: rule.string(),
  content: rule.string(),
  summary: rule.string().nullable(),
  published: rule.boolean(),
  tags: rule.array(rule.string()).nullable(),
  created_at: rule.date(),
  updated_at: rule.date(),
});
```

`title: rule.string()` на модели решает только, можно ли сохранить; если HTTP должен быть строже (не меньше 5 символов), добавляй это на слое schema. В публичный ответ по умолчанию не отдавай Mongo-документ как есть.

## Преврати результат запроса в JSON, который можно отправить

`formatMongoResult` превращает документы из `find` / `findOne` или lean-объекты в JSON, который проще отдать в `ctx.send`:

- `ObjectId` и `Decimal128` становятся строками
- снимает `__v`
- по умолчанию переименовывает `_id` в `id`

Второй аргумент `true` ещё снимает `id` и `createdAt` / `updatedAt` (и имена с подчёркиванием) — удобно для списков, которые должны вернуть только бизнес-поля. Он **не** снимает пароли, внутренние флаги и другие бизнес-поля; за это по-прежнему отвечают `response({ content })` или явный pick.

Создай `src/services/article.service.ts`:

```typescript
// src/services/article.service.ts
import { Service } from '@aomex/common';
import { formatMongoResult } from '@aomex/mongoose';
import { ArticleModel } from '@/models/article.model';

type ArticleInput = {
  title: string;
  content: string;
  summary?: string | null;
  published?: boolean;
  tags?: string[] | null;
};

export default class ArticleService extends Service {
  async findArticles() {
    const docs = await ArticleModel.find().sort({ created_at: -1 }).lean();
    return formatMongoResult(docs); // [!code highlight]
  }

  async findArticleById(id: string) {
    const doc = await ArticleModel.findById(id).lean();
    return formatMongoResult(doc);
  }

  async createArticle(data: ArticleInput) {
    const doc = await ArticleModel.create(data);
    return formatMongoResult(doc);
  }

  async updateArticle(id: string, data: Partial<ArticleInput>) {
    const doc = await ArticleModel.findByIdAndUpdate(id, data, {
      new: true,
    }).lean();
    return formatMongoResult(doc);
  }
}
```

Открой `src/services/index.ts` и добавь `article` в мешок. В скаффолде обычно уже есть `passport` и побочный import `mongoose.service` — их не удаляй:

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';
import './mongoose.service.js';

export const services = await combineServices({
  passport: () => import('./passport.service.js'),
  article: () => import('./article.service.js'), // [!code ++]
});
```

Как это писать: [сервисный слой](/ru/core/service). При промахе `formatMongoResult(null)` даёт `null`; маршрут затем делает `ctx.throw(404)`.

## Повесь /articles и прочитай данные

Создай `src/routers/article.router.ts`. Mongo `_id` — строка; для параметра пути используй `rule.string()`, не `rule.int()`.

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
    params({ id: rule.string() }),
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
    params({ id: rule.string() }),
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

Если список должен вернуть только бизнес-поля, измени так. Форма `response()` должна совпасть с полями, которые реально возвращает `formatMongoResult`:

```typescript
// src/services/article.service.ts
async findArticles() {
  const docs = await ArticleModel.find().sort({ created_at: -1 }).lean();
  return formatMongoResult(docs); // [!code --]
  return formatMongoResult(docs, true); // [!code ++]
}
```

```typescript
// src/schemas/article.schema.ts
export const articleResponse = rule.object({
  id: rule.string(), // [!code --]
  title: rule.string(),
  content: rule.string(),
  summary: rule.string().nullable(),
  published: rule.boolean(),
  tags: rule.array(rule.string()).nullable(),
  created_at: rule.date(), // [!code --]
  updated_at: rule.date(), // [!code --]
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
  -d '{"title":"hello mongoose","content":"first article","tags":["aomex"]}'
```

При успехе статус **201**. В теле должен быть `id` строкой (не `{ "$oid": "..." }`), плюс `title` и `tags`. Снова открой `/articles`; в списке должна быть только что созданная статья. `title` короче 5 символов вернёт **422**. Без `formatMongoResult` в браузере часто видны `_id` и `__v`, а фронтенд, который читает `id`, получит пусто.

На `GET /articles/not-an-id`, если `findById` бросает из-за неверного id, твоя обработка ошибок может превратить это в 4xx / 5xx. Чтобы отсечь раньше, ужесточи `params.id` (например строковая форма `rule.mongoObjectId()`, следуя подсказкам типов).

## Где лежат модель и публичные поля

| Где | Что писать |
| --- | --- |
| `src/models/*.model.ts` | сохраняемые поля, индексы, timestamps, versionKey |
| `src/schemas/*.schema.ts` | HTTP-вход, публичный DTO |
| маршрут `body()` / `response()` | ссылаться на schema выше |
| `formatMongoResult` | превратить документ в объект, готовый к JSON |

В отличие от [Prisma](/ru/orm/prisma) / [Drizzle](/ru/orm/drizzle): здесь нет пути «сгенерировать валидаторы из SQL-таблицы». `rule` ты сам делишь между моделью и маршрутом.
