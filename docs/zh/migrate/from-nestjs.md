---
outline: deep
---

# 从 NestJS 迁移

Nest 用 Module、Controller、Provider 和装饰器组织 HTTP。迁到 aomex 时可以按这张对照表想：

| Nest                                | aomex                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `AppModule` + `NestFactory.create`  | `new WebApp({ … })` + `listen`                                                                         |
| `@Controller` + `@Get` / `@Post`    | `src/routers/*.router.ts` 里的 `Router` + `action`                                                     |
| `@Injectable` Provider              | `Service` + `combineServices`                                                                          |
| DTO（`*.dto.ts`）+ `ValidationPipe` | [`src/schemas/*.schema.ts`](/zh/validators/schema) + 路由 mount 上的 `query()` / `body()` / `params()` |
| Guard / Interceptor / Filter        | `middleware.web`、`auth.authenticate`、`formatError`                                                   |
| `@nestjs/swagger` 装饰器            | 验证器 + `response()` + [生成 OpenAPI](/zh/openapi/)                                                   |

不必为每个功能再建 `*.module.ts`。共性心智见 [迁移指南总览](/zh/migrate/)。若还没有 aomex 项目，先走 [快速安装](/zh/starting/installation)。

## 这一页带你做什么

1. 去掉根 Module，用显式 `WebApp` 起服
2. 把一个 Controller 收成一个 Router 文件
3. 用 `combineServices` 替代构造器注入
4. 把 DTO 收成 `*.schema.ts`，再挂到 `query()` / `body()`
5. 对照 Guard、Interceptor、Exception Filter、Swagger

## 应用入口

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

aomex 没有根 Module：直接创建应用，路由扫目录；「全局前缀」用各 `Router({ prefix })` 或统一加在 prefix 上：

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
| `useGlobalPipes`                            | 每条路由自己挂 `query`/`body`（或 Router 级公共 mount） |
| `useGlobalFilters`                          | [formatError](/zh/web/errors) 放在 routers 外层         |
| `useGlobalInterceptors` / `useGlobalGuards` | `WebApp.mount` 靠前的中间件 / 鉴权                      |
| `ConfigModule`                              | [环境变量](/zh/core/env) + 普通配置模块                 |
| 生命周期 `onModuleDestroy`                  | Service 的 `onDestroy` / `registerLifecycle`            |

完整必填项与关停见 [Web 应用入口](/zh/web/)。

## 目录怎么对

| Nest 常见                   | aomex 建议                                                   |
| --------------------------- | ------------------------------------------------------------ |
| `users/users.module.ts`     | 通常**不需要**对应文件                                       |
| `users/users.controller.ts` | `src/routers/user.router.ts`                                 |
| `users/users.service.ts`    | `src/services/user.service.ts`                               |
| `users/dto/*.dto.ts`（DTO） | `src/schemas/*.schema.ts`（一对一收；仅用一次可内联 `rule`） |
| `users/users.guard.ts`      | `src/middlewares/` 或 `@aomex/auth` 策略                     |
| `main.ts`                   | `src/web.ts`（及 `src/cli.ts`）                              |

一个 Module 里多个 Controller，可以拆成多个 Router 文件，不必 1:1 保留 Module 边界。

## 路由：Controller → Router 文件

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

按领域建文件，路径参数 / body 进 mount：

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

| Nest 装饰器                              | aomex                                                         |
| ---------------------------------------- | ------------------------------------------------------------- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / …                                     |
| `@Param('id')`                           | `params({ id: rule… })` → `ctx.params.id`                     |
| `@Query()`                               | `query({ … })` → `ctx.query`                                  |
| `@Body()`                                | `body({ … })` → `ctx.body`                                    |
| `@Headers('x-tenant')`                   | 中间件读取 `ctx.request.headers` 并挂到 ctx，或校验层按需建模 |
| `@HttpCode(201)`                         | `ctx.send(201, data)`                                         |
| `@Redirect()`                            | `ctx.redirect`                                                |
| `@Header()`                              | 响应头 API / 中间件（以类型提示为准）                         |

测试或特性开关时可 `routers([userRouter])` 只挂实例，不必扫目录。见 [接口路由](/zh/web/router)。

::: warning
Nest 里 `return value` 会成为响应体；aomex **必须** `ctx.send`。写成 `return data` 不会自动出站。
:::

## DI：Provider → 服务层

Nest 靠构造器注入：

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

aomex **没有**请求级 DI 容器。做法是：

1. 业务类 `extends Service`，`export default class`
2. `combineServices` 登记懒加载工厂
3. 路由 / 中间件 `import { services } from '@/services'` 再 `await services.user.findAll()`

Nest 的 `PrismaService` **不要**塞进 `combineServices`。脚手架里是模块顶层 `export const prisma`，用 `registerLifecycle` 管连接；业务里直接 `import { prisma } from '@/services/prisma.service.js'`。见 [服务层](/zh/core/service) 的 `registerLifecycle`、[Prisma](/zh/plugins/prisma)。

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
| `constructor(private x: X)`（业务 Service） | `import { services }` + `await services.x`                                                                 |
| `PrismaService` / 注入 `PrismaClient`       | `import { prisma } from '@/services/prisma.service.js'`（`registerLifecycle`，**不进** `combineServices`） |
| 请求作用域 Provider                         | 一般不需要；要 requestId 等用中间件挂 ctx                                                                  |
| `forwardRef` / 循环依赖                     | 拆模块或延迟 `await services.其他`；避免在 `onInit` 里互相死等                                             |
| 测试时 `overrideProvider`                   | `combineServices` 里注入假工厂（见服务层文档）                                                             |

