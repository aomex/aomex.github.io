---
outline: deep
---

# Prisma

Prisma 是一套 TypeScript ORM：你在 `prisma/schema.prisma` 裡宣告模型和關係，跑 `prisma generate` 得到帶型別的 Client，用來查庫、改庫、做遷移。本頁按 Prisma 7 寫（`@aomex/prisma` 要求 `prisma` / `@prisma/client` 為 `>=7.5.0 <8`）。建表、遷移和 Client 用法見 [Prisma ORM 7 官方文件](https://www.prisma.io/docs/orm/v7)。

在 HTTP 邊界攔住「亂寫進庫」的資料，又不想手寫和表結構兩份 schema。`@aomex/prisma` 會在 `prisma generate` 時直接匯出 `prismaInput` / `prismaOutput` / `prismaEnum`。無覆蓋時路由可從生成檔案引用；要收緊 Json、藏密碼時，在業務側 `omit` / `extend` 派生後再給 body() / response() 用。

表裡的 Json 欄位，生成物預設很寬鬆；若要 Client 型別和請求校驗一致，走下面 **Json 對齊全流程**。

```bash
pnpm add @aomex/prisma
# Json 進 Prisma Client 具名型別時（開發依賴）：
pnpm add -D prisma-json-types-generator
```

1. 在 `prisma/schema.prisma` 掛 generator aomex（和可選的 generator json）
2. 跑 prisma generate
3. 有 Json / 敏感欄位時，在業務側派生 schema + 宣告 PrismaJson
4. 路由上 body(prismaInput.user)、response({ content: prismaOutput.user })

## Json 對齊全鏈路

**1. `prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

generator aomex {
  provider = "aomex-prisma"
  // 生成物目錄；與腳手架不一致時顯式指定，業務側 import 路徑跟著改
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

`/// [UserProfile]` 給 json 生成器看：Client 裡 profile 會對應你下面宣告的 `PrismaJson.UserProfile`。

**2. 生成**

```bash
npx prisma generate
```

勿手改 `src/generated/aomex/prisma*`。生成檔案頂部註釋也會提示怎麼 import。

生成物裡，**可空只看欄位上的 `?`**：即使寫了 `@default`，可空列在 input / output 仍帶 `.nullable()`。`@default` 只讓寫入可省略（`.optional()`），不會把列變成不可空。必填且有預設的列，input 可省略、不可為 `null`。

**3. `src/schemas/prisma.schema.ts`**

`prismaInput` / `prismaOutput` 上每個模型都是 getter：第一次讀 `prismaInput.user` 才建該表的校驗規則，之後再讀仍是同一份。不要 `{ ...prismaInput }` 整表攤開——展開會立刻讀遍所有模型，懶載入就失效了。

無 Json、無敏感欄位時，可跳過本檔案，路由直接：

```typescript
import { prismaInput, prismaOutput } from '@/generated/aomex/prisma';
```

要對齊 Json 形狀時，從生成物按模型派生後再匯出，供路由統一引用。其它模型繼續從生成物按名取，不必攤開整表：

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

export { generatedInput as prismaInput, generatedOutput as prismaOutput, prismaEnum };
```

**4. 路由**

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

可空 Json（如 `profile Json?`）寫入時：HTTP / 校驗側的 JS `null` 表示「清掉欄位」，Prisma 要的是 `Prisma.DbNull`，直接 `create({ data: ctx.body })` 容易對不上。進庫前對可空 Json 欄位調一次 `nullToDbNull`：

```typescript
import { nullToDbNull } from '@aomex/prisma';

const data = nullToDbNull(ctx.body, ['profile']);
await prisma.user.create({ data });
```

只改你列出的欄位：值為 `null` 時換成 `DbNull`，其它鍵原樣留下。非 Json 的可空標量（如 `String?`）不必塞進這個列表。

## 事務裡繼續用原客戶端：withPrismaTransactionContext

Prisma 互動式事務的回撥會給你一個 `tx`。若業務 Service 仍 `import { prisma }` 去寫庫，查詢會落到**事務外**的連線上——半截已提交、半截回滾。通常要把 `tx` 一路傳下去。

組合根匯出客戶端時包一層 `withPrismaTransactionContext`：之後在 `$transaction` 進行期間，再通過這份代理訪問模型 / `$queryRaw`，會自動進**當前事務客戶端**，不必把 `tx` 層層下傳。

```typescript
// src/services/prisma.service.ts
import { withPrismaTransactionContext } from '@aomex/prisma';
import { PrismaClient } from '@/generated/prisma/client';

const raw = new PrismaClient({/* adapter… */});
export const prisma = withPrismaTransactionContext(raw); // [!code highlight]
```

業務裡照常開事務。以前要把 `tx` 一路傳進 Service；包過後回撥裡繼續用模組級 `prisma` 即可（內部再 import 同一份也會進事務）：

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

⚠️ 不要在事務回撥裡用 `setTimeout` 延後寫庫：登記時進了非同步上下文，回撥返回後跑起來仍綁在**當時**那筆事務上，提交時機和錯誤邊界都難控。寫庫在回撥裡 `await` 做完：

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

⚠️ 已開啟的事務裡不能再傳**陣列形式**；巢狀請用回撥：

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

## 唯一鍵衝突：prismaUniqueConstraint

建立 / 更新撞到唯一約束時，Prisma 會拋 `P2002`，原文常帶欄位名、表名甚至敏感片段。直接冒到客戶端既難看也不安全。

掛上 `prismaUniqueConstraint()`：下游繼續往外拋的 `P2002` 會被換成 `PrismaUniqueConstraintError`——HTTP **409**、`expose: true`、文案固定（預設「記錄已存在」，或你傳入的字串），原來的 Prisma 錯誤留在 `cause`。其它錯誤原樣繼續拋。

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

想改對外文案時傳字串；空串也會按你傳入的用，不會回落到預設句：

```typescript
mount: [prismaUniqueConstraint('郵箱已被佔用')],
```

只處理**繼續向外拋**的 `P2002`。action / Service 裡 `try/catch` 接住了就不會進這個中介軟體。

業務側自己判斷是否唯一衝突時用 `isDuplicateKey`（按錯誤的 `name` 與 `code === 'P2002'` 識別，不用 `instanceof`，避免多份 `@prisma/client` 對不上）。中介軟體改寫後的錯誤請用 `instanceof PrismaUniqueConstraintError`——`isDuplicateKey` **不會**認它：

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from '@aomex/prisma';

try {
  await prisma.user.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    // 自行換文案 / 返回業務結果；接住後中介軟體看不到這次衝突
    throw new PrismaUniqueConstraintError('郵箱已被佔用', error);
  }
  throw error;
}
```

OpenAPI 要露出 409，須像上面一樣用 `response({ statusCode: 409 })` 顯式宣告（可與全域性 [formatError](/zh-TW/web/errors) 借用錯誤形狀）。

## 路由型別與 omit / extend

- ctx.body 掛上 body(userInput) 後，profile 應是 { theme?, bio? } | null | undefined 這一檔，而不是裸 JsonValue。
- PrismaJson.UserProfile 與 userProfile 規則應來自**同一份** rule.object——用 `Validator.Infer<typeof userProfile>` 宣告，避免手寫兩份 interface 漂移。Json 不 extend 對齊時，HTTP 幾乎什麼都能 POST，Client 卻是具名型別，型別和執行時會裂開。
- generatedInput.user.pick('name', 'profile')、partial() 等鏈式方法在型別上會收窄子集欄位，適合 PATCH、部分更新。

建立使用者時藏欄位、校驗密碼長度，在業務側對生成物 `omit` / `extend`。同樣不要攤開整表：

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

## 改表後的步驟與匯出

| 步驟                         | 常見做法是什麼時候動它               |
| ---------------------------- | ------------------------------------ |
| `generator aomex` output     | 生成路徑跟腳手架不一致時             |
| `/// [TypeName]`             | 新增 Json 欄位且要上 Client 具名型別 |
| `userProfile` + `PrismaJson` | 每增加一種 Json 形狀各一對           |
| 業務側 `omit` / `extend`     | 生成預設太寬 / 要藏 `password`       |
| `prisma generate`            | 每次改 `schema.prisma` 後            |

| 匯出                           | 路由裡常見用法                                             |
| ------------------------------ | ---------------------------------------------------------- |
| `prismaInput`                  | 按模型取 getter，如 `prismaInput.user`；不要 spread         |
| `prismaOutput`                 | `response({ content })`；同樣按模型取                      |
| `prismaEnum`                   | 和表列舉對齊的 `rule.enum`（見下）                         |
| `nullToDbNull`                 | 可空 Json 寫入前，把欄位上的 JS `null` 換成 `DbNull`       |
| `withPrismaTransactionContext` | 包裝 `PrismaClient`，事務內再訪問原客戶端會自動進當前事務  |
| `prismaUniqueConstraint`       | 掛在路由 / 應用上，把冒出的 `P2002` 換成 409 固定文案      |
| `isDuplicateKey`               | 業務側判斷原始 Prisma 唯一鍵衝突（不認中介軟體改寫後的錯誤） |
| `PrismaUniqueConstraintError`  | 中介軟體丟擲的 409 錯誤；改寫後用 `instanceof` 識別          |

表裡有 Prisma `enum` 時，`prisma generate` 會在 `prismaEnum` 裡匯出同名常量陣列。路由上與手寫 `rule.enum(['a','b'])` 一樣用——**優先引用生成物**，別抄一份字面量：

```typescript
// schema.prisma 中有 enum Language { Typescript Javascript … }
import { body, Router } from '@aomex/web';
import { prismaInput, prismaEnum } from '@/generated/aomex/prisma';
import { rule } from '@aomex/common';

export const router = new Router({ prefix: '/users' });

router.patch('/:id/lang', {
  mount: [
    body({
      lang: rule.enum(prismaEnum.Language),
    }),
    // 或整行用生成列：body(prismaInput.user.pick('lang')),
  ],
  action: async (ctx) => {
    await updateUserLang(ctx.params.id, ctx.body.lang);
    ctx.send({ ok: true });
  },
});
```

路由引用的 prisma schema 會進 [OpenAPI](/zh-TW/openapi/)；改表或 Json 後：prisma generate → 檢查派生 → [生成OpenAPI](/zh-TW/openapi/)。改表忘了 generate 時，型別仍是舊的，派生項可能對不上新欄位。

生成與 `nullToDbNull` / 事務包裝不必掛 `WebApp.mount`。要把唯一鍵衝突收成 409，用上面的 `prismaUniqueConstraint()` 掛在路由或應用上。

## 相關

- [Prisma ORM 7 官方文件](https://www.prisma.io/docs/orm/v7)
- [驗證器總覽](/zh-TW/validators/)
- [Drizzle](/zh-TW/orm/drizzle)
- [Mongoose](/zh-TW/orm/mongoose)
- [錯誤處理](/zh-TW/web/errors)
- [生成OpenAPI](/zh-TW/openapi/)
