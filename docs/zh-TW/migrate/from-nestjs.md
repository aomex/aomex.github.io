---
outline: deep
---

# 從 NestJS 遷移

Nest 用 Module、Controller、Provider 和裝飾器組織 HTTP。遷到 aomex 時可以按這張對照表想：

| Nest                                | aomex                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `AppModule` + `NestFactory.create`  | `new WebApp({ … })` + `listen`                                                                         |
| `@Controller` + `@Get` / `@Post`    | `src/routers/*.router.ts` 裡的 `Router` + `action`                                                     |
| `@Injectable` Provider              | `Service` + `combineServices`                                                                          |
| DTO（`*.dto.ts`）+ `ValidationPipe` | [`src/schemas/*.schema.ts`](/zh-TW/validators/schema) + 路由 mount 上的 `query()` / `body()` / `params()` |
| Guard / Interceptor / Filter        | `middleware.web`、`auth.authenticate`、`formatError`                                                   |
| `@nestjs/swagger` 裝飾器            | 驗證器 + `response()` + [生成 OpenAPI](/zh-TW/openapi/)                                                   |

不必為每個功能再建 `*.module.ts`。共性心智見 [遷移指南總覽](/zh-TW/migrate/)。若還沒有 aomex 專案，先走 [快速安裝](/zh-TW/starting/installation)。

## 這一頁帶你做什麼

1. 去掉根 Module，用顯式 `WebApp` 起服
2. 把一個 Controller 收成一個 Router 檔案
3. 用 `combineServices` 替代建構子注入
4. 把 DTO 收成 `*.schema.ts`，再掛到 `query()` / `body()`
5. 對照 Guard、Interceptor、Exception Filter、Swagger

## 應用入口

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

aomex 沒有根 Module：直接建立應用，路由掃目錄；「全域性字首」用各 `Router({ prefix })` 或統一加在 prefix 上：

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
| `useGlobalPipes`                            | 每條路由自己掛 `query`/`body`（或 Router 級公共 mount） |
| `useGlobalFilters`                          | [formatError](/zh-TW/web/errors) 放在 routers 外層         |
| `useGlobalInterceptors` / `useGlobalGuards` | `WebApp.mount` 靠前的中介軟體 / 鑑權                      |
| `ConfigModule`                              | [環境變數](/zh-TW/core/env) + 普通配置模組                 |
| 生命週期 `onModuleDestroy`                  | Service 的 `onDestroy` / `registerLifecycle`            |

完整必填項與關停見 [Web 應用入口](/zh-TW/web/)。

## 目錄怎麼對

| Nest 常見                   | aomex 建議                                                   |
| --------------------------- | ------------------------------------------------------------ |
| `users/users.module.ts`     | 通常**不需要**對應檔案                                       |
| `users/users.controller.ts` | `src/routers/user.router.ts`                                 |
| `users/users.service.ts`    | `src/services/user.service.ts`                               |
| `users/dto/*.dto.ts`（DTO） | `src/schemas/*.schema.ts`（一對一收；僅用一次可內聯 `rule`） |
| `users/users.guard.ts`      | `src/middlewares/` 或 `@aomex/auth` 策略                     |
| `main.ts`                   | `src/web.ts`（及 `src/cli.ts`）                              |

一個 Module 裡多個 Controller，可以拆成多個 Router 檔案，不必 1:1 保留 Module 邊界。

## 路由：Controller → Router 檔案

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

按領域建檔案，路徑引數 / body 進 mount：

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

| Nest 裝飾器                              | aomex                                                         |
| ---------------------------------------- | ------------------------------------------------------------- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / …                                     |
| `@Param('id')`                           | `params({ id: rule… })` → `ctx.params.id`                     |
| `@Query()`                               | `query({ … })` → `ctx.query`                                  |
| `@Body()`                                | `body({ … })` → `ctx.body`                                    |
| `@Headers('x-tenant')`                   | 中介軟體讀取 `ctx.request.headers` 並掛到 ctx，或校驗層按需建模 |
| `@HttpCode(201)`                         | `ctx.send(201, data)`                                         |
| `@Redirect()`                            | `ctx.redirect`                                                |
| `@Header()`                              | 響應頭 API / 中介軟體（以型別提示為準）                         |

測試或特性開關時可 `routers([userRouter])` 只掛例項，不必掃目錄。見 [介面路由](/zh-TW/web/router)。

::: warning
Nest 裡 `return value` 會成為響應體；aomex **必須** `ctx.send`。寫成 `return data` 不會自動出站。
:::

## DI：Provider → 服務層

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

aomex **沒有**請求級 DI 容器。做法是：

1. 業務類 `extends Service`，`export default class`
2. `combineServices` 登記懶載入工廠
3. 路由 / 中介軟體 `import { services } from '@/services'` 再 `await services.user.findAll()`

Nest 的 `PrismaService` **不要**塞進 `combineServices`。腳手架裡是模組頂層 `export const prisma`，用 `registerLifecycle` 管連線；業務裡直接 `import { prisma } from '@/services/prisma.service.js'`。見 [服務層](/zh-TW/core/service) 的 `registerLifecycle`、[Prisma](/zh-TW/plugins/prisma)。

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
| `PrismaService` / 注入 `PrismaClient`       | `import { prisma } from '@/services/prisma.service.js'`（`registerLifecycle`，**不進** `combineServices`） |
| 請求作用域 Provider                         | 一般不需要；要 requestId 等用中介軟體掛 ctx                                                                  |
| `forwardRef` / 迴圈依賴                     | 拆模組或延遲 `await services.其他`；避免在 `onInit` 裡互相死等                                             |
| 測試時 `overrideProvider`                   | `combineServices` 裡注入假工廠（見服務層文件）                                                             |

