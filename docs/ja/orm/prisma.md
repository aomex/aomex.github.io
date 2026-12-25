---
outline: deep
---

# Prisma

Prisma は TypeScript の ORM です。`prisma/schema.prisma` でモデルと関係を宣言し、`prisma generate` で型付きの Client を得て、照会・書き込み・マイグレーションに使います。このページは Prisma 7 向けです（`@aomex/prisma` は `prisma` / `@prisma/client` を `>=7.5.0 <8` とします）。スキーマ、マイグレーション、Client の使い方は [Prisma ORM 7 公式ドキュメント](https://www.prisma.io/docs/orm/v7) を見てください。

HTTP 境界で「DB に変なデータを書き込む」ことを防ぎつつ、表構造と二重の schema を手書きしたくない。`@aomex/prisma` は `prisma generate` 時に `prismaInput` / `prismaOutput` / `prismaEnum` を直接 export する。上書き無しならルートは生成ファイルから参照。Json を締め、パスワードを隠すときは業務側で `omit` / `extend` してから `body()` / `response()` に渡す。

表の Json フィールドは生成物が既定ゆるい。Client 型とリクエスト検証を揃えるなら下の **Json 整列フロー**。

```bash
pnpm add @aomex/prisma
# Json を Prisma Client の名前付き型にする（開発依存）：
pnpm add -D prisma-json-types-generator
```

1. `prisma/schema.prisma` に generator aomex（任意で generator json）
2. `prisma generate` を実行
3. Json / 機微フィールドがあるとき、業務側で派生 schema + `PrismaJson` 宣言
4. ルートで `body(prismaInput.user)`、`response({ content: prismaOutput.user })`

## Json 整列の一連の流れ

**1. `prisma/schema.prisma`**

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

生成物では**nullable はフィールドの `?` だけを見る**。`@default` があっても、nullable 列の input / output には `.nullable()` が付く。`@default` は書き込みを省略可能にする（`.optional()`）だけで、列を非 null にはしない。必須かつデフォルト付きの列は、input では省略でき、`null` にはできない。

**3. `src/schemas/prisma.schema.ts`**

`prismaInput` / `prismaOutput` の各モデルは getter。初めて `prismaInput.user` を読んだときその表の検証規則を作り、以降は同じインスタンスを返す。`{ ...prismaInput }` で表全体を展開しない——展開すると全モデルを直ちに読み、遅延ロードが無効になる。

Json も機微も無いときは本ファイルをスキップし、ルートは直接：

```typescript
import { prismaInput, prismaOutput } from '@/generated/aomex/prisma';
```

Json 形状を揃えるときは生成物からモデル単位で派生して export し、ルートはここを統一参照。他モデルは生成物を名前で取り、表全体は展開しない：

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

**4. ルート**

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

nullable Json（例 `profile Json?`）書き込み：HTTP / 検証側の JS `null` は「フィールドをクリア」。Prisma は `Prisma.DbNull`。`create({ data: ctx.body })` 直ではずれやすい。nullable Json 列は DB 前に `nullToDbNull` を 1 回：

```typescript
import { nullToDbNull } from '@aomex/prisma';

const data = nullToDbNull(ctx.body, ['profile']);
await prisma.user.create({ data });
```

列挙したフィールドだけ：値が `null` なら `DbNull`、他キーはそのまま。Json 以外の nullable スカラー（`String?` など）はこのリストに入れなくてよい。

## トランザクション中も元クライアントを使う：`withPrismaTransactionContext`

Prisma の対話型トランザクションはコールバックに `tx` を渡します。業務 Service がいまも `import { prisma }` で書くと、そのクエリはトランザクション**外**の接続に乗り、片方がコミット・片方がロールバックになり得ます。普通は `tx` を下層へ渡していきます。

組み合わせルートでクライアントを一度 `withPrismaTransactionContext` で包むと、`$transaction` 実行中にそのプロキシ経由でモデル / `$queryRaw` へアクセスすると**現在のトランザクションクライアント**に入り、`tx` を何層も渡す必要がありません。

```typescript
// src/services/prisma.service.ts
import { withPrismaTransactionContext } from '@aomex/prisma';
import { PrismaClient } from '@/generated/prisma/client';

const raw = new PrismaClient({/* adapter… */});
export const prisma = withPrismaTransactionContext(raw); // [!code highlight]
```

業務ではいつもどおりトランザクションを開きます。以前は `tx` を Service まで渡していました；ラップ後はコールバック内でモジュール級の `prisma` を使えば十分です（内部で同じ export を import しても同じトランザクションに入ります）：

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

⚠️ トランザクションのコールバック内で `setTimeout` して DB 書き込みを遅らせないでください。登録時に非同期コンテキストに入るため、コールバック復帰後に走っても**当時の**トランザクションに縛られ、コミット時期とエラー境界が分かりにくくなります。書き込みはコールバック内で `await` し切ってください：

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

⚠️ すでに開いているトランザクション内では**配列形**は使えません。ネストはコールバックで：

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

## 一意制約衝突：`prismaUniqueConstraint`

create / update が一意制約に当たると Prisma は `P2002` を投げ、メッセージにフィールド名・表名・敏感な断片が混ざることがある。そのままクライアントへ出すのは見栄えも安全面もよくない。

`prismaUniqueConstraint()` を掛けると、下流から外へ投げ続けられた `P2002` が `PrismaUniqueConstraintError` に差し替わる——HTTP **409**、`expose: true`、文言は固定（既定「レコードは既に存在します」、または渡した文字列）。元の Prisma エラーは `cause` に残る。他のエラーはそのまま再 throw。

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

対外文言を変えたいときは文字列を渡す。空文字も渡した値のまま使い、既定文へフォールバックしない：

```typescript
mount: [prismaUniqueConstraint('このメールは既に使われています')],
```

扱うのは**外へ投げ続けられた** `P2002` だけ。action / Service の `try/catch` で捕まえると、このミドルウェアには届かない。

業務側で一意衝突かを自分で見るときは `isDuplicateKey`（エラーの `name` と `code === 'P2002'` で判定。`instanceof` は使わず、複数の `@prisma/client` でもずれにくくする）。ミドルウェア書き換え後は `instanceof PrismaUniqueConstraintError`——`isDuplicateKey` は**認識しない**：

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from '@aomex/prisma';

try {
  await prisma.user.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    // 文言差し替え / 業務結果；捕まえるとミドルウェアはこの衝突を見ない
    throw new PrismaUniqueConstraintError(
      'このメールは既に使われています',
      error,
    );
  }
  throw error;
}
```

OpenAPI に 409 を出すには、上のように `response({ statusCode: 409 })` を明示する（グローバル [formatError](/ja/web/errors) のエラー形状を借りられる）。

## ルート型と omit / extend

- `body(userInput)` の後、`ctx.body.profile` は `{ theme?, bio? } | null | undefined` 程度で、裸の JsonValue ではない。
- `PrismaJson.UserProfile` と `userProfile` ルールは**同じ** `rule.object` から——`Validator.Infer<typeof userProfile>` で宣言し、interface を二重手書きしてずらさない。Json を extend しないと HTTP はほぼ何でも POST でき、Client は名前付き型で型と実行時が裂ける。
- `generatedInput.user.pick('name', 'profile')`、`partial()` などチェーンは型上サブセットに狭まり、PATCH 向き。

作成時にフィールドを隠しパスワード長を検証するなら業務側で生成物に `omit` / `extend`。ここでも表全体は展開しない：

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

## 表変更後の手順と export

| 手順                         | 触るタイミングの目安                         |
| ---------------------------- | -------------------------------------------- |
| `generator aomex` output     | 生成パスがスキャフォールドと違うとき         |
| `/// [TypeName]`             | 新 Json 列で Client に名前付き型を載せるとき |
| `userProfile` + `PrismaJson` | Json 形状ごとに 1 組                         |
| 業務側 `omit` / `extend`     | 生成既定が広い / `password` を隠す           |
| `prisma generate`            | `schema.prisma` を変えるたび                 |

