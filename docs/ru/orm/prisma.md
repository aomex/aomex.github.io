---
outline: deep
---

# Prisma

Prisma — это ORM на TypeScript: вы объявляете модели и связи в `prisma/schema.prisma`, запускаете `prisma generate` и получаете типизированный Client для запросов, записи и миграций. Эта страница про Prisma 7 (`@aomex/prisma` требует `prisma` / `@prisma/client` в диапазоне `>=7.5.0 <8`). Схема, миграции и Client — в [официальной документации Prisma ORM 7](https://www.prisma.io/docs/orm/v7).

На границе HTTP отсечь «мусор в БД» без дублирования схемы таблицы. `@aomex/prisma` при `prisma generate` экспортирует `prismaInput` / `prismaOutput` / `prismaEnum`. Без доработок — импорт из generated; для Json и скрытия пароля — `omit` / `extend` в `src/schemas` и затем `body()` / `response()`.

Поля Json в таблице по умолчанию слишком широкие в generated; согласование с Client — **полный цикл Json** ниже.

```bash
pnpm add @aomex/prisma
# Именованные типы Json в Prisma Client (dev):
pnpm add -D prisma-json-types-generator
```

1. В `prisma/schema.prisma` — generator aomex (и при необходимости generator json)
2. `prisma generate`
3. При Json / секретах — производные schema + `PrismaJson`
4. Маршруты: `body(prismaInput.user)`, `response({ content: prismaOutput.user })`

## Полный цикл Json

**1. `prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

generator aomex {
  provider = "aomex-prisma"
  // Каталог generated; если не как в шаблоне — явный output и import в проекте
  output   = "../src/generated/aomex/prisma"
}

generator json {
  provider  = "prisma-json-types-generator"
  namespace = "PrismaJson"
}

model user {
  id         Int      @id @default(autoincrement())
  name       String
  /// [UserProfile] // [!code highlight]
  profile    Json?
  created_at DateTime @default(now())
  updated_at DateTime @default(now()) @updatedAt
}
```

`/// [UserProfile]` — для json-генератора: в Client `profile` сопоставится с `PrismaJson.UserProfile` ниже.

**2. Генерация**

```bash
npx prisma generate
```

Не правьте `src/generated/aomex/prisma*` вручную. В шапке generated есть подсказки по import.

В сгенерированных schema **nullable смотрит только на `?` у поля**: даже при `@default` nullable-колонка на input / output по-прежнему получает `.nullable()`. `@default` лишь позволяет не передавать поле при записи (`.optional()`) и не делает колонку обязательной. Обязательную колонку с default на input можно опустить, но нельзя передать `null`.

**3. `src/schemas/prisma.schema.ts`**

Каждая модель на `prismaInput` / `prismaOutput` — getter: первое чтение `prismaInput.user` строит валидаторы таблицы, дальше возвращается тот же экземпляр. Не разворачивайте `{ ...prismaInput }` — spread сразу читает все модели и отключает ленивую загрузку.

Без Json и без секретов можно пропустить файл:

```typescript
import { prismaInput, prismaOutput } from '@/generated/aomex/prisma';
```

Для формы Json производите нужную модель от generated и экспортируйте для маршрутов. Остальные модели берите по имени с generated — всю таблицу не разворачивайте:

```typescript
import { rule, type Validator } from '@aomex/common';
import {
  prismaInput as generatedInput,
  prismaOutput as generatedOutput,
  prismaEnum,
} from '@/generated/aomex/prisma';

const userProfile = rule.object({
  theme: rule.enum(['dark', 'light']).optional(),
  bio: rule.string().optional(),
});

declare global {
  namespace PrismaJson {
    type UserProfile = Validator.Infer<typeof userProfile>; // [!code highlight]
  }
}

export const userInput = generatedInput.user.extend({
  profile: userProfile.optional().nullable(),
});

export const userOutput = generatedOutput.user.extend({
  profile: userProfile.nullable(),
});

export {
  generatedInput as prismaInput,
  generatedOutput as prismaOutput,
  prismaEnum,
};
```

**4. Маршруты**

```typescript
import { nullToDbNull } from '@aomex/prisma';
import { body, response, Router } from '@aomex/web';
import { userInput, userOutput } from '@/schemas/prisma.schema';

export const router = new Router({ prefix: '/users' });

router.post('/', {
  mount: [
    body(userInput), // [!code highlight]
    response({
      statusCode: 201,
      content: userOutput,
    }),
  ],
  action: async (ctx) => {
    const data = nullToDbNull(ctx.body, ['profile']); // [!code highlight]
    const user = await createUser(data);
    ctx.send(201, user);
  },
});
```

Nullable Json (`profile Json?`): в HTTP `null` — «очистить», в Prisma нужен `Prisma.DbNull`. Прямой `create({ data: ctx.body })` может не совпасть. Перед записью `nullToDbNull` для перечисленных Json-полей:

```typescript
import { nullToDbNull } from '@aomex/prisma';

const data = nullToDbNull(ctx.body, ['profile']);
await prisma.user.create({ data });
```

Только перечисленные ключи: `null` → `DbNull`, остальное без изменений. Обычные nullable scalar (`String?`) в список не нужны.

## В транзакции снова ходить в исходный клиент: `withPrismaTransactionContext`

Интерактивная транзакция Prisma даёт `tx`. Если Service по-прежнему пишет через `import { prisma }`, запросы уходят на соединение **вне** транзакции — часть закоммитится, часть откатится. Обычно `tx` протаскивают по слоям.

Оберните клиент один раз в корне композиции через `withPrismaTransactionContext`. Пока идёт `$transaction`, обращение к моделям / `$queryRaw` через этот прокси попадает в **текущий транзакционный клиент** — `tx` вниз передавать не нужно.

```typescript
// src/services/prisma.service.ts
import { withPrismaTransactionContext } from '@aomex/prisma';
import { PrismaClient } from '@/generated/prisma/client';

const raw = new PrismaClient({/* adapter… */});
export const prisma = withPrismaTransactionContext(raw); // [!code highlight]
```

Транзакции открывайте как обычно. Раньше `tx` тащили в каждый Service; после обёртки в колбэке достаточно модульного `prisma` (вложенный import того же экспорта попадёт в ту же транзакцию):

```typescript
import { prisma } from '@/services/prisma.service';
import { chargeWallet } from '@/services/wallet.service';

await prisma.$transaction(async (tx) => {
  await tx.order.create({ data: order }); // [!code --]
  await chargeWallet(tx, userId); // [!code --]
  await prisma.order.create({ data: order }); // [!code ++]
  await chargeWallet(userId); // [!code ++]
});
```

⚠️ Не откладывайте запись в БД через `setTimeout` внутри колбэка транзакции: работа попала в async-контекст при регистрации, и после возврата колбэка всё ещё привязана к **той** транзакции — момент коммита и границы ошибок становятся неочевидными. Пишите с `await` внутри колбэка:

```typescript
await prisma.$transaction(async () => {
  await prisma.order.create({ data: order });
  // [!code --]
  setTimeout(() => {
    void prisma.auditLog.create({ data: { orderId: order.id } }); // [!code --]
  }, 0); // [!code --]
  await prisma.auditLog.create({ data: { orderId: order.id } }); // [!code ++]
});
```

⚠️ В уже открытой транзакции нельзя снова передать **массив**; вложенность только колбэком:

```typescript
await prisma.$transaction(async () => {
  // [!code --]
  await prisma.$transaction([
    prisma.order.update({ ... }), // [!code --]
    prisma.wallet.update({ ... }), // [!code --]
  ]); // [!code --]
  // [!code ++]
  await prisma.$transaction(async () => {
    await prisma.order.update({ ... }); // [!code ++]
    await prisma.wallet.update({ ... }); // [!code ++]
  }); // [!code ++]
});
```

## Конфликт уникальности: `prismaUniqueConstraint`

Когда create / update бьётся о уникальный ключ, Prisma бросает `P2002`; в тексте часто поля, таблица и даже чувствительные фрагменты. Отдавать это клиенту как есть — и неудобно, и небезопасно.

Повесьте `prismaUniqueConstraint()`: всплывающий наружу `P2002` станет `PrismaUniqueConstraintError` — HTTP **409**, `expose: true`, фиксированный текст (по умолчанию «Запись уже существует» или ваша строка). Исходная ошибка Prisma остаётся в `cause`. Остальные ошибки пробрасываются как были.

```typescript
import { prismaUniqueConstraint } from '@aomex/prisma';
import { body, response, Router } from '@aomex/web';
import { userInput, userOutput } from '@/schemas/prisma.schema';

export const router = new Router({
  prefix: '/users',
  mount: [prismaUniqueConstraint()], // [!code highlight]
});

router.post('/', {
  mount: [
    body(userInput),
    response({
      statusCode: 201,
      content: userOutput,
    }),
    response({ statusCode: 409 }), // [!code highlight]
  ],
  action: async (ctx) => {
    const user = await prisma.user.create({ data: ctx.body });
    ctx.send(201, user);
  },
});
```

Свой текст — строкой; пустая строка тоже используется как есть, без отката к умолчанию:

```typescript
mount: [prismaUniqueConstraint('Email уже занят')],
```

Обрабатывается только **продолживший всплывать** `P2002`. Если action / Service поймал ошибку в `try/catch`, middleware её не увидит.

Самим проверить уникальный конфликт — `isDuplicateKey` (по `name` и `code === 'P2002'`, без `instanceof`, чтобы не ломаться на нескольких копиях `@prisma/client`). После переписывания middleware — `instanceof PrismaUniqueConstraintError`; `isDuplicateKey` его **не** узнаёт:

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from '@aomex/prisma';

try {
  await prisma.user.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    // свой текст / бизнес-результат; перехват скрывает конфликт от middleware
    throw new PrismaUniqueConstraintError('Email уже занят', error);
  }
  throw error;
}
```

Чтобы 409 попал в OpenAPI, явно объявите `response({ statusCode: 409 })` как выше (можно заимствовать форму глобального [formatError](/ru/web/errors)).

## Типы маршрута, omit / extend

- После `body(userInput)` у `ctx.body.profile` ожидается `{ theme?, bio? } | null | undefined`, не голый JsonValue.
- `PrismaJson.UserProfile` и `userProfile` — **один** `rule.object`, объявление через `Validator.Infer<typeof userProfile>`, без второго interface.
- `generatedInput.user.pick('name', 'profile')`, `partial()` сужают поля для PATCH.

Скрыть поля при создании, проверить пароль — `omit` / `extend` в бизнес-слое. Снова не разворачивайте всю таблицу:

```typescript
export const userInput = generatedInput.user // [!code focus:6]
  .omit('id', 'created_at', 'updated_at')
  .extend({
    password: rule.string().length({ min: 8 }),
    profile: userProfile.optional().nullable(),
  });

