---
outline: deep
---

# Prisma

На границе HTTP не пускать «мусор» в БД и не вести вторую ручную schema под таблицы. `@aomex/prisma` при `prisma generate` сразу экспортирует `prismaInput` / `prismaOutput` / `prismaEnum`. Без переопределений роут может импортировать generated; чтобы ужать Json или скрыть password — `omit` / `extend` на стороне бизнеса, затем передать в body() / response().

Json в таблице по умолчанию в generated широкий; чтобы типы Client и проверка запроса совпали, идите по **полной цепочке Json** ниже.

```bash
pnpm add @aomex/prisma
# Именованные Json-типы в Prisma Client (dev-зависимость):
pnpm add -D prisma-json-types-generator
```

1. В schema.prisma повесить generator aomex (и опционально generator json)
2. Запустить prisma generate
3. При Json / чувствительных полях — вывести schema на бизнес-стороне + объявить PrismaJson
4. На роуте: body(prismaInput.user), response({ content: prismaOutput.user })

## Полная цепочка Json

**1. schema.prisma**

```prisma
generator client {
  provider = "prisma-client-js"
}

generator aomex {
  provider = "aomex-prisma"
  // В скаффолде часто: output = "../src/generated/aomex/prisma"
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

`/// [UserProfile]` для json-генератора: в Client поле profile соответствует `PrismaJson.UserProfile` ниже.

**2. Генерация**

```bash
npx prisma generate
```

Не правьте вручную `src/generated/aomex/prisma*`. В шапке файла тоже есть пример import.

**3. `src/schemas/prisma.schema.ts`**

Без Json и чувствительных полей этот файл можно пропустить — на роуте напрямую:

```typescript
import { prismaInput, prismaOutput } from '@/generated/aomex/prisma';
```

Чтобы выровнять форму Json, выведите из generated и реэкспортируйте для единого импорта роутов:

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

export const prismaInput = {
  ...generatedInput,
  user: generatedInput.user.extend({
    profile: userProfile.optional().nullable(),
  }),
};

export const prismaOutput = {
  ...generatedOutput,
  user: generatedOutput.user.extend({
    profile: userProfile.nullable(),
  }),
};

export { prismaEnum };
```

**4. Роут**

```typescript
import { nullToDbNull } from '@aomex/prisma';
import { body, response, Router } from '@aomex/web';
import { prismaInput, prismaOutput } from '@/schemas/prisma.schema';

export const router = new Router({ prefix: '/users' });

router.post('/', {
  mount: [
    body(prismaInput.user), // [!code highlight]
    response({
      statusCode: 201,
      content: prismaOutput.user,
    }),
  ],
  action: async (ctx) => {
    const data = nullToDbNull(ctx.body, ['profile']); // [!code highlight]
    const user = await createUser(data);
    ctx.send(201, user);
  },
});
```

Nullable Json (например `profile Json?`) при записи: JS `null` со стороны HTTP/валидации значит «очистить поле», Prisma ждёт `Prisma.DbNull` — прямой `create({ data: ctx.body })` часто не совпадает. Перед БД вызовите `nullToDbNull` для nullable Json-полей:

```typescript
import { nullToDbNull } from '@aomex/prisma';

const data = nullToDbNull(ctx.body, ['profile']);
await prisma.user.create({ data });
```

Меняются только перечисленные поля: `null` → `DbNull`, остальные ключи как есть. Не-Json nullable-скаляры (например `String?`) в этот список не кладите.

## Типы роута и omit / extend

- После body(prismaInput.user) profile должен быть `{ theme?, bio? } | null | undefined`, а не голый JsonValue.
- PrismaJson.UserProfile и rule userProfile — **один** rule.object; объявляйте через `Validator.Infer<typeof userProfile>`, не два interface.
- Цепочки вроде `prismaInput.user.pick('name', 'profile')` и `partial()` сужают подмножество полей — удобно для PATCH.

Создание пользователя: скрыть поля, длина password — `omit` / `extend` на бизнес-стороне от generated:

```typescript
export const prismaInput = {
  ...generatedInput,
  user: generatedInput.user // [!code focus:6]
    .omit('id', 'created_at', 'updated_at')
    .extend({
      password: rule.string().length({ min: 8 }),
      profile: userProfile.optional().nullable(),
    }),
};

export const prismaOutput = {
  ...generatedOutput,
  user: generatedOutput.user.omit('password').extend({
    profile: userProfile.nullable(),
  }),
};
```

## После смены схемы и экспорты

| Шаг                          | Когда обычно трогаете                        |
| ---------------------------- | -------------------------------------------- |
| `generator aomex` output     | Путь генерации не как в скаффолде            |
| `/// [TypeName]`             | Новое Json-поле и именованный тип в Client   |
| `userProfile` + `PrismaJson` | Пара на каждую форму Json                    |
| Бизнес-`omit` / `extend`     | generated слишком широкий / скрыть `password` |
| `prisma generate`            | После каждого изменения `schema.prisma`      |

| Экспорт        | Типичное использование на роуте                            |
| -------------- | ---------------------------------------------------------- |
| `prismaInput`  | `body()`, иногда `pick` / `partial`                        |
| `prismaOutput` | `response({ content })`                                    |
| `prismaEnum`   | `rule.enum` вровень с enum таблицы                         |
| `nullToDbNull` | Перед записью nullable Json: JS `null` → `DbNull`          |

Schema Prisma с роутов попадает в [OpenAPI](/ru/openapi/); после смены таблицы или Json: prisma generate → проверить производные → [сгенерировать OpenAPI](/ru/openapi/). Без generate типы старые, производные могут не совпасть с новыми полями.

Пакет **не** HTTP-middleware — не вешайте на `WebApp.mount`.

## Связанное

- [Обзор валидаторов](/ru/validators/)
- [Генерация OpenAPI](/ru/openapi/)