工厂保持 `() => import('...')`；别写成 `async () => UserService` 却同步引用类——懒加载会失效。细节见 [服务层](/zh/core/service)。

## Guard / Interceptor / 中间件 → mount

| Nest                                 | aomex                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `@UseGuards(AuthGuard)` / 全局 Guard | `Router({ mount: [auth.authenticate('bearer')] })` 或 `middleware.web` |
| `@UseInterceptors` 改请求            | 中间件里 `await next()` **之前**                                       |
| `@UseInterceptors` 改响应            | `await next()` **之后**，或 envelope / 专用中间件                      |
| `MiddlewareConsumer.forRoutes`       | `WebApp.mount` / `Router.mount` 数组顺序                               |
| `@Public()` 跳过鉴权                 | 拆「公开 Router」；慎用一排 `.skip`（类型仍像已登录）                  |

Guard 对到 [`@aomex/auth`](/zh/plugins/auth)：先建 Auth 实例，再挂 `authenticate`（不要手写读 header 的 `middleware.web` 冒充鉴权）：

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

Interceptor 改请求/响应仍用普通 `middleware.web`。自写中间件与 OpenAPI 钩子见 [中间件](/zh/core/middleware) · [自定义中间件](/zh/advanced/middleware)；扩展策略见 [自定义鉴权策略](/zh/advanced/auth-strategy)。

## 校验：DTO → schema

Nest 的 DTO 类对到 aomex 的 **schema 文件**：`CreateUserDto` → `src/schemas/` 里用 `schema({ … })` 导出的字段表，再挂进 `query()` / `body()` / `params()`。`ValidationPipe` 本身不必迁——mount 上的验证器会先验，失败自动 **400**。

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

aomex——同一约束写成 schema（可按领域放在一个 `user.schema.ts`，或 DTO 一对一拆文件）：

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
| `*.dto.ts` / DTO 类            | `src/schemas/*.schema.ts` 里的 `schema({ … })`       |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]` → `ctx.query`      |
| `@Body() dto: CreateUserDto`   | `mount: [body(createUserSchema)]` → `ctx.body`       |
| `@IsOptional()`                | `.optional()`                                        |
| `@Min` `@Max`                  | `.min` / `.max`                                      |
| `@Type(() => Number)`          | `rule.int()` / `rule.number()`（查询串会按规则转换） |
| 自定义 Pipe                    | [自定义验证器](/zh/advanced/validator) 或中间件      |
| `whitelist: true`              | 只声明过的键进入 `ctx.query` / `ctx.body`            |

见 [验证器](/zh/validators/) · [schema](/zh/validators/schema)。

## 响应与异常

| Nest                             | aomex                                                   |
| -------------------------------- | ------------------------------------------------------- |
| `return value`                   | `ctx.send(value)`                                       |
| `@HttpCode(201)` + return        | `ctx.send(201, value)`                                  |
| `throw new NotFoundException()`  | `ctx.throw(404, '…')`                                   |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')`                                   |
| `HttpException` + 自定义 body    | `ctx.throw` + [formatError](/zh/web/errors) 的 handler  |
| `@Res()` 手动写 res              | 尽量避免；用 `ctx.send` / `ctx.redirect` 保持类型与文档 |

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

Nest 里 `@ApiProperty`、`@ApiTags`、`@ApiBearerAuth` 与 DTO 平行维护。迁到 aomex 后：

- 请求/响应形状来自 `rule` 与 [response()](/zh/web/response)
- 分组与文案见 [Tags](/zh/openapi/tags) · [Markdown 文案](/zh/openapi/markdown)
- 生成与落盘见 [生成 OpenAPI](/zh/openapi/)
- UI 可选 Swagger / Redoc / Scalar：[怎么选文档 UI](/zh/openapi/choose-ui)

不必再为每个字段贴一层 Swagger 装饰器。

## 定时任务与微服务

| Nest                                               | aomex                                                        |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `@Cron` / ScheduleModule                           | Console + [Cron](/zh/plugins/cron)                           |
| 微服务 Transport                                   | 不在本专栏范围；HTTP/WS 见 Web · [WebSocket](/zh/websocket/) |
| 独立 `NestFactory.createApplicationContext` 跑脚本 | [Console 应用](/zh/console/) + 共用 services                 |

## 接下来

1. [服务层](/zh/core/service) — 替代 Module Provider
2. [接口路由](/zh/web/router) — 按文件拆 Controller
3. [schema](/zh/validators/schema) · [验证器](/zh/validators/) — DTO 收成 `*.schema.ts`
4. [身份认证](/zh/plugins/auth) — 替代 Guard
5. [生成 OpenAPI](/zh/openapi/) — 替代 `@nestjs/swagger` 手写装饰器
6. [迁移指南总览](/zh/migrate/)