export const userOutput = generatedOutput.user.omit('password').extend({
  profile: userProfile.nullable(),
});
```

## После изменения схемы

| Шаг                          | Когда менять                           |
| ---------------------------- | -------------------------------------- |
| `generator aomex` output     | Путь generated ≠ шаблон                |
| `/// [TypeName]`             | Новое Json с именованным Client-типом  |
| `userProfile` + `PrismaJson` | На каждую новую форму Json             |
| `omit` / `extend`            | Generated слишком широкий / `password` |
| `prisma generate`            | После правок `schema.prisma`           |

| Экспорт                        | В маршрутах                                                          |
| ------------------------------ | -------------------------------------------------------------------- |
| `prismaInput`                  | Берите getter модели, напр. `prismaInput.user`; без spread           |
| `prismaOutput`                 | `response({ content })`; тоже по модели                              |
| `prismaEnum`                   | `rule.enum` как enum таблицы                                         |
| `nullToDbNull`                 | Перед записью nullable Json                                          |
| `withPrismaTransactionContext` | Обернуть `PrismaClient`, чтобы доступ в tx шёл в текущую транзакцию  |
| `prismaUniqueConstraint`       | На router / app: всплывающий `P2002` → фиксированный 409             |
| `isDuplicateKey`               | Сырой уникальный конфликт Prisma (не после переписывания middleware) |
| `PrismaUniqueConstraintError`  | 409 от middleware; после переписывания — `instanceof`                |

