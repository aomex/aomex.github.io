---
outline: deep
---

# NestJS から移行

Nest は Module、Controller、Provider、デコレータで HTTP を組む。aomex へ移すときはこの対照表で考える：

| Nest                                | aomex                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `AppModule` + `NestFactory.create`  | `new WebApp({ … })` + `listen`                                                                         |
| `@Controller` + `@Get` / `@Post`    | `src/routers/*.router.ts` の `Router` + `action`                                                       |
| `@Injectable` Provider              | `Service` + `combineServices`                                                                          |
| DTO（`*.dto.ts`）+ `ValidationPipe` | [`src/schemas/*.schema.ts`](/ja/validators/schema) + ルート mount の `query()` / `body()` / `params()` |
| Guard / Interceptor / Filter        | `middleware.web`、`auth.authenticate`、`formatError`                                                   |
| `@nestjs/swagger` デコレータ        | バリデータ + `response()` + [OpenAPI を生成](/ja/openapi/)                                             |

機能ごとに `*.module.ts` を立て直す必要はない。共通の心構えは [移行ガイド概要](/ja/migrate/)。まだ aomex プロジェクトがなければ先に [クイックインストール](/ja/starting/installation)。

## このページでやること

1. ルート Module をやめ、明示的な `WebApp` で起動する
2. 一つの Controller を一つの Router ファイルに収める
3. コンストラクタ注入を `combineServices` に換える
4. DTO を `*.schema.ts` に収め、`query()` / `body()` に掛ける
5. Guard、Interceptor、Exception Filter、Swagger を対照する

## アプリケーション入口

Nest：

```typescript
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  app.setGlobalPrefix('api');
  await app.listen(3000);
}
bootstrap();
```

aomex にルート Module はない：アプリを直接作り、ルートはディレクトリ走査。「グローバル prefix」は各 `Router({ prefix })`、または prefix に統一して載せる：

