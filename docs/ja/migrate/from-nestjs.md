---
outline: deep
---

# NestJS から移行

[NestJS](https://docs.nestjs.com/) は Module、Controller、Provider、デコレータで HTTP を組み立てます。aomex へ移すときは、この表に沿って考えると分かりやすいです。

| Nest | aomex |
| --- | --- |
| `AppModule` + `NestFactory.create` | `new WebApp({ … })` + `listen` |
| `@Controller` + `@Get` / `@Post` | `src/routers/*.router.ts` の `Router` + `action` |
| `@Injectable` Provider | `Service` + `combineServices` |
| DTO（`*.dto.ts`）+ `ValidationPipe` | [`src/schemas/*.schema.ts`](/ja/validators/schema) + ルート mount 上の `query()` / `body()` / `params()` |
| Guard / Interceptor / Filter | ミドルウェア、`auth.authenticate`、`formatError` |
| `@nestjs/swagger` のデコレータ | バリデータ + `response()` + [OpenAPI を生成](/ja/openapi/) |

機能ごとに `*.module.ts` をもう一枚作る必要はありません。リポジトリ全体の順番は [移行ガイドの概要](/ja/migrate/) を見てください。

先に [クイックインストール](/ja/starting/installation) で aomex のプロジェクトを作り、トップで `Hello World` が見え、Docker が動いていることを確認します。それから元の Nest プロジェクトを開き、先に Controller を一つロックします。たとえば `UsersController`。スキャフォールドはすでに `src/web.ts` の必須項目を書いてあります。Controller を移すときは先にルートファイルを足し、いきなり入口全体を書き直さないでください。

## ルートの Module を外し、WebApp でサービスを上げる

Nest:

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

aomex にルートの Module はありません。直接アプリを作り、ルートはディレクトリ走査で載せます。「グローバルな接頭辞」は、各 `Router({ prefix: '/api/...' })` に替えます。

スキャフォールドの `src/web.ts` は、たいていすでに `formatError`（揃ったエラー JSON）を載せています。下は対照用の最小の入口で、普段はこれでスキャフォールドのファイルを上書きしないでください。

```typescript
// 対照用だけ。普段はスキャフォールドが生成した src/web.ts を直す。
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:19]
  language: { mode: 'fixed', language: 'ja-JP' },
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

| Nest | aomex |
| --- | --- |
| `useGlobalPipes` | 各ルートが自分で `query` / `body` を載せる（または `Router({ mount })` に書く） |
| `useGlobalFilters` | [formatError](/ja/web/errors) を routers の外側に置く |
| `useGlobalInterceptors` / `useGlobalGuards` | `WebApp` の `mount` で前寄りのミドルウェア / 認証 |
| `ConfigModule` | [環境変数](/ja/core/env) + 普通の設定モジュール |
| `onModuleDestroy` | Service の解放フック、または `registerLifecycle` |

`pnpm start` のあと、トップはまだ `Hello World` です。必須項目とシャットダウンの全体は [Web アプリのエントリ](/ja/web/) を見てください。

## ディレクトリの対応

| Nest でよくあるもの | aomex の目安 |
| --- | --- |
| `users/users.module.ts` | 普通は対応するファイルは不要 |
| `users/users.controller.ts` | `src/routers/user.router.ts` |
| `users/users.service.ts` | `src/services/user.service.ts` |
| `users/dto/*.dto.ts` | `src/schemas/*.schema.ts`（一度しか使わないなら、規則をルートに直接書いてもよい） |
| `users/users.guard.ts` | `src/middleware/` または `@aomex/auth` |
| `main.ts` | `src/web.ts`（および `src/cli.ts`） |

一つの Module に Controller が複数あるときは、複数の Router ファイルに分けてよく、元の Module の境界を残す必要はありません。

## Controller を Router ファイルにまとめる

Nest:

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

aomex では必ず `ctx.send` します。`return data` と書いても、自動では応答ボディになりません。

`src/routers/user.router.ts` を新しく作ります。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:10]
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

自分で確かめる:

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i 'http://localhost:3000/users?page=abc'
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/abc
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada","email":"ada@example.com"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a","email":"not-an-email"}'
```

それぞれ、`page: 2` 付きの一覧、`page=abc` の 422、`{"id":1}`、`/users/abc` の 422、正当な POST の 201、ユーザー名かメールが不正なときの 422 が見えるはずです。

| Nest のデコレータ | aomex |
| --- | --- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / … |
| `@Param('id')` | `params({ id: rule… })`。そのあと `ctx.params.id` を読む |
| `@Query()` | `query({ … })`。そのあと `ctx.query` を読む |
| `@Body()` | `body({ … })`。そのあと `ctx.body` を読む |
| `@Headers('x-tenant')` | ミドルウェアで `ctx.request.headers` を読み、ctx に載せる |
| `@HttpCode(201)` | `ctx.send(201, data)` |
| `@Redirect()` | `ctx.redirect` |
| `@Header()` | `ctx.response.setHeader`（型ヒントを正とする） |

テストや機能フラグのときは、`routers([userRouter])` でインスタンスだけ載せ、ディレクトリを走査しなくて構いません。[API ルート](/ja/web/router) を見てください。

## Provider をサービス層に替える

Nest はコンストラクタ注入に頼ります。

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

aomex には、リクエストごとに作る依存注入のコンテナはありません。やり方は次のとおりです。業務クラスは `Service` を継承し、`export default class` する。`src/services/index.ts` で `combineServices` に登録する。ルートでは `import { services } from '@/services'` し、`await services.user.findAll()` する。

Nest の `PrismaService` は `combineServices` に入れないでください。プロジェクト作成時に Prisma を選んでいれば、スキャフォールドはモジュール単位の `export const prisma` を生成するので、業務では直接:

```typescript
import { prisma } from '@/services/prisma.service';
```

接続の開き方、シャットダウンは [サービス層](/ja/core/service) と [Prisma](/ja/orm/prisma) を見てください。

いま動かせるように、先にデータベースにつながらない Service を書きます。`src/services/user.service.ts` を新しく作ります。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }

  async findById(id: number) {
    if (id === 1) {
      return { id: 1, name: 'Ada' };
    }
    return null;
  }

  async create(input: { username: string; email: string }) {
    return { id: 2, ...input };
  }
}
```

`src/services/index.ts` を開き、元のキーを残して次を足します。

```typescript
user: () => import('./user.service.js'),
```

それからルートをサービス層経由に変えます。`src/routers/user.router.ts` をファイルごと次に替えます。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    const items = await services.user.findAll();
    ctx.send({ page: ctx.query.page, items });
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'ユーザーが見つかりません');
    }
    ctx.send(user);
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

前の節の curl をもう一度実行します。`/users/99` は 404 になるはずです。`services.user` のメソッドは、外から呼ぶときは必ず `await` します。

| Nest | aomex |
| --- | --- |
| `constructor(private x: X)` | `import { services }` + `await services.x` |
| `PrismaService` / `PrismaClient` の注入 | `import { prisma } from '@/services/prisma.service'`。`combineServices` には入れない |
| リクエストスコープの Provider | 普通は不要。requestId のようなフィールドはミドルウェアで ctx に載せる |
| `forwardRef` / 循環依存 | モジュールを分けるか、本当に呼ぶときまで遅らせて `await services.ほか` |
| テスト時の `overrideProvider` | [サービス層](/ja/core/service) のテスト注入を見てください |

本番のコードの工場は `() => import('./user.service.js')` のままにします。すでにクラスを読み込んだ形には書かないでください。必要になったら読み込む動きが効かなくなります。

## Guard と Interceptor を mount に替える

| Nest | aomex |
| --- | --- |
| `@UseGuards(AuthGuard)` / グローバル Guard | `Router({ mount: [auth.authenticate('bearer')] })` |
| `@UseInterceptors` でリクエストを変える | ミドルウェアの `await next()` の前 |
| `@UseInterceptors` で応答を変える | `await next()` のあと、または envelope / 専用ミドルウェア |
| `MiddlewareConsumer.forRoutes` | `WebApp` または `Router` の `mount` 配列の順番 |
| `@Public()` で認証を飛ばす | ログインを載せない公開 Router を分ける。あちこち skip すると、型はまだログイン済みに見えることがある |

Guard は [`@aomex/auth`](/ja/web/auth/) に対応します。先に Auth インスタンスを作り、それから `authenticate` を載せます。ログイン検査の代わりに、ヘッダを読むミドルウェアを手書きしないでください。スキャフォールドは既定で Bearer を付けます。作成時に「なし」を選んだ場合:

```bash
pnpm add @aomex/auth
```

下は先に開発トークンを使い、curl しやすくします。ユーザー表につないだら `onLoaded` を替えます。

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        if (token !== 'dev-token') {
          return false;
        }
        return { id: 1, name: 'Ada', role: 10 };
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  prefix: '/admin', // [!code focus:3]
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

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
curl -i -X DELETE http://localhost:3000/admin/danger \
  -H 'Authorization: Bearer dev-token'
```

トークンなしは 401 になるはずです。開発トークンを付けると、stats は 200、danger は 204 です。ロールが足りないときは 403 です。`authorize` だけ載せ、先に `authenticate` を忘れると、実行時は期待どおりに動きません。

Interceptor がリクエストや応答を変えるだけなら、普通のミドルウェアで足ります。[ミドルウェア](/ja/core/middleware) · [カスタムミドルウェア](/ja/advanced/middleware) を見てください。ログインストラテジーの拡張は [カスタム認証ストラテジー](/ja/advanced/auth-strategy) です。

## DTO を schema ファイルにまとめる

Nest の DTO クラスは aomex の schema ファイルに対応します。`ValidationPipe` 自体は移す必要はありません。mount 上のバリデータが先に検査し、失敗すると自動で **422** になります。

Nest + class-validator:

```typescript
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsString, Min, MinLength } from 'class-validator';

export class ListUsersDto {
  @Type(() => {
    return Number;
  })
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

`src/schemas/user.schema.ts` を新しく作ります。

```typescript
// src/schemas/user.schema.ts
import { rule, schema } from '@aomex/common';

export const listUsersSchema = schema({
  page: rule.int().min(1).default(1),
  size: rule.int().min(5).max(50).default(10),
});

export const createUserSchema = schema({
  username: rule.string().length({ min: 2, max: 32 }),
  email: rule.email(),
});
```

ルートを schema 参照に変えます。

```typescript
// src/routers/user.router.ts
import { body, query, Router } from '@aomex/web';
import { createUserSchema, listUsersSchema } from '@/schemas/user.schema';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:7]
  mount: [query(listUsersSchema)],
  action: async (ctx) => {
    const items = await services.user.findAll();
    ctx.send({ page: ctx.query.page, items });
  },
});

router.post('/', {
  mount: [body(createUserSchema)],
  action: async (ctx) => {
    const created = await services.user.create(ctx.body);
    ctx.send(201, created);
  },
});
```

もう一度実行します。`/users?page=2` は 200、`/users?page=abc` は 422、正当な POST は 201 になるはずです。

| Nest | aomex |
| --- | --- |
| `*.dto.ts` / DTO クラス | `src/schemas/*.schema.ts` の `schema({ … })` |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]`。そのあと `ctx.query` を読む |
| `@Body() dto: CreateUserDto` | `mount: [body(createUserSchema)]`。そのあと `ctx.body` を読む |
| `@IsOptional()` | `.optional()` |
| `@Min` `@Max` | `.min` / `.max` |
| `@Type(() => Number)` | `rule.int()` / `rule.number()`（クエリ文字列は規則に沿って変換される） |
| 独自の Pipe | [カスタムバリデータ](/ja/advanced/validator) またはミドルウェア |
| `whitelist: true` | 宣言したキーだけが `ctx.query` / `ctx.body` に入る |

[バリデータ](/ja/validators/) · [schema](/ja/validators/schema) を見てください。

## 応答と例外の書き方

| Nest | aomex |
| --- | --- |
| `return value` | `ctx.send(value)` |
| `@HttpCode(201)` + return | `ctx.send(201, value)` |
| `throw new NotFoundException()` | `ctx.throw(404, '…')` |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')` |
| `HttpException` + 独自の本文 | `ctx.throw` + [formatError](/ja/web/errors) の handler |
| `@Res()` で応答オブジェクトを手で書く | できるだけ `ctx.send` / `ctx.redirect` を使い続ける。型とドキュメントが付いてくる |

`GET /users/:id` は、サービス層をつなぐ節ですでに、見つからなければ `return ctx.throw(404, 'ユーザーが見つかりません')` に変えてあります。続けて `return` を使ってください。そうすると、あとの `ctx.send(user)` が `user` を必ず存在する形に絞れます。

## Swagger、定期タスクとスクリプト

Nest では `@ApiProperty`、`@ApiTags`、`@ApiBearerAuth` が DTO と並行して保守されることが多いです。aomex に移したあと、リクエストと応答の形は `rule` と [response()](/ja/web/response) から来ます。グループと文言は [Tags](/ja/openapi/tags) · [Markdown 記述](/ja/openapi/markdown)、生成とディスク書き出しは [OpenAPI を生成](/ja/openapi/)、ドキュメントのページは Swagger / Redoc / Scalar から選べ、[ドキュメント UI の選び方](/ja/openapi/choose-ui) を見てください。フィールドごとに Swagger のデコレータをもう一層貼る必要はありません。プロジェクト作成時にドキュメント UI を選んでいれば、開発環境ではスキャフォールドが示すアドレスを開けば足ります。

| Nest | aomex |
| --- | --- |
| `@Cron` / ScheduleModule | Console + [Cron](/ja/console/cron) |
| マイクロサービスの Transport | この章の範囲外。HTTP は Web、長い接続は [WebSocket](/ja/websocket/) |
| 独立したコンテキストでスクリプトを動かす | [Console アプリ](/ja/console/) + 共有の services |

HTTP を移し終えたら、別のターミナルで `pnpm aomex hello` を実行し、コマンドの入口が使えるか確認してください。ほかのフレームワークの対照は [移行ガイドの概要](/ja/migrate/) を見てください。
