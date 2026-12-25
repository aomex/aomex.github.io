---
outline: deep
---

# Mongoose

Mongoose 用來在 Node.js 裡讀寫 MongoDB：你先用 Schema 規定一份文件有哪些欄位，編譯成 Model 後再增刪改查。本包要求 mongoose `^9`。Schema、Model、查詢怎麼寫，看 [Mongoose 官方文件](https://mongoosejs.com/docs/)。

MongoDB 專案裡常見痛點是：**HTTP 入參一套校驗、Mongoose Schema 再手寫一套**，欄位一改兩處飄。defineMongooseModel 用與路由相同的 rule 生成 Mongoose Schema，並擴充套件 ObjectId / Decimal128 校驗——本頁把模型定義、HTTP 銜接和型別預期串起來。

複雜索引、Mongoose 中介軟體、僅 DB 存在的欄位仍要在模型或路由 response 裡自己補；橋接包蓋不住的全部塞回 Mongoose。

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

不想去掉樂觀鎖欄位、但要改列名時，把 `versionKey` 寫成字串（例如 `'version'`），會對映到 Mongoose 的 `__v` 語義。

關閉 `versionKey` 後文檔裡不再有 `__v`；若保持預設，查詢結果裡仍可能帶著它——對外 JSON 前建議用下面的 `formatMongoResult` 整理。

Mongo 專用規則要先載入包註冊（路徑按你專案入口調整）：

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

rule.mongoObjectId();
rule.mongoDecimal128();
```

典型分層（本包**不是**中介軟體）：

1. `src/models/user.model.ts` — `defineMongooseModel`
2. `src/schemas/user.schema.ts` — 共享入參 / 出參 schema
3. `src/routers/user.router.ts` — body / response 引用 schema 或欄位表
4. `src/web.ts` — 正常 WebApp + routers

```typescript
import { body, response } from '@aomex/web';
import { userBodySchema } from '@/schemas/user.schema';

router.post('/users', {
  mount: [body(userBodySchema)], // [!code highlight]
  response: { content: {/* 對外 DTO，別預設洩露僅 DB 欄位 */} },
  action: async (ctx) => {
    await User.create(ctx.body);
    ctx.send({ ok: true });
  },
});
```

defineMongooseModel 返回標準 Mongoose Model，並帶上**輸入/輸出**相關推斷——建立、查詢時懸停文件欄位，往往能和 rule 鏈對齊。schemas 裡巢狀裸物件會自動收成物件校驗，寫法與路由 body({ ... }) 同款。rule.mongoObjectId() 等要在 **import '@aomex/mongoose' 之後** 才出現在 rule 上；否則型別和執行時都對不上（忘記 side-effect import 時註冊不到）。

### 用 `formatMongoResult` 出參

`formatMongoResult` 把 `find` / `findOne` 的文件或 lean 物件收成更適合 `ctx.send` 的 JSON：`ObjectId`、`Decimal128` 變成字串，去掉 `__v`；預設把 `_id` 改成 `id`。第二個引數傳 `true` 時，還會去掉 `id` 以及 `createdAt` / `updatedAt`（及下劃線命名）——適合只返回業務欄位的列表介面。

```typescript
import { Router } from '@aomex/web';
import { formatMongoResult } from '@aomex/mongoose';
import { User } from '@/models/user';

export const router = new Router();

router.get('/users/:id', {
  action: async (ctx) => {
    const doc = await User.findById(ctx.params.id);
    if (!doc) {
      return ctx.throw(404, '使用者不存在');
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

返回裡仍有敏感或僅 DB 欄位時，繼續用 `response({ content })` 或顯式 pick，不要指望 `formatMongoResult` 替你裁剪業務 DTO。

## 模型欄位與對外 DTO

`schemas` 裡寫欄位 → Validator（巢狀裸物件會自動收成物件校驗）。`indexes`、`timestamps`、`versionKey` 以及其它 SchemaOptions 透傳給 Mongoose——唯一複合索引、pre hook 等校驗器蓋不住的，仍在模型層配。

對外別把 Mongoose 文件原樣 `ctx.send`：敏感或僅 DB 欄位會洩露。路由上用 `response({ content })` 或顯式 pick 收成 DTO。

和 [Prisma](/zh-TW/orm/prisma) / [Drizzle](/zh-TW/orm/drizzle) 場景不同：這裡是 Mongoose + Mongo，沒有從 SQL 表生成校驗的那套。只定義模型、路由仍手寫另一套 shape 時，改欄位仍要改兩處，違背「共用 rule」的初衷。

## 相關

- [Mongoose 官方文件](https://mongoosejs.com/docs/)
- [Prisma](/zh-TW/orm/prisma) / [Drizzle](/zh-TW/orm/drizzle)
- 自定義 Mongo 規則實現思路：[自定義驗證器](/zh-TW/advanced/validator)（mongoObjectId 同源套路）
- HTTP 入參：[請求實體](/zh-TW/web/body)
- 驗證器列表：[builtins](/zh-TW/validators/builtins)