| export                         | ルートでの典型                                                        |
| ------------------------------ | --------------------------------------------------------------------- |
| `prismaInput`                  | モデル getter で取る。例 `prismaInput.user`。spread しない            |
| `prismaOutput`                 | `response({ content })`。同じくモデル単位                             |
| `prismaEnum`                   | 表 enum と揃う `rule.enum`（下記）                                    |
| `nullToDbNull`                 | nullable Json 書き込み前。フィールド上の JS `null` を `DbNull` に     |
| `withPrismaTransactionContext` | `PrismaClient` をラップし、トランザクション内のアクセスを現在の tx へ |
| `prismaUniqueConstraint`       | ルート / アプリに掛け、外へ出た `P2002` を固定 409 文言へ             |
| `isDuplicateKey`               | 生の Prisma 一意衝突判定（ミドルウェア書き換え後は対象外）            |
| `PrismaUniqueConstraintError`  | ミドルウェアが投げる 409；書き換え後は `instanceof` で判定            |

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

生成や `nullToDbNull` / トランザクション包装は `WebApp.mount` 不要。一意衝突を 409 にまとめるなら、上の `prismaUniqueConstraint()` をルートまたはアプリに掛ける。

## 関連

- [Prisma ORM 7 公式ドキュメント](https://www.prisma.io/docs/orm/v7)
- [バリデータ概要](/ja/validators/)
- [Drizzle](/ja/orm/drizzle)
- [Mongoose](/ja/orm/mongoose)
- [エラー処理](/ja/web/errors)
- [OpenAPI の生成](/ja/openapi/)
