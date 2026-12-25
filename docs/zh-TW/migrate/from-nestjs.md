---
outline: deep
---

# 從 NestJS 遷移

[NestJS](https://docs.nestjs.com/) 用 Module、Controller、Provider 和裝飾器組織 HTTP。遷到 aomex 時，可以按這張表想：

| Nest | aomex |
| --- | --- |
| `AppModule` + `NestFactory.create` | `new WebApp({ … })` + `listen` |
| `@Controller` + `@Get` / `@Post` | `src/routers/*.router.ts` 裡的 `Router` + `action` |
| `@Injectable` Provider | `Service` + `combineServices` |
| DTO（`*.dto.ts`）+ `ValidationPipe` | [`src/schemas/*.schema.ts`](/zh-TW/validators/schema) + 路由 mount 上的 `query()` / `body()` / `params()` |
| Guard / Interceptor / Filter | 中介軟體、`auth.authenticate`、`formatError` |
| `@nestjs/swagger` 裝飾器 | 驗證器 + `response()` + [生成 OpenAPI](/zh-TW/openapi/) |

不必為每個功能再新建 `*.module.ts`。整倉順序見 [遷移指南總覽](/zh-TW/migrate/)。

先按 [快速安裝](/zh-TW/starting/installation) 建好 aomex 專案，首頁能看到 `Hello World`，Docker 保持執行。再開啟原來的 Nest 專案，先鎖定一個 Controller，例如 `UsersController`。腳手架已寫好 `src/web.ts` 的必填項。遷 Controller 時先加路由檔案，不要一上來重寫整個入口。

## 去掉根 Module，用 WebApp 起服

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

aomex 沒有根 Module。直接建立應用，路由靠掃目錄掛上。「全域性字首」改成各個 `Router({ prefix: '/api/...' })`。

腳手架的 `src/web.ts` 通常已經掛了 `formatError`（統一錯誤 JSON）。下面是對照用的最小入口，日常不要用它覆蓋腳手架檔案：

```typescript
// 僅作對照。日常請改腳手架生成的 src/web.ts。
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:19]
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

| Nest | aomex |
| --- | --- |
| `useGlobalPipes` | 每條路由自己掛 `query` / `body`（或寫在 `Router({ mount })`） |
| `useGlobalFilters` | [formatError](/zh-TW/web/errors) 放在 routers 外側 |
| `useGlobalInterceptors` / `useGlobalGuards` | `WebApp` 的 `mount` 裡靠前的中介軟體 / 鑑權 |
| `ConfigModule` | [環境變數](/zh-TW/core/env) + 普通配置模組 |
| `onModuleDestroy` | Service 的釋放鉤子，或 `registerLifecycle` |

`pnpm start` 後首頁仍是 `Hello World`。完整必填項與關停見 [Web 應用入口](/zh-TW/web/)。

## 目錄怎麼對

| Nest 常見 | aomex 建議 |
| --- | --- |
| `users/users.module.ts` | 通常不需要對應檔案 |
| `users/users.controller.ts` | `src/routers/user.router.ts` |
| `users/users.service.ts` | `src/services/user.service.ts` |
| `users/dto/*.dto.ts` | `src/schemas/*.schema.ts`（只用一次也可以把規則直接寫在路由上） |
| `users/users.guard.ts` | `src/middleware/` 或 `@aomex/auth` |
| `main.ts` | `src/web.ts`（以及 `src/cli.ts`） |

一個 Module 裡有多個 Controller 時，可以拆成多個 Router 檔案，不必保留原來的 Module 邊界。

## Controller 收成 Router 檔案

Nest：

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

aomex 必須 `ctx.send`。寫成 `return data` 不會自動變成響應體。

新建 `src/routers/user.router.ts`：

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

自測：

```bash
curl -i "http://localhost:3000/users?page=2"
curl -i "http://localhost:3000/users?page=abc"
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/abc
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada","email":"ada@example.com"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a","email":"not-an-email"}'
```

你應分別看到帶 `page: 2` 的列表、`page=abc` 的 422、`{"id":1}`、`/users/abc` 的 422、合法 POST 的 201，以及使用者名稱或郵箱不合法時的 422。

| Nest 裝飾器 | aomex |
| --- | --- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / … |
| `@Param('id')` | `params({ id: rule… })`，然後讀 `ctx.params.id` |
| `@Query()` | `query({ … })`，然後讀 `ctx.query` |
| `@Body()` | `body({ … })`，然後讀 `ctx.body` |
| `@Headers('x-tenant')` | 在中介軟體裡讀 `ctx.request.headers`，再掛到 ctx |
| `@HttpCode(201)` | `ctx.send(201, data)` |
| `@Redirect()` | `ctx.redirect` |
| `@Header()` | `ctx.response.setHeader`（以型別提示為準） |

測試或特性開關時，可以 `routers([userRouter])` 只掛例項，不必掃目錄。見 [介面路由](/zh-TW/web/router)。

## Provider 改成服務層

Nest 靠建構子注入：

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

aomex 沒有按請求建立的依賴注入容器。做法是：業務類繼承 `Service`，並 `export default class`；在 `src/services/index.ts` 用 `combineServices` 登記；路由裡 `import { services } from '@/services'`，再 `await services.user.findAll()`。

Nest 的 `PrismaService` 不要放進 `combineServices`。若你建立專案時選了 Prisma，腳手架會生成模組級的 `export const prisma`，業務裡直接：

```typescript
import { prisma } from '@/services/prisma.service';
```

連線怎麼開啟、關停，見 [服務層](/zh-TW/core/service) 和 [Prisma](/zh-TW/orm/prisma)。

為了你現在就能跑通，先寫一個不連庫的 Service。新建 `src/services/user.service.ts`：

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

開啟 `src/services/index.ts`，保留原有鍵，並加上：

```typescript
user: () => import('./user.service.js'),
```

再把路由改成走服務層。將 `src/routers/user.router.ts` 整檔案換成：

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
      return ctx.throw(404, '使用者不存在');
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

再執行一遍上一節的 curl。`/users/99` 應是 404。`services.user` 的方法從外面呼叫時一律 `await`。

| Nest | aomex |
| --- | --- |
| `constructor(private x: X)` | `import { services }` + `await services.x` |
| `PrismaService` / 注入 `PrismaClient` | `import { prisma } from '@/services/prisma.service'`，不進 `combineServices` |
| 請求作用域 Provider | 一般不需要。requestId 這類欄位用中介軟體掛到 ctx |
| `forwardRef` / 迴圈依賴 | 拆開模組，或延遲到真正呼叫時再 `await services.其他` |
| 測試時 `overrideProvider` | 見 [服務層](/zh-TW/core/service) 的測試注入 |

正式程式碼裡的工廠保持 `() => import('./user.service.js')`。不要寫成已經把類載入進來的形式，否則按需載入會失效。

## Guard 和 Interceptor 改成 mount

| Nest | aomex |
| --- | --- |
| `@UseGuards(AuthGuard)` / 全域性 Guard | `Router({ mount: [auth.authenticate('bearer')] })` |
| `@UseInterceptors` 改請求 | 中介軟體裡 `await next()` 之前 |
| `@UseInterceptors` 改響應 | `await next()` 之後，或 envelope / 專用中介軟體 |
| `MiddlewareConsumer.forRoutes` | `WebApp` 或 `Router` 的 `mount` 陣列順序 |
| `@Public()` 跳過鑑權 | 拆一個不掛登入的公開 Router。到處 skip 時，型別仍可能顯示成已登入 |

Guard 對到 [`@aomex/auth`](/zh-TW/web/auth/)。先建 Auth 例項，再掛 `authenticate`。不要手寫讀 header 的中介軟體來冒充登入檢查。腳手架預設會勾上 Bearer。建立時選了「無」的話：

```bash
pnpm add @aomex/auth
```

下面先用開發令牌，方便 curl。接上使用者表後改 `onLoaded`。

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

未帶令牌應是 401；帶上開發令牌後，stats 為 200，danger 為 204。角色不夠時是 403。只掛 `authorize`、忘了先 `authenticate` 時，執行時不會按你的預期工作。

Interceptor 若只是改請求或響應，用普通中介軟體即可。見 [中介軟體](/zh-TW/core/middleware) · [自定義中介軟體](/zh-TW/advanced/middleware)。擴充套件登入策略見 [自定義鑑權策略](/zh-TW/advanced/auth-strategy)。

## DTO 收成 schema 檔案

Nest 的 DTO 類對到 aomex 的 schema 檔案。`ValidationPipe` 本身不必遷：mount 上的驗證器會先檢查，失敗自動 **422**。

Nest + class-validator：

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

新建 `src/schemas/user.schema.ts`：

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

路由改為引用 schema：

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

再跑一遍：`/users?page=2` 應 200；`/users?page=abc` 應 422；合法 POST 應 201。

| Nest | aomex |
| --- | --- |
| `*.dto.ts` / DTO 類 | `src/schemas/*.schema.ts` 裡的 `schema({ … })` |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]`，然後讀 `ctx.query` |
| `@Body() dto: CreateUserDto` | `mount: [body(createUserSchema)]`，然後讀 `ctx.body` |
| `@IsOptional()` | `.optional()` |
| `@Min` `@Max` | `.min` / `.max` |
| `@Type(() => Number)` | `rule.int()` / `rule.number()`（查詢串會按規則轉換） |
| 自定義 Pipe | [自定義驗證器](/zh-TW/advanced/validator) 或中介軟體 |
| `whitelist: true` | 只有宣告過的鍵會進入 `ctx.query` / `ctx.body` |

見 [驗證器](/zh-TW/validators/) · [schema](/zh-TW/validators/schema)。

## 響應和異常怎麼寫

| Nest | aomex |
| --- | --- |
| `return value` | `ctx.send(value)` |
| `@HttpCode(201)` + return | `ctx.send(201, value)` |
| `throw new NotFoundException()` | `ctx.throw(404, '…')` |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')` |
| `HttpException` + 自定義正文 | `ctx.throw` + [formatError](/zh-TW/web/errors) 的 handler |
| `@Res()` 手動寫響應物件 | 儘量繼續用 `ctx.send` / `ctx.redirect`，型別和文件才能跟上 |

`GET /users/:id` 在接服務層那一節已經改成：找不到就 `return ctx.throw(404, '使用者不存在')`。請繼續用 `return`，這樣後面的 `ctx.send(user)` 才能把 `user` 收窄成一定存在。

## Swagger、定時任務與指令碼

Nest 裡 `@ApiProperty`、`@ApiTags`、`@ApiBearerAuth` 常常和 DTO 平行維護。遷到 aomex 後，請求和響應形狀來自 `rule` 與 [response()](/zh-TW/web/response)；分組與文案見 [Tags](/zh-TW/openapi/tags) · [Markdown 文案](/zh-TW/openapi/markdown)；生成與落盤見 [生成 OpenAPI](/zh-TW/openapi/)；文件頁面可選 Swagger / Redoc / Scalar，見 [怎麼選文件 UI](/zh-TW/openapi/choose-ui)。不必再給每個欄位貼一層 Swagger 裝飾器。若建立專案時選了文件 UI，開發環境下按腳手架提示的地址開啟即可。

| Nest | aomex |
| --- | --- |
| `@Cron` / ScheduleModule | Console + [Cron](/zh-TW/console/cron) |
| 微服務 Transport | 不在本篇範圍。HTTP 見 Web，長連線見 [WebSocket](/zh-TW/websocket/) |
| 獨立上下文跑指令碼 | [Console 應用](/zh-TW/console/) + 共用 services |

HTTP 遷完後，另開終端執行 `pnpm aomex hello`，確認指令入口可用。其它框架的對照見 [遷移指南總覽](/zh-TW/migrate/)。
