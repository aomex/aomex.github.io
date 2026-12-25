---
outline: deep
---

# Mongoose

Mongoose нужен, чтобы из Node.js читать и писать MongoDB: сначала Schema описывает поля документа, затем его компилируют в Model и уже через него создают, читают, обновляют и удаляют записи. Пакет требует mongoose `^9`. Как писать Schema, Model и запросы — в [официальной документации Mongoose](https://mongoosejs.com/docs/).

В Mongo-проектах часто две копии схемы: **валидация HTTP и ручной Mongoose Schema**. `defineMongooseModel` строит Mongoose Schema из тех же `rule`, плюс ObjectId / Decimal128 — здесь связка модели, HTTP и типов.

Сложные индексы, хуки Mongoose и поля только в БД дополняйте в модели или `response`; не всё покрывает мост.

## defineMongooseModel

```bash
pnpm add @aomex/mongoose mongoose
```

```typescript
import { rule } from '@aomex/common';
import { defineMongooseModel } from '@aomex/mongoose';

export const User = defineMongooseModel('users', {
  schemas: {
    // [!code focus:8]
    name: rule.string(),
    email: rule.email(),
    profile: {
      bio: rule.string().optional(),
    },
  },
  timestamps: true,
  versionKey: false,
  indexes: [{ fields: { email: 1 }, unique: true }],
});
```

Оптимистическую блокировку не убирать, но переименовать поле — строка в `versionKey` (например `'version'`).

С `versionKey: false` нет `__v`; с дефолтом в ответе может быть `__v` — перед JSON используйте `formatMongoResult`.

Mongo-правила регистрируются side-effect импортом (путь под ваш entry):

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

rule.mongoObjectId();
rule.mongoDecimal128();
```

Типичные слои (пакет **не** middleware):

1. `src/models/user.model.ts` — `defineMongooseModel`
2. `src/schemas/user.schema.ts` — общие вход/выход
3. `src/routers/user.router.ts` — `body` / `response`
4. `src/web.ts` — WebApp + routers

```typescript
import { body, response } from '@aomex/web';
import { userBodySchema } from '@/schemas/user.schema';

router.post('/users', {
  mount: [body(userBodySchema)], // [!code highlight]
  response: { content: {/* внешний DTO, не сливайте поля только БД */} },
  action: async (ctx) => {
    await User.create(ctx.body);
    ctx.send({ ok: true });
  },
});
```

`defineMongooseModel` возвращает обычную Mongoose Model с выводом входа/выхода. Вложенные объекты в `schemas` сворачиваются в object validation как в `body({ ... })`. `rule.mongoObjectId()` после **`import '@aomex/mongoose'`**, иначе нет ни типов, ни runtime.

### `formatMongoResult` для ответа

`ObjectId` и `Decimal128` → строки, убирается `__v`; `_id` → `id`. Второй аргумент `true` — также убрать `id`, `createdAt` / `updatedAt` (и snake_case) для списков без служебных полей.

```typescript
import { Router } from '@aomex/web';
import { formatMongoResult } from '@aomex/mongoose';
import { User } from '@/models/user';

export const router = new Router();

router.get('/users/:id', {
  action: async (ctx) => {
    const doc = await User.findById(ctx.params.id);
    if (!doc) {
      return ctx.throw(404, '用户不存在');
    }
    const row = formatMongoResult(doc); // [!code highlight]
    ctx.send(row);
  },
});

router.get('/users', {
  action: async (ctx) => {
    const list = await User.find().limit(20).lean();
    const rows = formatMongoResult(list, true); // [!code highlight]
    ctx.send({ items: rows });
  },
});
```

Секреты и поля только БД — `response({ content })` или явный pick, не только `formatMongoResult`.

## Поля модели и внешний DTO

`schemas` → Validator; `indexes`, `timestamps`, `versionKey` и прочие SchemaOptions — в Mongoose. Не отдавайте документ Mongoose как есть — утечка. DTO через `response({ content })` или pick.

В отличие от [Prisma](/ru/orm/prisma) / [Drizzle](/ru/orm/drizzle) нет генерации проверки из SQL-таблицы; две ручные схемы при смене поля ломают идею «один rule».

## См. также

- [Официальная документация Mongoose](https://mongoosejs.com/docs/)
- [Prisma](/ru/orm/prisma) / [Drizzle](/ru/orm/drizzle)
- Свои Mongo-правила: [Свой валидатор](/ru/advanced/validator)
- Тело запроса: [Body](/ru/web/body)
- Список правил: [builtins](/ru/validators/builtins)
