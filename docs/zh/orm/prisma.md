---
outline: deep
---

# Prisma

Prisma 是一套 TypeScript ORM：你在 `prisma/schema.prisma` 里声明模型和关系，跑 `prisma generate` 得到带类型的 Client，用来查库、改库、做迁移。本页按 Prisma 7 写（`@aomex/prisma` 要求 `prisma` / `@prisma/client` 为 `>=7.5.0 <8`）。建表、迁移和 Client 用法见 [Prisma ORM 7 官方文档](https://www.prisma.io/docs/orm/v7)。

在 HTTP 边界拦住「乱写进库」的数据，又不想手写和表结构两份 schema。`@aomex/prisma` 会在 `prisma generate` 时直接导出 `prismaInput` / `prismaOutput` / `prismaEnum`。无覆盖时路由可从生成文件引用；要收紧 Json、藏密码时，在业务侧 `omit` / `extend` 派生后再给 body() / response() 用。

表里的 Json 字段，生成物默认很宽松；若要 Client 类型和请求校验一致，走下面 **Json 对齐全流程**。

```bash
pnpm add @aomex/prisma
# Json 进 Prisma Client 具名类型时（开发依赖）：
pnpm add -D prisma-json-types-generator
```

1. 在 `prisma/schema.prisma` 挂 generator aomex（和可选的 generator json）
2. 跑 prisma generate
3. 有 Json / 敏感字段时，在业务侧派生 schema + 声明 PrismaJson
4. 路由上 body(prismaInput.user)、response({ content: prismaOutput.user })

## Json 对齐全链路

**1. `prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

generator aomex {
  provider = "aomex-prisma"
  // 生成物目录；与脚手架不一致时显式指定，业务侧 import 路径跟着改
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

`/// [UserProfile]` 给 json 生成器看：Client 里 profile 会对应你下面声明的 `PrismaJson.UserProfile`。

**2. 生成**

```bash
npx prisma generate
```

勿手改 `src/generated/aomex/prisma*`。生成文件顶部注释也会提示怎么 import。

生成物里，**可空只看字段上的 `?`**：即使写了 `@default`，可空列在 input / output 仍带 `.nullable()`。`@default` 只让写入可省略（`.optional()`），不会把列变成不可空。必填且有默认的列，input 可省略、不可为 `null`。

**3. `src/schemas/prisma.schema.ts`**

`prismaInput` / `prismaOutput` 上每个模型都是 getter：第一次读 `prismaInput.user` 才建该表的校验规则，之后再读仍是同一份。不要 `{ ...prismaInput }` 整表摊开——展开会立刻读遍所有模型，懒加载就失效了。

无 Json、无敏感字段时，可跳过本文件，路由直接：

```typescript
import { prismaInput, prismaOutput } from '@/generated/aomex/prisma';
```

要对齐 Json 形状时，从生成物按模型派生后再导出，供路由统一引用。其它模型继续从生成物按名取，不必摊开整表：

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

可空 Json（如 `profile Json?`）写入时：HTTP / 校验侧的 JS `null` 表示「清掉字段」，Prisma 要的是 `Prisma.DbNull`，直接 `create({ data: ctx.body })` 容易对不上。进库前对可空 Json 字段调一次 `nullToDbNull`：

```typescript
import { nullToDbNull } from '@aomex/prisma';

const data = nullToDbNull(ctx.body, ['profile']);
await prisma.user.create({ data });
```

只改你列出的字段：值为 `null` 时换成 `DbNull`，其它键原样留下。非 Json 的可空标量（如 `String?`）不必塞进这个列表。

## 事务里继续用原客户端：withPrismaTransactionContext

Prisma 交互式事务的回调会给你一个 `tx`。若业务 Service 仍 `import { prisma }` 去写库，查询会落到**事务外**的连接上——半截已提交、半截回滚。通常要把 `tx` 一路传下去。

组合根导出客户端时包一层 `withPrismaTransactionContext`：之后在 `$transaction` 进行期间，再通过这份代理访问模型 / `$queryRaw`，会自动进**当前事务客户端**，不必把 `tx` 层层下传。

```typescript
// src/services/prisma.service.ts
import { withPrismaTransactionContext } from '@aomex/prisma';
import { PrismaClient } from '@/generated/prisma/client';

const raw = new PrismaClient({/* adapter… */});
export const prisma = withPrismaTransactionContext(raw); // [!code highlight]
```

业务里照常开事务。以前要把 `tx` 一路传进 Service；包过后回调里继续用模块级 `prisma` 即可（内部再 import 同一份也会进事务）：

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

⚠️ 不要在事务回调里用 `setTimeout` 延后写库：登记时进了异步上下文，回调返回后跑起来仍绑在**当时**那笔事务上，提交时机和错误边界都难控。写库在回调里 `await` 做完：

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

⚠️ 已打开的事务里不能再传**数组形式**；嵌套请用回调：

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

## 唯一键冲突：prismaUniqueConstraint

创建 / 更新撞到唯一约束时，Prisma 会抛 `P2002`，原文常带字段名、表名甚至敏感片段。直接冒到客户端既难看也不安全。

挂上 `prismaUniqueConstraint()`：下游继续往外抛的 `P2002` 会被换成 `PrismaUniqueConstraintError`——HTTP **409**、`expose: true`、文案固定（默认「记录已存在」，或你传入的字符串），原来的 Prisma 错误留在 `cause`。其它错误原样继续抛。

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

想改对外文案时传字符串；空串也会按你传入的用，不会回落到默认句：

```typescript
mount: [prismaUniqueConstraint('邮箱已被占用')],
```

只处理**继续向外抛**的 `P2002`。action / Service 里 `try/catch` 接住了就不会进这个中间件。

业务侧自己判断是否唯一冲突时用 `isDuplicateKey`（按错误的 `name` 与 `code === 'P2002'` 识别，不用 `instanceof`，避免多份 `@prisma/client` 对不上）。中间件改写后的错误请用 `instanceof PrismaUniqueConstraintError`——`isDuplicateKey` **不会**认它：

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from '@aomex/prisma';

try {
  await prisma.user.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    // 自行换文案 / 返回业务结果；接住后中间件看不到这次冲突
    throw new PrismaUniqueConstraintError('邮箱已被占用', error);
  }
  throw error;
}
```

OpenAPI 要露出 409，须像上面一样用 `response({ statusCode: 409 })` 显式声明（可与全局 [formatError](/zh/web/errors) 借用错误形状）。

## 路由类型与 omit / extend

- ctx.body 挂上 body(userInput) 后，profile 应是 { theme?, bio? } | null | undefined 这一档，而不是裸 JsonValue。
- PrismaJson.UserProfile 与 userProfile 规则应来自**同一份** rule.object——用 `Validator.Infer<typeof userProfile>` 声明，避免手写两份 interface 漂移。Json 不 extend 对齐时，HTTP 几乎什么都能 POST，Client 却是具名类型，类型和运行时会裂开。
- generatedInput.user.pick('name', 'profile')、partial() 等链式方法在类型上会收窄子集字段，适合 PATCH、部分更新。

创建用户时藏字段、校验密码长度，在业务侧对生成物 `omit` / `extend`。同样不要摊开整表：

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

## 改表后的步骤与导出

| 步骤                         | 常见做法是什么时候动它               |
| ---------------------------- | ------------------------------------ |
| `generator aomex` output     | 生成路径跟脚手架不一致时             |
| `/// [TypeName]`             | 新增 Json 字段且要上 Client 具名类型 |
| `userProfile` + `PrismaJson` | 每增加一种 Json 形状各一对           |
| 业务侧 `omit` / `extend`     | 生成默认太宽 / 要藏 `password`       |
| `prisma generate`            | 每次改 `schema.prisma` 后            |

