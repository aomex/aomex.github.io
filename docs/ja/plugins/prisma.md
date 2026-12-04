---
outline: deep
---

# Prisma

HTTP 境界で「DB に変なデータを書き込む」ことを防ぎつつ、表構造と二重の schema を手書きしたくない。`@aomex/prisma` は `prisma generate` 時に `prismaInput` / `prismaOutput` / `prismaEnum` を直接 export する。上書き無しならルートは生成ファイルから参照。Json を締め、パスワードを隠すときは業務側で `omit` / `extend` してから `body()` / `response()` に渡す。

表の Json フィールドは生成物が既定ゆるい。Client 型とリクエスト検証を揃えるなら下の **Json 整列フロー**。

```bash
pnpm add @aomex/prisma
# Json を Prisma Client の名前付き型にする（開発依存）：
pnpm add -D prisma-json-types-generator
```

1. schema.prisma に generator aomex（任意で generator json）
2. `prisma generate` を実行
3. Json / 機微フィールドがあるとき、業務側で派生 schema + `PrismaJson` 宣言
4. ルートで `body(prismaInput.user)`、`response({ content: prismaOutput.user })`

## Json 整列の一連の流れ

**1. schema.prisma**

```prisma
generator client {
  provider = "prisma-client-js"
}

generator aomex {
  provider = "aomex-prisma"
  // 生成先。スキャフォールドと違うときは明示。業務側 import パスも合わせる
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

`/// [UserProfile]` は json ジェネレータ向け。Client の profile は下で宣言する `PrismaJson.UserProfile` に対応。

**2. 生成**

```bash
npx prisma generate
```

`src/generated/aomex/prisma*` は手編集しない。生成ファイル先頭コメントに import の案内あり。

**3. `src/schemas/prisma.schema.ts`**

Json も機微も無いときは本ファイルをスキップし、ルートは直接：

```typescript
import { prismaInput, prismaOutput } from '@/generated/aomex/prisma';
```

Json 形状を揃えるときは生成物から派生して exportし、ルートはここを統一参照：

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

nullable Json（例 `profile Json?`）書き込み：HTTP / 検証側の JS `null` は「フィールドをクリア」。Prisma は `Prisma.DbNull`。`create({ data: ctx.body })` 直ではずれやすい。nullable Json 列は DB 前に `nullToDbNull` を 1 回：

```typescript
import { nullToDbNull } from '@aomex/prisma';

const data = nullToDbNull(ctx.body, ['profile']);
await prisma.user.create({ data });
```

列挙したフィールドだけ：値が `null` なら `DbNull`、他キーはそのまま。Json 以外の nullable スカラー（`String?` など）はこのリストに入れなくてよい。

## ルート型と omit / extend

- `body(prismaInput.user)` の後、`ctx.body.profile` は `{ theme?, bio? } | null | undefined` 程度で、裸の JsonValue ではない。
- `PrismaJson.UserProfile` と `userProfile` ルールは**同じ** `rule.object` から——`Validator.Infer<typeof userProfile>` で宣言し、interface を二重手書きしてずらさない。Json を extend しないと HTTP はほぼ何でも POST でき、Client は名前付き型で型と実行時が裂ける。
- `prismaInput.user.pick('name', 'profile')`、`partial()` などチェーンは型上サブセットに狭まり、PATCH 向き。

作成時にフィールドを隠しパスワード長を検証するなら業務側で生成物に `omit` / `extend`：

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

## 表変更後の手順と export

| 手順                         | 触るタイミングの目安               |
| ---------------------------- | ------------------------------------ |
| `generator aomex` output     | 生成パスがスキャフォールドと違うとき             |
| `/// [TypeName]`             | 新 Json 列で Client に名前付き型を載せるとき |
| `userProfile` + `PrismaJson` | Json 形状ごとに 1 組                 |
| 業務側 `omit` / `extend`     | 生成既定が広い / `password` を隠す       |
| `prisma generate`            | `schema.prisma` を変えるたび            |

| export           | ルートでの典型                                       |
| -------------- | ---------------------------------------------------- |
| `prismaInput`  | `body()`、一部 `pick` / `partial`                    |
| `prismaOutput` | `response({ content })`                              |
| `prismaEnum`   | 表 enum と揃う `rule.enum`（下記）                 |
| `nullToDbNull` | nullable Json 書き込み前。フィールド上の JS `null` を `DbNull` に |

表に Prisma `enum` があると `prisma generate` が `prismaEnum` に同名定数配列を export。ルートでは手書き `rule.enum(['a','b'])` と同様——**生成物を優先**し字面量をコピーしない：

```typescript
// schema.prisma に enum Language { Typescript Javascript … }
import { body, Router } from '@aomex/web';
import { prismaInput, prismaEnum } from '@/generated/aomex/prisma';
import { rule } from '@aomex/common';

export const router = new Router({ prefix: '/users' });

router.patch('/:id/lang', {
  mount: [
    body({
      lang: rule.enum(prismaEnum.Language),
    }),
    // または生成列まるごと：body(prismaInput.user.pick('lang')),
  ],
  action: async (ctx) => {
    await updateUserLang(ctx.params.id, ctx.body.lang);
    ctx.send({ ok: true });
  },
});
```

ルートが参照する prisma schema は [OpenAPI](/ja/openapi/) に入る。表や Json 変更後：`prisma generate` → 派生確認 → [OpenAPI の生成](/ja/openapi/)。表を変えて generate を忘れると型は古いまま、派生が新フィールドと合わない。

本パッケージは HTTP ミドルウェアではない。`WebApp.mount` に載せない。

## 関連

- [バリデータ概要](/ja/validators/)
- [OpenAPI の生成](/ja/openapi/)