工廠保持 `() => import('...')`；別寫成 `async () => UserService` 卻同步引用類——懶載入會失效。細節見 [服務層](/zh-TW/core/service)。

## Guard / Interceptor / 中介軟體 → mount

| Nest                                 | aomex                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `@UseGuards(AuthGuard)` / 全域性 Guard | `Router({ mount: [auth.authenticate('bearer')] })` 或 `middleware.web` |
| `@UseInterceptors` 改請求            | 中介軟體裡 `await next()` **之前**                                       |
| `@UseInterceptors` 改響應            | `await next()` **之後**，或 envelope / 專用中介軟體                      |
| `MiddlewareConsumer.forRoutes`       | `WebApp.mount` / `Router.mount` 陣列順序                               |
| `@Public()` 跳過鑑權                 | 拆「公開 Router」；慎用一排 `.skip`（型別仍像已登入）                  |

Guard 對到 [`@aomex/auth`](/zh-TW/plugins/auth)：先建 Auth 例項，再掛 `authenticate`（不要手寫讀 header 的 `middleware.web` 冒充鑑權）：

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

Interceptor 改請求/響應仍用普通 `middleware.web`。自寫中介軟體與 OpenAPI 鉤子見 [中介軟體](/zh-TW/core/middleware) · [自定義中介軟體](/zh-TW/advanced/middleware)；擴充套件策略見 [自定義鑑權策略](/zh-TW/advanced/auth-strategy)。

## 校驗：DTO → schema

Nest 的 DTO 類對到 aomex 的 **schema 檔案**：`CreateUserDto` → `src/schemas/` 裡用 `schema({ … })` 匯出的欄位表，再掛進 `query()` / `body()` / `params()`。`ValidationPipe` 本身不必遷——mount 上的驗證器會先驗，失敗自動 **400**。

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

aomex——同一約束寫成 schema（可按領域放在一個 `user.schema.ts`，或 DTO 一對一拆檔案）：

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
| `*.dto.ts` / DTO 類            | `src/schemas/*.schema.ts` 裡的 `schema({ … })`       |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]` → `ctx.query`      |
| `@Body() dto: CreateUserDto`   | `mount: [body(createUserSchema)]` → `ctx.body`       |
| `@IsOptional()`                | `.optional()`                                        |
| `@Min` `@Max`                  | `.min` / `.max`                                      |
| `@Type(() => Number)`          | `rule.int()` / `rule.number()`（查詢串會按規則轉換） |
| 自定義 Pipe                    | [自定義驗證器](/zh-TW/advanced/validator) 或中介軟體      |
| `whitelist: true`              | 只宣告過的鍵進入 `ctx.query` / `ctx.body`            |

見 [驗證器](/zh-TW/validators/) · [schema](/zh-TW/validators/schema)。

## 響應與異常

| Nest                             | aomex                                                   |
| -------------------------------- | ------------------------------------------------------- |
| `return value`                   | `ctx.send(value)`                                       |
| `@HttpCode(201)` + return        | `ctx.send(201, value)`                                  |
| `throw new NotFoundException()`  | `ctx.throw(404, '…')`                                   |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')`                                   |
| `HttpException` + 自定義 body    | `ctx.throw` + [formatError](/zh-TW/web/errors) 的 handler  |
| `@Res()` 手動寫 res              | 儘量避免；用 `ctx.send` / `ctx.redirect` 保持型別與文件 |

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

Nest 裡 `@ApiProperty`、`@ApiTags`、`@ApiBearerAuth` 與 DTO 平行維護。遷到 aomex 後：

- 請求/響應形狀來自 `rule` 與 [response()](/zh-TW/web/response)
- 分組與文案見 [Tags](/zh-TW/openapi/tags) · [Markdown 文案](/zh-TW/openapi/markdown)
- 生成與落盤見 [生成 OpenAPI](/zh-TW/openapi/)
- UI 可選 Swagger / Redoc / Scalar：[怎麼選文件 UI](/zh-TW/openapi/choose-ui)

不必再為每個欄位貼一層 Swagger 裝飾器。

## 定時任務與微服務

| Nest                                               | aomex                                                        |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `@Cron` / ScheduleModule                           | Console + [Cron](/zh-TW/plugins/cron)                           |
| 微服務 Transport                                   | 不在本專欄範圍；HTTP/WS 見 Web · [WebSocket](/zh-TW/websocket/) |
| 獨立 `NestFactory.createApplicationContext` 跑指令碼 | [Console 應用](/zh-TW/console/) + 共用 services                 |

## 接下來

1. [服務層](/zh-TW/core/service) — 替代 Module Provider
2. [介面路由](/zh-TW/web/router) — 按檔案拆 Controller
3. [schema](/zh-TW/validators/schema) · [驗證器](/zh-TW/validators/) — DTO 收成 `*.schema.ts`
4. [身份認證](/zh-TW/plugins/auth) — 替代 Guard
5. [生成 OpenAPI](/zh-TW/openapi/) — 替代 `@nestjs/swagger` 手寫裝飾器
6. [遷移指南總覽](/zh-TW/migrate/)