| 导出                           | 路由里常见用法                                             |
| ------------------------------ | ---------------------------------------------------------- |
| `prismaInput`                  | 按模型取 getter，如 `prismaInput.user`；不要 spread         |
| `prismaOutput`                 | `response({ content })`；同样按模型取                      |
| `prismaEnum`                   | 和表枚举对齐的 `rule.enum`（见下）                         |
| `nullToDbNull`                 | 可空 Json 写入前，把字段上的 JS `null` 换成 `DbNull`       |
| `withPrismaTransactionContext` | 包装 `PrismaClient`，事务内再访问原客户端会自动进当前事务  |
| `prismaUniqueConstraint`       | 挂在路由 / 应用上，把冒出的 `P2002` 换成 409 固定文案      |
| `isDuplicateKey`               | 业务侧判断原始 Prisma 唯一键冲突（不认中间件改写后的错误） |
| `PrismaUniqueConstraintError`  | 中间件抛出的 409 错误；改写后用 `instanceof` 识别          |

表里有 Prisma `enum` 时，`prisma generate` 会在 `prismaEnum` 里导出同名常量数组。路由上与手写 `rule.enum(['a','b'])` 一样用——**优先引用生成物**，别抄一份字面量：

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

路由引用的 prisma schema 会进 [OpenAPI](/zh/openapi/)；改表或 Json 后：prisma generate → 检查派生 → [生成OpenAPI](/zh/openapi/)。改表忘了 generate 时，类型仍是旧的，派生项可能对不上新字段。

生成与 `nullToDbNull` / 事务包装不必挂 `WebApp.mount`。要把唯一键冲突收成 409，用上面的 `prismaUniqueConstraint()` 挂在路由或应用上。

## 相关

- [Prisma ORM 7 官方文档](https://www.prisma.io/docs/orm/v7)
- [验证器总览](/zh/validators/)
- [Drizzle](/zh/orm/drizzle)
- [Mongoose](/zh/orm/mongoose)
- [错误处理](/zh/web/errors)
- [生成OpenAPI](/zh/openapi/)