Enum в Prisma → массивы в `prismaEnum`. В маршруте предпочитайте generated, не копируйте литералы:

```typescript
// enum Language { Typescript Javascript … } в schema.prisma
import { body, Router } from '@aomex/web';
import { prismaInput, prismaEnum } from '@/generated/aomex/prisma';
import { rule } from '@aomex/common';

export const router = new Router({ prefix: '/users' });

router.patch('/:id/lang', {
  mount: [
    body({
      lang: rule.enum(prismaEnum.Language),
    }),
    // или body(prismaInput.user.pick('lang')),
  ],
  action: async (ctx) => {
    await updateUserLang(ctx.params.id, ctx.body.lang);
    ctx.send({ ok: true });
  },
});
```

Схемы из маршрутов попадают в [OpenAPI](/ru/openapi/); после схемы/Json: `prisma generate` → проверить производные → [Генерация OpenAPI](/ru/openapi/). Без generate типы устареют.

Генерация и `nullToDbNull` / обёртка транзакции в `WebApp.mount` не нужны. Чтобы свернуть уникальный конфликт в 409, повесьте `prismaUniqueConstraint()` на router или app.

## См. также

- [Официальная документация Prisma ORM 7](https://www.prisma.io/docs/orm/v7)
- [Валидаторы](/ru/validators/)
- [Drizzle](/ru/orm/drizzle)
- [Mongoose](/ru/orm/mongoose)
- [Обработка ошибок](/ru/web/errors)
- [Генерация OpenAPI](/ru/openapi/)
