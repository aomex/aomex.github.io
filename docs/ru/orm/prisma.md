---
outline: deep
---

# Prisma

[Prisma](https://www.prisma.io/docs/orm/v7) — TypeScript ORM. Таблицы и связи объявляешь в `prisma/schema.prisma`, запускаешь `prisma generate`, получаешь типизированный Client, затем этим Client читаешь, пишешь и мигрируешь. Эта страница следует Prisma 7. `@aomex/prisma` требует `prisma` / `@prisma/client` `>=7.5.0 <8`. Как создавать таблицы, мигрировать и запрашивать через Client: [документация Prisma ORM 7](https://www.prisma.io/docs/orm/v7).

Если таблицы уже объявлены в Prisma, а HTTP-вход и выход всё ещё требуют второй рукописный валидатор, смена колонки разъезжается в двух местах. При `prisma generate` пакет `@aomex/prisma` дополнительно генерирует `prismaInput` / `prismaOutput` / `prismaEnum`. Если Json нет и прятать поля не нужно, маршруты могут импортировать сгенерированный файл по имени модели; чтобы ужесточить Json или спрятать пароль, на бизнес-стороне сделай `omit` / `extend` и отдай эти формы в `body()` / `response()`.

Иди в порядке ниже: поставь зависимости, объяви таблицу `article`, сгенерируй Client, повесь `/articles`. Когда всё пройдёт, браузер откроет этот адрес и покажет JSON; пустая база — `[]`, успешное создание — **201**. Создание, которое упирается в уникальный ключ, показывает **409** и фиксированный текст. Если ещё нет запускаемого проекта aomex, сначала пройди [быструю установку](/ru/starting/installation). Если маршруты, `body()` и `response()` ещё незнакомы, сначала смотри [маршруты API](/ru/web/router) · [тело запроса](/ru/web/body) · [ограничение ответа](/ru/web/response). Если при создании проекта ты выбрал Prisma, файлы ниже часто уже на месте. Локально или в Docker ещё нужна MySQL; строку подключения позже запишешь в `DATABASE_URL` в `.env`.

## Установи Prisma

Выполни из **корня проекта**:

```bash
pnpm add @aomex/prisma @prisma/client @prisma/adapter-mariadb
pnpm add -D prisma
```

Если в таблице есть Json-поля и ты хочешь, чтобы Prisma Client видел реальную форму, поставь ещё генератор типов Json (dev-зависимость):

```bash
pnpm add -D prisma-json-types-generator
```

`@prisma/adapter-mariadb` — драйверный адаптер, которым Prisma 7 ходит в MySQL / MariaDB. Для PostgreSQL и других баз смени адаптер и способ подключения по [документации Prisma](https://www.prisma.io/docs/orm/v7). Неверный адаптер даёт ошибку соединения при старте или «драйвер не найден».

## Объяви таблицы и генераторы

Открой (нет — создай) `prisma/schema.prisma`. `generator client` генерирует Prisma Client; `generator aomex` генерирует валидаторы aomex; при Json добавь `generator json`. `/// [ArticleTags]` пиши строкой **выше** Json-поля, для json-генератора: в Client `tags` соответствует `PrismaJson.ArticleTags`, который ты объявишь позже.

```prisma
datasource db {
  provider     = "mysql"
  relationMode = "prisma"
}

generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

generator json {
  provider  = "prisma-json-types-generator"
  namespace = "PrismaJson"
}

generator aomex {
  provider = "aomex-prisma"
  output   = "../src/generated/aomex/prisma" // [!code highlight]
}

model article {
  id         Int      @id @default(autoincrement())
  title      String
  content    String   @db.Text
  summary    String?
  published  Boolean  @default(false)
  /// [ArticleTags] // [!code highlight]
  tags       Json?
  created_at DateTime @default(now())
  updated_at DateTime @default(now()) @updatedAt()
}
```

Prisma 7 не кладёт строку подключения в `schema.prisma`; она живёт в `prisma.config.ts` в корне проекта. Нет файла — создай:

```typescript
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
```

Смени `DATABASE_URL` в `.env` на свою базу, например:

```bash
DATABASE_URL=mysql://root:abcde@localhost:3306/snapshot-demo
```

`output` у `generator aomex` должен совпадать с путём import на бизнес-стороне. Умолчание скаффолда — `src/generated/aomex/prisma`. Сменил каталог, но не import — компиляция модуль не найдёт.

## Сгенерируй Client и создай таблицы локально

По-прежнему из корня проекта:

```bash
npx prisma generate
```

При успехе появятся:

- `src/generated/prisma/`: Prisma Client
- `src/generated/aomex/prisma/`: `prismaInput` / `prismaOutput` / `prismaEnum`

Эти два каталога руками не правь. После смены таблицы снова запусти `generate`. Скаффолд `pnpm start` обычно сначала гоняет generate.

Для первого локального создания таблиц можно:

```bash
npx prisma db push
```

Или по официальной документации пройти `prisma migrate`. Если база не поднята или `DATABASE_URL` неверный, этот шаг упадёт, и последующие API тоже не прочитают данные.

В сгенерированном выводе **nullable смотрит только на `?` у поля**. Например `summary String?` и `tags Json?`: даже если у других колонок есть `@default`, nullable-колонки в input / output всё ещё `.nullable()`. `@default` только позволяет **записи** опустить поле (`.optional()`); колонку не-nullable он не делает. Обязательная колонка со значением по умолчанию (например `published Boolean @default(false)`) при записи может быть опущена, но нельзя прислать `null`.

## Оберни Client и экспортируй

Создай или открой `src/services/prisma.service.ts`. В корне композиции `new PrismaClient`, оберни `withPrismaTransactionContext` и экспортируй. Позже, когда откроешь транзакцию, Service продолжит пользоваться этим `prisma`; клиента транзакции по слоям передавать не нужно. Использование — в разделе «В транзакции продолжай пользоваться исходным клиентом» ниже.

```typescript
// src/services/prisma.service.ts
import { registerLifecycle } from "@aomex/common";
import { withPrismaTransactionContext } from "@aomex/prisma";
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { configs } from "@/configs";

const parsed = new URL(configs.database);
const adapter = new PrismaMariaDb({
  host: parsed.hostname,
  port: parseInt(parsed.port || "3306", 10),
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
  database: decodeURIComponent(parsed.pathname.slice(1)),
  connectionLimit: configs.runtime === "cli" ? 10 : 40,
  acquireTimeout: 10_000,
  allowPublicKeyRetrieval: true,
});

const client = new PrismaClient({
  adapter,
  log: ["warn", "error"],
});

export const prisma = withPrismaTransactionContext(client); // [!code highlight]

await registerLifecycle({
  onInit: () => {
    return prisma.$connect();
  },
  onDestroy: () => {
    return prisma.$disconnect();
  },
});
```

`configs.database` берётся из `DATABASE_URL`. Без `src/configs` можно временно написать `process.env.DATABASE_URL`. Обёртка должна случиться до экспорта: если бизнес сам сделает `new PrismaClient`, запись в транзакции через этот новый экземпляр не войдёт в текущую транзакцию.

## Когда нет Json и прятать нечего

Каждая модель на `prismaInput` / `prismaOutput` берётся по имени: первое чтение `prismaInput.article` генерирует валидаторы этой таблицы; последующие чтения возвращают тот же объект. Не пиши `{ ...prismaInput }`, чтобы развернуть всю карту — spread сразу читает каждую модель.

Без Json и чувствительных полей маршрут может ссылаться так:

```typescript
import { prismaInput, prismaOutput } from "@/generated/aomex/prisma";

body(prismaInput.article);
response({ statusCode: 201, content: prismaOutput.article });
```

Пример статьи ниже на этой странице имеет `tags Json?`, поэтому на бизнес-стороне выводится ещё один слой.

## Выровняй форму Json

Json-колонки в сгенерированном выводе по умолчанию свободные (и объект, и массив проходят). Чтобы зафиксировать «массив строк», выведи в `src/schemas/article.schema.ts`. `PrismaJson.ArticleTags` нужно объявить через `Validator.Infer` того же правила; второй interface руками не пиши.

```typescript
// src/schemas/article.schema.ts
import {
  prismaInput,
  prismaOutput,
  prismaEnum,
} from "@/generated/aomex/prisma";
import { rule, type Validator } from "@aomex/common";

const tags = rule.array(rule.string());

const input = prismaInput.article
  .extend("tags", () => {
    // [!code highlight]
    return tags.nullable();
  })
  .extend("title", (v) => {
    return v.trim().length({ min: 5, max: 50 });
  })
  .extend("summary", (v) => {
    return v.trim().length({ max: 200 });
  });

const output = prismaOutput.article.extend("tags", () => {
  return tags.nullable();
});

export const articleResponse = output;

export const articleCreateBody = input.pick(
  "title",
  "content",
  "summary",
  "published",
  "tags",
);

export const articleUpdateBody = articleCreateBody.partial();

export { prismaInput, prismaOutput, prismaEnum };

declare global {
  namespace PrismaJson {
    type ArticleTags = Validator.Infer<typeof tags>; // [!code highlight]
  }
}
```

На create API `ctx.body.title` уже обрезанная строка; `tags` может быть только `string[] | null | undefined`. Если забыл `extend` для выравнивания, HTTP почти любой Json POST-нет, а Client пользуется именованным типом — типы и рантайм разъедутся.

Другие модели продолжай брать по имени, например `prismaInput.user`. Цепочки `pick` / `omit` / `partial`: [производные schema](/ru/validators/schema).

## Перед записью переведи nullable Json в database null

Nullable Json (например `tags Json?`) на стороне HTTP / проверки использует JS `null` как «очистить это поле». Prisma пишет nullable Json как database null; `create({ data: ctx.body })` как есть часто не совпадает. Перед вставкой вызови `nullToDbNull` на перечисленных полях: значение `null` становится database null Prisma; остальные ключи остаются как есть. Nullable не-Json скаляры (например `String?`) в этот список не входят.

```typescript
import { nullToDbNull } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

const data = nullToDbNull(ctx.body, ["tags"]);
await prisma.article.create({ data });
```

## Повесь /articles и прочитай данные

Создай `src/routers/article.router.ts`. `routers('./src/routers')` сканирует этот каталог; файлы называй `*.router.ts` и экспортируй `router`.

```typescript
// src/routers/article.router.ts
import { rule } from "@aomex/common";
import { nullToDbNull } from "@aomex/prisma";
import { body, params, response, Router } from "@aomex/web";
import {
  articleCreateBody,
  articleResponse,
  articleUpdateBody,
} from "@/schemas/article.schema";
import { prisma } from "@/services/prisma.service";

export const router = new Router({
  prefix: "/articles",
});

router.get("/", {
  mount: [
    response({
      statusCode: 200,
      content: rule.array(articleResponse),
    }),
  ],
  action: async (ctx) => {
    const articles = await prisma.article.findMany({
      orderBy: { id: "desc" },
    });
    ctx.send(articles);
  },
});

router.post("/", {
  // [!code focus:15]
  mount: [
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
  ],
  action: async (ctx) => {
    const article = await prisma.article.create({
      data: nullToDbNull(ctx.body, ["tags"]),
    });
    ctx.send(201, article);
  },
});

router.get("/:id", {
  mount: [
    params({ id: rule.int() }),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: "Статья не найдена" }),
  ],
  action: async (ctx) => {
    const article = await prisma.article.findUnique({
      where: { id: ctx.params.id },
    });
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});

router.patch("/:id", {
  mount: [
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: "Статья не найдена" }),
  ],
  action: async (ctx) => {
    const exists = await prisma.article.findUnique({
      where: { id: ctx.params.id },
    });
    if (!exists) {
      return ctx.throw(404);
    }
    const article = await prisma.article.update({
      where: { id: ctx.params.id },
      data: nullToDbNull(ctx.body, ["tags"]),
    });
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
  -d '{"title":"hello prisma","content":"first article","tags":["aomex"]}'
```

При успехе статус **201**, в теле есть `id`, `title`, `tags` и т.д. Снова открой `/articles`; в списке должна быть только что созданная статья. `title` короче 5 символов вернёт **422** и в базу не запишется. Если база недоступна, `pnpm start` или первый запрос упадут.

## Спрячь поля, которым не место на входе и выходе

На create не давай клиенту слать `id` и `created_at`; на выходе не отдавай пароль. На бизнес-стороне сделай `omit` / `extend` у объекта, **взятого по имени**. Снова не разворачивай всю таблицу.

Пусть в таблице ещё есть колонка `password`; можно вывести так:

```typescript
import { prismaInput, prismaOutput } from "@/generated/aomex/prisma";
import { rule } from "@aomex/common";

export const userInput = prismaInput.user // [!code focus:5]
  .omit("id", "created_at", "updated_at")
  .extend({
    password: rule.string().length({ min: 8 }),
  });

export const userOutput = prismaOutput.user.omit("password");
```

Маршрут по-прежнему `body(userInput)` и `response({ content: userOutput })`. Если забыл `omit('password')`, список отдаст хеши паролей в браузер.

## Для enum таблиц используй prismaEnum

Когда в таблице есть Prisma `enum`, `prisma generate` экспортирует одноимённый константный массив на `prismaEnum`. На маршруте используй так же, как рукописный `rule.enum(['a', 'b'])` — предпочитай сгенерированное значение; литералы снова не копируй.

```typescript
// в schema.prisma есть enum Language { Typescript Javascript }
import { body, Router } from "@aomex/web";
import { prismaEnum } from "@/generated/aomex/prisma";
import { rule } from "@aomex/common";

export const router = new Router({ prefix: "/users" });

router.patch("/:id/lang", {
  mount: [
    body({
      lang: rule.enum(prismaEnum.Language), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    await updateUserLang(ctx.params.id, ctx.body.lang);
    ctx.send({ ok: true });
  },
});
```

Когда меняешь только одно enum-поле, можно и `body(prismaInput.user.pick('lang'))`. Если сменил enum в schema, но забыл `prisma generate`, `prismaEnum.Language` останется старым списком. `updateUserLang` выше замени своей функцией записи.

## В транзакции продолжай пользоваться исходным клиентом

Когда Prisma открывает транзакцию, колбэк даёт клиента транзакции. Если Service по-прежнему `import { prisma }` для записи, но использует **необёрнутый** клиент, запись уйдёт вне транзакции — половина закоммитится, половина откатится. Обычный подход — тащить клиента транзакции в каждый Service.

После того как экспорт уже обёрнут `withPrismaTransactionContext`: пока идёт `$transaction`, доступ к моделям через модульный `prisma` автоматически входит в **текущую транзакцию**. Внутри транзакции продолжай пользоваться модульным клиентом; `tx` передавать не нужно. Клиентом из аргумента колбэка тоже можно пользоваться, но Service, который `import`ит тот же `prisma`, всё равно войдёт в транзакцию.

```typescript
import { prisma } from "@/services/prisma.service";
import { chargeWallet } from "@/services/wallet.service";

await prisma.$transaction(async () => {
  await prisma.order.create({ data: order }); // [!code highlight]
  await chargeWallet(userId);
});
```

Внутри `chargeWallet` по-прежнему `import { prisma }` для записи; в сигнатуре функции `tx` нет.

::: warning
Не используй `setTimeout` в колбэке транзакции, чтобы отложить запись до после возврата колбэка. Колбэк уже закончился; транзакция могла уже закоммититься или откатиться, и отложенную запись трудно контролировать. Запись делай `await` внутри колбэка.
:::

```typescript
await prisma.$transaction(async () => {
  await prisma.order.create({ data: order });
  await prisma.auditLog.create({ data: { orderId: order.id } });
});
```

Внутри уже открытой транзакции не передавай **массив** в `$transaction`. Вложенные вызовы продолжай через колбэк:

```typescript
await prisma.$transaction(async () => {
  await prisma.$transaction(async () => {
    // [!code highlight]
    await prisma.order.update({
      where: { id: orderId },
      data: { paid: true },
    });
    await prisma.wallet.update({
      where: { userId },
      data: { balance: nextBalance },
    });
  });
});
```

Пока транзакция идёт, не вызывай `$disconnect` и не закрывай пул соединений. Каждый `PrismaClient` оборачивай отдельно; бизнес-код всегда `import`ит тот, что экспортирован из корня композиции.

## Преврати конфликты уникальных ключей в 409

Когда create или update упирается в unique constraint, Prisma бросает, и текст часто содержит имена полей и таблиц. Пускать это к клиенту и некрасиво, и небезопасно.

Вешай `prismaUniqueConstraint()` на маршруты, которые пишут в базу: на этой странице это `POST /` и `PATCH /:id`. Если обновление идёт через PUT, вешай на PUT. GET только читает, уникальный ключ не заденет, вешать не нужно. Если повесить на `Router({ mount })`, слой обернёт каждый маршрут в этом файле, включая GET. Такие конфликты, которые продолжают всплывать, станут фиксированной ошибкой. Клиент видит HTTP **409**, текст по умолчанию «Запись уже существует» (или строка, которую ты передашь). Другие ошибки продолжают всплывать как есть.

Открой `src/routers/article.router.ts`, который ты написал выше на этой странице, и измени так. Минус — прежние строки, плюс — новые:

```typescript
// src/routers/article.router.ts
import { rule } from "@aomex/common";
import { nullToDbNull } from "@aomex/prisma"; // [!code --]
import { nullToDbNull, prismaUniqueConstraint } from "@aomex/prisma"; // [!code ++]
import { body, params, response, Router } from "@aomex/web";
import {
  articleCreateBody,
  articleResponse,
  articleUpdateBody,
} from "@/schemas/article.schema";
import { prisma } from "@/services/prisma.service";

export const router = new Router({
  prefix: "/articles",
});

router.get("/", {
  mount: [
    response({
      statusCode: 200,
      content: rule.array(articleResponse),
    }),
  ],
  action: async (ctx) => {
    const articles = await prisma.article.findMany({
      orderBy: { id: "desc" },
    });
    ctx.send(articles);
  },
});

router.post("/", {
  mount: [
    prismaUniqueConstraint(), // [!code ++]
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }), // [!code ++]
  ],
  action: async (ctx) => {
    const article = await prisma.article.create({
      data: nullToDbNull(ctx.body, ["tags"]),
    });
    ctx.send(201, article);
  },
});

router.get("/:id", {
  mount: [
    params({ id: rule.int() }),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: "Статья не найдена" }),
  ],
  action: async (ctx) => {
    const article = await prisma.article.findUnique({
      where: { id: ctx.params.id },
    });
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});

router.patch("/:id", {
  mount: [
    prismaUniqueConstraint(), // [!code ++]
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: "Статья не найдена" }),
    response({ statusCode: 409 }), // [!code ++]
  ],
  action: async (ctx) => {
    const exists = await prisma.article.findUnique({
      where: { id: ctx.params.id },
    });
    if (!exists) {
      return ctx.throw(404);
    }
    const article = await prisma.article.update({
      where: { id: ctx.params.id },
      data: nullToDbNull(ctx.body, ["tags"]),
    });
    ctx.send(article);
  },
});
```

Чтобы сменить публичный текст, передай строку. Пустая строка используется как ты её передал; к фразе по умолчанию не откатывается. Так же вешай на POST / PATCH (или PUT):

```typescript
router.post("/", {
  mount: [
    prismaUniqueConstraint("Заголовок уже занят"),
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }),
  ],
  action: async (ctx) => {
    const article = await prisma.article.create({
      data: nullToDbNull(ctx.body, ["tags"]),
    });
    ctx.send(201, article);
  },
});
```

Обрабатываются только конфликты, которые **продолжают всплывать**. Если action / Service поймали их через `try/catch`, этот middleware их не увидит.

Чтобы в бизнес-коде проверить, сырой ли это unique-конфликт, используй `isDuplicateKey`. После того как middleware переписал ошибку, используй `instanceof PrismaUniqueConstraintError` — `isDuplicateKey` не считает её сырым конфликтом:

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

try {
  await prisma.article.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    throw new PrismaUniqueConstraintError("Заголовок уже занят", error);
  }
  throw error;
}
```

Чтобы OpenAPI показал 409, явно объяви `response({ statusCode: 409 })`, как выше. Форму ошибки можно взять из глобального [формата ошибок](/ru/web/errors). Без middleware unique-конфликт может стать 500 и выпустить текст базы наружу.

Сгенерированные валидаторы, `nullToDbNull` и обёртку транзакций не нужно вешать на `WebApp.mount`. Чтобы unique-конфликты стали 409, вешай `prismaUniqueConstraint()` на пишущие POST / PATCH (или PUT).

## Какие файлы трогать после смены таблицы

| Что изменил                                          | Что сделать дальше                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| добавить или убрать колонки в `prisma/schema.prisma` | `npx prisma generate`, затем проверить `pick` / `extend` на бизнес-стороне      |
| добавить Json и нужен именованный тип                | строкой выше поля напиши `/// [TypeName]`, и дополни `PrismaJson` + правило     |
| путь генерации отличается от скаффолда               | смени `output` у `generator aomex`, бизнес-import тоже смени                    |
| спрятать `password`, ужесточить длину заголовка      | `omit` / `extend` на бизнес-стороне; маршруты импортируют производный результат |
| schema на маршруте изменилась                        | снова запусти [генерацию OpenAPI](/ru/openapi/)                                 |

Если сменил таблицу и забыл generate, типы всё ещё старые, и производные пункты могут не совпасть с новыми полями. Schema, на которые ссылаются маршруты, попадают в OpenAPI.

Именованные типы Json: [prisma-json-types-generator](https://github.com/arthurfiorette/prisma-json-types-generator). Две другие ORM: [Drizzle](/ru/orm/drizzle) · [Mongoose](/ru/orm/mongoose).
