---
outline: deep
---

# Prisma

HTTP 境界で「DB に不正データを書かない」ようにしつつ、テーブル構造の二重 schema 手書きを避ける。`@aomex/prisma` は `prisma generate` 時に `prismaInput` / `prismaOutput` / `prismaEnum` を直接エクスポートする。上書きがなければルートは生成ファイルを参照してよい；Json を締めたり password を隠すときは業務側で `omit` / `extend` してから body() / response() に渡す。

表の Json は生成デフォルトが緩い。Client 型とリクエスト検証を揃えるなら、下の **Json 整列フルフロー** を辿る。

```bash
pnpm add @aomex/prisma
# Prisma Client に具名 Json 型を載せる場合（開発依存）：
pnpm add -D prisma-json-types-generator
```

1. schema.prisma に generator aomex（と任意で generator json）
2. prisma generate を実行
3. Json / 機微フィールドがあるとき、業務側で schema を派生 + PrismaJson を宣言
4. ルートで body(prismaInput.user)、response({ content: prismaOutput.user })

## Json 整列フルフロー

**1. schema.prisma**

```prisma
generator client {
  provider = "prisma-client-js"
}

generator aomex {
  provider = "aomex-prisma"
  // スキャフォールド例：output = "../src/generated/aomex/prisma"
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

`/// [UserProfile]` は json ジェネレーター向け：Client で profile は下で宣言する `PrismaJson.UserProfile` に対応。

**2. 生成**

```bash
npx prisma generate
```

`src/generated/aomex/prisma*` は手でいじらない。ファイル先頭コメントにも import 例がある。

**3. `src/schemas/prisma.schema.ts`**

Json も機微フィールドもなければ本ファイルを飛ばし、ルートで直接：

```typescript
import { prismaInput, prismaOutput } from '@/generated/aomex/prisma';
```

Json 形状を揃えるときは生成物から派生して再エクスポートし、ルートはここを統一参照：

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

**4. ルート**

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

可空 Json（例：`profile Json?`）の書き込み：HTTP / 検証側の JS `null` は「フィールドを消す」、Prisma は `Prisma.DbNull` を要求する。`create({ data: ctx.body })` だと噛み合わないことが多い。DB 前に可空 Json フィールドへ `nullToDbNull` を一度：

```typescript
import { nullToDbNull } from '@aomex/prisma';

const data = nullToDbNull(ctx.body, ['profile']);
await prisma.user.create({ data });
```

列挙したフィールドだけ：値が `null` なら `DbNull` に換え、他キーはそのまま。Json でない可空スカラー（例：`String?`）はこのリストに入れない。

## ルート型と omit / extend

- body(prismaInput.user) 後、profile は `{ theme?, bio? } | null | undefined` で、裸の JsonValue ではない。
- PrismaJson.UserProfile と userProfile rule は**同一** rule.object から——`Validator.Infer<typeof userProfile>` で宣言し、interface 二重管理でずれない。
- `prismaInput.user.pick('name', 'profile')` や `partial()` は型上サブセットに絞れ、PATCH 向き。

ユーザー作成でフィールド隠し・パスワード長は、生成物を業務側で `omit` / `extend`：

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

## 改表後の手順とエクスポート

| 手順                         | いつ触ることが多いか                     |
| ---------------------------- | ---------------------------------------- |
| `generator aomex` output     | 生成パスがスキャフォールドと違うとき     |
| `/// [TypeName]`             | 新規 Json を Client 具名型にするとき     |
| `userProfile` + `PrismaJson` | Json 形状ごとに一対                      |
| 業務側 `omit` / `extend`     | 生成デフォルトが広い / `password` を隠す |
| `prisma generate`            | `schema.prisma` を変えるたび             |

| エクスポート   | ルートでの典型用途                                        |
| -------------- | --------------------------------------------------------- |
| `prismaInput`  | `body()`、部分的に `pick` / `partial`                     |
| `prismaOutput` | `response({ content })`                                   |
| `prismaEnum`   | 表の enum に揃えた `rule.enum`                            |
| `nullToDbNull` | 可空 Json 書き込み前、フィールド上の JS `null` → `DbNull` |

ルートが参照する prisma schema は [OpenAPI](/ja/openapi/) に入る。表や Json を変えたら：prisma generate → 派生を確認 → [OpenAPI 生成](/ja/openapi/)。generate 忘れだと型は古いまま、派生が新フィールドに合わないことがある。

本パッケージは HTTP ミドルウェア**ではない**——`WebApp.mount` に載せない。

## 関連

- [バリデーター概要](/ja/validators/)
- [OpenAPI 生成](/ja/openapi/)
