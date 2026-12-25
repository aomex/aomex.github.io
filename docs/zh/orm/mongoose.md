---
outline: deep
---

# Mongoose

Mongoose 用来在 Node.js 里读写 MongoDB：你先用 Schema 规定一份文档有哪些字段，编译成 Model 后再增删改查。本包要求 mongoose `^9`。Schema、Model、查询怎么写，看 [Mongoose 官方文档](https://mongoosejs.com/docs/)。

MongoDB 项目里常见痛点是：**HTTP 入参一套校验、Mongoose Schema 再手写一套**，字段一改两处飘。defineMongooseModel 用与路由相同的 rule 生成 Mongoose Schema，并扩展 ObjectId / Decimal128 校验——本页把模型定义、HTTP 衔接和类型预期串起来。

复杂索引、Mongoose 中间件、仅 DB 存在的字段仍要在模型或路由 response 里自己补；桥接包盖不住的全部塞回 Mongoose。

## defineMongooseModel

```bash
pnpm add @aomex/mongoose mongoose
```

```typescript
import { rule } from '@aomex/common';
import { defineMongooseModel } from '@aomex/mongoose';

export const User = defineMongooseModel('users', {
  schemas: { // [!code focus:8]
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

不想去掉乐观锁字段、但要改列名时，把 `versionKey` 写成字符串（例如 `'version'`），会映射到 Mongoose 的 `__v` 语义。

关闭 `versionKey` 后文档里不再有 `__v`；若保持默认，查询结果里仍可能带着它——对外 JSON 前建议用下面的 `formatMongoResult` 整理。

Mongo 专用规则要先加载包注册（路径按你项目入口调整）：

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

rule.mongoObjectId();
rule.mongoDecimal128();
```

典型分层（本包**不是**中间件）：

1. `src/models/user.model.ts` — `defineMongooseModel`
2. `src/schemas/user.schema.ts` — 共享入参 / 出参 schema
3. `src/routers/user.router.ts` — body / response 引用 schema 或字段表
4. `src/web.ts` — 正常 WebApp + routers

```typescript
import { body, response } from '@aomex/web';
import { userBodySchema } from '@/schemas/user.schema';

router.post('/users', {
  mount: [body(userBodySchema)], // [!code highlight]
  response: { content: {/* 对外 DTO，别默认泄露仅 DB 字段 */} },
  action: async (ctx) => {
    await User.create(ctx.body);
    ctx.send({ ok: true });
  },
});
```

defineMongooseModel 返回标准 Mongoose Model，并带上**输入/输出**相关推断——创建、查询时悬停文档字段，往往能和 rule 链对齐。schemas 里嵌套裸对象会自动收成对象校验，写法与路由 body({ ... }) 同款。rule.mongoObjectId() 等要在 **import '@aomex/mongoose' 之后** 才出现在 rule 上；否则类型和运行时都对不上（忘记 side-effect import 时注册不到）。

### 用 `formatMongoResult` 出参

`formatMongoResult` 把 `find` / `findOne` 的文档或 lean 对象收成更适合 `ctx.send` 的 JSON：`ObjectId`、`Decimal128` 变成字符串，去掉 `__v`；默认把 `_id` 改成 `id`。第二个参数传 `true` 时，还会去掉 `id` 以及 `createdAt` / `updatedAt`（及下划线命名）——适合只返回业务字段的列表接口。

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

返回里仍有敏感或仅 DB 字段时，继续用 `response({ content })` 或显式 pick，不要指望 `formatMongoResult` 替你裁剪业务 DTO。

## 模型字段与对外 DTO

`schemas` 里写字段 → Validator（嵌套裸对象会自动收成对象校验）。`indexes`、`timestamps`、`versionKey` 以及其它 SchemaOptions 透传给 Mongoose——唯一复合索引、pre hook 等校验器盖不住的，仍在模型层配。

对外别把 Mongoose 文档原样 `ctx.send`：敏感或仅 DB 字段会泄露。路由上用 `response({ content })` 或显式 pick 收成 DTO。

和 [Prisma](/zh/orm/prisma) / [Drizzle](/zh/orm/drizzle) 场景不同：这里是 Mongoose + Mongo，没有从 SQL 表生成校验的那套。只定义模型、路由仍手写另一套 shape 时，改字段仍要改两处，违背「共用 rule」的初衷。

## 相关

- [Mongoose 官方文档](https://mongoosejs.com/docs/)
- [Prisma](/zh/orm/prisma) / [Drizzle](/zh/orm/drizzle)
- 自定义 Mongo 规则实现思路：[自定义验证器](/zh/advanced/validator)（mongoObjectId 同源套路）
- HTTP 入参：[请求实体](/zh/web/body)
- 验证器列表：[builtins](/zh/validators/builtins)
