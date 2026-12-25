---
outline: deep
---

# Mongoose

Mongoose は Node.js から MongoDB を読み書きするためのライブラリです。まず Schema でドキュメントのフィールドを決め、Model にコンパイルしてから作成・照会・更新・削除します。このパッケージは mongoose `^9` を要求します。Schema、Model、クエリの書き方は [Mongoose 公式ドキュメント](https://mongoosejs.com/docs/) を見てください。

MongoDB プロジェクトでよくある痛点：**HTTP 入参用の検証と Mongoose Schema を二重に手書き**し、フィールド変更で二箇所がずれる。`defineMongooseModel` はルートと同じ rule で Mongoose Schema を生成し、ObjectId / Decimal128 検証を拡張する——本ページはモデル定義、HTTP 接続、型の期待をつなぐ。

複雑なインデックス、Mongoose ミドルウェア、DB にだけあるフィールドはモデルやルート response で補う。ブリッジが覆えないものは Mongoose に戻す。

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

楽観ロックフィールドを残しつつ列名だけ変えるなら `versionKey` を文字列（例 `'version'`）に——Mongoose の `__v` 意味にマップされる。

`versionKey` を切るとドキュメントに `__v` は無い。既定のままならクエリ結果に残ることがある——外向き JSON の前に下の `formatMongoResult` で整える。

Mongo 専用ルールはパッケージを読み込んで登録（パスはプロジェクト入口に合わせる）：

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

rule.mongoObjectId();
rule.mongoDecimal128();
```

典型のレイヤ（本パッケージは**ミドルウェアではない**）：

1. `src/models/user.model.ts` — `defineMongooseModel`
2. `src/schemas/user.schema.ts` — 共有入参 / 出参 schema
3. `src/routers/user.router.ts` — body / response で schema またはフィールド表を参照
4. `src/web.ts` — 通常の WebApp + routers

```typescript
import { body, response } from '@aomex/web';
import { userBodySchema } from '@/schemas/user.schema';

router.post('/users', {
  mount: [body(userBodySchema)], // [!code highlight]
  response: { content: {/* 外向き DTO。DB 専用フィールドを既定で漏らさない */} },
  action: async (ctx) => {
    await User.create(ctx.body);
    ctx.send({ ok: true });
  },
});
```

`defineMongooseModel` は標準 Mongoose Model を返し、**入出力**向けの推論を付ける——作成・クエリ時にドキュメントフィールドをホバーすると rule チェーンと揃いやすい。`schemas` 内のネスト裸オブジェクトはオブジェクト検証に畳まれ、ルートの `body({ ... })` と同じ書き方。`rule.mongoObjectId()` 等は **`import '@aomex/mongoose'` の後**でないと rule に現れない。型も実行時も。side-effect import を忘れると登録されない。

### 出参に `formatMongoResult`

`formatMongoResult` は `find` / `findOne` のドキュメントまたは lean オブジェクトを `ctx.send` 向き JSON に畳む：`ObjectId`、`Decimal128` は文字列、`__v` 除去。既定で `_id` を `id` に。第 2 引数 `true` なら `id` と `createdAt` / `updatedAt`（およびスネークケース）も除去——業務フィールドだけの一覧向け。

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

機微や DB 専用フィールドが残るなら `response({ content })` や明示的 pick を続ける。`formatMongoResult` が業務 DTO を切り詰めるわけではない。

## モデルフィールドと外向き DTO

`schemas` にフィールド → Validator（ネスト裸オブジェクトはオブジェクト検証に畳まれる）。`indexes`、`timestamps`、`versionKey` および他の SchemaOptions は Mongoose に透過——複合ユニーク、pre hook など検証器が覆えないものはモデル層で。

外向きに Mongoose ドキュメントをそのまま `ctx.send` しない。機微・DB 専用が漏れる。ルートで `response({ content })` や明示 pick で DTO に。

[Prisma](/ja/orm/prisma) / [Drizzle](/ja/orm/drizzle) とは別シーン：ここは Mongoose + Mongo。SQL 表から検証を生成する一式は無い。モデルだけ定義しルートは別 shape を手書きすると、フィールド変更で二箇所直しになり「rule 共有」の意図に反する。

## 関連

- [Mongoose 公式ドキュメント](https://mongoosejs.com/docs/)
- [Prisma](/ja/orm/prisma) / [Drizzle](/ja/orm/drizzle)
- カスタム Mongo ルールの考え方：[カスタムバリデータ](/ja/advanced/validator)（mongoObjectId と同源）
- HTTP 入参：[リクエストボディ](/ja/web/body)
- バリデータ一覧：[builtins](/ja/validators/builtins)