```typescript
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:8]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({
      content: {
        code: rule.string(),
        message: rule.string(),
      },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

| Nest                                        | aomex                                                   |
| ------------------------------------------- | ------------------------------------------------------- |
| `useGlobalPipes`                            | 各ルートが自分で `query`/`body`（または Router 級の共通 mount） |
| `useGlobalFilters`                          | [formatError](/ja/web/errors) を routers の外側に       |
| `useGlobalInterceptors` / `useGlobalGuards` | `WebApp.mount` の手前のミドルウェア / 認証              |
| `ConfigModule`                              | [環境変数](/ja/core/env) + 通常の設定モジュール         |
| ライフサイクル `onModuleDestroy`            | Service の `onDestroy` / `registerLifecycle`            |

必須項目とシャットダウンの全体は [Web アプリケーション入口](/ja/web/)。

## ディレクトリの対応

| Nest でありがちなもの           | aomex の推奨                                                   |
| ------------------------------- | -------------------------------------------------------------- |
| `users/users.module.ts`         | 通常**対応ファイルは不要**                                     |
| `users/users.controller.ts`     | `src/routers/user.router.ts`                                   |
| `users/users.service.ts`        | `src/services/user.service.ts`                                 |
| `users/dto/*.dto.ts`（DTO）     | `src/schemas/*.schema.ts`（1:1 で収める；1回だけなら `rule` をインラインでも可） |
| `users/users.guard.ts`          | `src/middlewares/` または `@aomex/auth` 戦略                   |
| `main.ts`                       | `src/web.ts`（と `src/cli.ts`）                                |

一つの Module に複数 Controller があるなら、複数 Router ファイルに分けてよい。Module 境界を 1:1 で残さなくてよい。

## ルート：Controller → Router ファイル

```typescript
@Controller('users')
export class UsersController {
  @Get()
  findAll(@Query('page') page?: string) {
    return [{ id: 1, name: 'Ada', page }];
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return { id };
  }

  @Post()
  create(@Body() dto: CreateUserDto) {
    return dto;
  }
}
```

ドメインごとにファイルを作り、パスパラメータ / body は mount へ：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:10]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada', page: ctx.query.page }]);
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      email: rule.email(),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});
```

| Nest デコレータ                          | aomex                                                         |
| ---------------------------------------- | ------------------------------------------------------------- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / …                                     |
| `@Param('id')`                           | `params({ id: rule… })` → `ctx.params.id`                     |
| `@Query()`                               | `query({ … })` → `ctx.query`                                  |
| `@Body()`                                | `body({ … })` → `ctx.body`                                    |
| `@Headers('x-tenant')`                   | ミドルウェアで `ctx.request.headers` を読み ctx に載せる、または検証層で必要に応じてモデル化 |
| `@HttpCode(201)`                         | `ctx.send(201, data)`                                         |
| `@Redirect()`                            | `ctx.redirect`                                                |
| `@Header()`                              | レスポンスヘッダ API / ミドルウェア（型ヒントに従う）         |

テストやフィーチャフラグでは `routers([userRouter])` でインスタンスだけ掛け、ディレクトリ走査しなくてもよい。[HTTP ルート](/ja/web/router)。

::: warning
Nest では `return value` がレスポンスボディになる；aomex では**必ず** `ctx.send`。`return data` だけでは自動で出ない。
:::

## DI：Provider → サービス層

Nest はコンストラクタ注入：

```typescript
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.user.findMany();
  }
}

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  findAll() {
    return this.users.findAll();
  }
}
```

aomex に**リクエスト級 DI コンテナはない**。やり方は：

1. 業務クラスは `extends Service`、`export default class`
2. `combineServices` で遅延ロード工場を登録
3. ルート / ミドルウェアは `import { services } from '@/services'` して `await services.user.findAll()`

Nest の `PrismaService` を **`combineServices` に入れない**。スキャフォールドではモジュール先頭の `export const prisma` で、`registerLifecycle` が接続を管理する；業務では `import { prisma } from '@/services/prisma.service.js'`。[サービス層](/ja/core/service) の `registerLifecycle`、[Prisma](/ja/plugins/prisma)。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';
import { prisma } from '@/services/prisma.service.js';

export default class UserService extends Service {
  async findAll() {
    return prisma.user.findMany();
  }

  async create(input: { username: string; email: string }) {
    return prisma.user.create({ data: input });
  }
}
```

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  // [!code focus:2]
  user: () => import('@/services/user.service.js'),
  // 不要写 prisma: () => import('…') —— Prisma 不进这只袋
});
```

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    // [!code focus:3]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      email: rule.email(),
    }),
  ],
  action: async (ctx) => {
    const created = await services.user.create(ctx.body);
    ctx.send(201, created);
  },
});
```

| Nest                                        | aomex                                                                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `constructor(private x: X)`（業務 Service） | `import { services }` + `await services.x`                                                                 |
| `PrismaService` / `PrismaClient` の注入     | `import { prisma } from '@/services/prisma.service.js'`（`registerLifecycle`、**`combineServices` に入れない**） |
| リクエストスコープ Provider                 | だいたい不要；requestId などはミドルウェアで ctx に載せる                                                  |
| `forwardRef` / 循環依存                     | モジュール分割または遅延 `await services.他`；`onInit` で互いに待ち続けない                                |
| テストの `overrideProvider`                 | `combineServices` に偽工場を入れる（サービス層ドキュメント参照）                                           |

工場は `() => import('...')` のまま；`async () => UserService` にしてクラスを同期参照しない——遅延ロードが効かなくなる。詳細は [サービス層](/ja/core/service)。

## Guard / Interceptor / ミドルウェア → mount

| Nest                                 | aomex                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `@UseGuards(AuthGuard)` / グローバル Guard | `Router({ mount: [auth.authenticate('bearer')] })` または `middleware.web` |
| `@UseInterceptors` でリクエストを変える | ミドルウェア内 `await next()` の**前**                                 |
| `@UseInterceptors` でレスポンスを変える | `await next()` の**後**、または envelope / 専用ミドルウェア            |
| `MiddlewareConsumer.forRoutes`       | `WebApp.mount` / `Router.mount` の配列順                               |
| `@Public()` で認証スキップ           | 「公開 Router」を分ける；一列の `.skip` は慎重に（型はログイン済みのまま） |

Guard は [`@aomex/auth`](/ja/plugins/auth) へ：先に Auth インスタンスを作り、`authenticate` を掛ける（header を読む `middleware.web` で認証のふりをしない）：

```typescript
// src/middleware/auth.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

```typescript
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.js';

export const router = new Router({
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});

router.delete('/danger', {
  mount: [auth.authorize('bearer', 10)],
  action: async (ctx) => {
    ctx.send(204);
  },
});
```

Interceptor でリクエスト/レスポンスを変えるのも通常の `middleware.web`。自作ミドルウェアと OpenAPI フックは [ミドルウェア](/ja/core/middleware) · [カスタムミドルウェア](/ja/advanced/middleware)；戦略の拡張は [カスタム認証ストラテジー](/ja/advanced/auth-strategy)。

## 検証：DTO → schema

Nest の DTO クラスは aomex の **schema ファイル**へ：`CreateUserDto` → `src/schemas/` で `schema({ … })` としてフィールド表を export し、`query()` / `body()` / `params()` に掛ける。`ValidationPipe` 自体は移さなくてよい——mount 上のバリデータが先に検証し、失敗は自動 **400**。

Nest + class-validator：

```typescript
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsString, Min, MinLength } from 'class-validator';

export class ListUsersDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}

export class CreateUserDto {
  @IsString()
  @MinLength(2)
  username: string;

  @IsEmail()
  email: string;
}
```

aomex——同じ制約を schema に（ドメイン単位で一つの `user.schema.ts`、または DTO 1:1 でファイル分割）：

```typescript
// src/schemas/user.schema.ts
import { rule, schema } from '@aomex/common';

// ListUsersDto
export const listUsersSchema = schema({
  page: rule.int().min(1).default(1),
  size: rule.int().min(5).max(50).default(10),
});

// CreateUserDto
export const createUserSchema = schema({
  username: rule.string().length({ min: 2, max: 32 }),
  email: rule.email(),
});
```

```typescript
import { body, query, Router } from '@aomex/web';
import { createUserSchema, listUsersSchema } from '@/schemas/user.schema.js';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  mount: [query(listUsersSchema)], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
  },
});

router.post('/', {
  mount: [body(createUserSchema)], // [!code highlight]
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});
```

| Nest                           | aomex                                                |
| ------------------------------ | ---------------------------------------------------- |
| `*.dto.ts` / DTO クラス        | `src/schemas/*.schema.ts` の `schema({ … })`         |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]` → `ctx.query`      |
| `@Body() dto: CreateUserDto`   | `mount: [body(createUserSchema)]` → `ctx.body`       |
| `@IsOptional()`                | `.optional()`                                        |
| `@Min` `@Max`                  | `.min` / `.max`                                      |
| `@Type(() => Number)`          | `rule.int()` / `rule.number()`（クエリ文字列はルールに従い変換） |
| カスタム Pipe                  | [カスタムバリデータ](/ja/advanced/validator) またはミドルウェア |
| `whitelist: true`              | 宣言したキーだけが `ctx.query` / `ctx.body` に入る   |

[バリデータ](/ja/validators/) · [schema](/ja/validators/schema)。

## レスポンスと例外

| Nest                             | aomex                                                   |
| -------------------------------- | ------------------------------------------------------- |
| `return value`                   | `ctx.send(value)`                                       |
| `@HttpCode(201)` + return        | `ctx.send(201, value)`                                  |
| `throw new NotFoundException()`  | `ctx.throw(404, '…')`                                   |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')`                                   |
| `HttpException` + カスタム body  | `ctx.throw` + [formatError](/ja/web/errors) の handler  |
| `@Res()` で手書き res            | できるだけ避ける；`ctx.send` / `ctx.redirect` で型とドキュメントを保つ |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';
import { services } from '@/services';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

## Swagger → OpenAPI 生成

Nest では `@ApiProperty`、`@ApiTags`、`@ApiBearerAuth` を DTO と並行して保守する。aomex へ移したあと：

- リクエスト/レスポンスの形は `rule` と [response()](/ja/web/response) から
- グループと文案は [タグ](/ja/openapi/tags) · [Markdown 記述](/ja/openapi/markdown)
- 生成と落としは [OpenAPI を生成](/ja/openapi/)
- UI は Swagger / Redoc / Scalar から選べる：[ドキュメント UI の選び方](/ja/openapi/choose-ui)

フィールドごとに Swagger デコレータを貼り直さなくてよい。

## 定期タスクとマイクロサービス

| Nest                                               | aomex                                                        |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `@Cron` / ScheduleModule                           | Console + [Cron](/ja/plugins/cron)                           |
| マイクロサービス Transport                          | 本欄の範囲外；HTTP/WS は Web · [WebSocket](/ja/websocket/)   |
| 独立の `NestFactory.createApplicationContext` でスクリプト | [Console アプリ](/ja/console/) + 共有 services             |

## 次のステップ

1. [サービス層](/ja/core/service) — Module Provider の代替
2. [HTTP ルート](/ja/web/router) — Controller をファイル単位に
3. [schema](/ja/validators/schema) · [バリデータ](/ja/validators/) — DTO を `*.schema.ts` に
4. [認証](/ja/plugins/auth) — Guard の代替
5. [OpenAPI を生成](/ja/openapi/) — `@nestjs/swagger` 手書きデコレータの代替
6. [移行ガイド概要](/ja/migrate/)
