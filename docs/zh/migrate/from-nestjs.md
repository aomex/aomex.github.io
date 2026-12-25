---
outline: deep
---

# 从 NestJS 迁移

[NestJS](https://docs.nestjs.com/) 用 Module、Controller、Provider 和装饰器组织 HTTP。迁到 aomex 时，可以按这张表想：

| Nest | aomex |
| --- | --- |
| `AppModule` + `NestFactory.create` | `new WebApp({ … })` + `listen` |
| `@Controller` + `@Get` / `@Post` | `src/routers/*.router.ts` 里的 `Router` + `action` |
| `@Injectable` Provider | `Service` + `combineServices` |
| DTO（`*.dto.ts`）+ `ValidationPipe` | [`src/schemas/*.schema.ts`](/zh/validators/schema) + 路由 mount 上的 `query()` / `body()` / `params()` |
| Guard / Interceptor / Filter | 中间件、`auth.authenticate`、`formatError` |
| `@nestjs/swagger` 装饰器 | 验证器 + `response()` + [生成 OpenAPI](/zh/openapi/) |

不必为每个功能再新建 `*.module.ts`。整仓顺序见 [迁移指南总览](/zh/migrate/)。

先按 [快速安装](/zh/starting/installation) 建好 aomex 项目，首页能看到 `Hello World`，Docker 保持运行。再打开原来的 Nest 项目，先锁定一个 Controller，例如 `UsersController`。脚手架已写好 `src/web.ts` 的必填项。迁 Controller 时先加路由文件，不要一上来重写整个入口。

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

aomex 没有根 Module。直接创建应用，路由靠扫目录挂上。「全局前缀」改成各个 `Router({ prefix: '/api/...' })`。

脚手架的 `src/web.ts` 通常已经挂了 `formatError`（统一错误 JSON）。下面是对照用的最小入口，日常不要用它覆盖脚手架文件：

```typescript
// 仅作对照。日常请改脚手架生成的 src/web.ts。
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
| `useGlobalPipes` | 每条路由自己挂 `query` / `body`（或写在 `Router({ mount })`） |
| `useGlobalFilters` | [formatError](/zh/web/errors) 放在 routers 外侧 |
| `useGlobalInterceptors` / `useGlobalGuards` | `WebApp` 的 `mount` 里靠前的中间件 / 鉴权 |
| `ConfigModule` | [环境变量](/zh/core/env) + 普通配置模块 |
| `onModuleDestroy` | Service 的释放钩子，或 `registerLifecycle` |

`pnpm start` 后首页仍是 `Hello World`。完整必填项与关停见 [Web 应用入口](/zh/web/)。

## 目录怎么对

| Nest 常见 | aomex 建议 |
| --- | --- |
| `users/users.module.ts` | 通常不需要对应文件 |
| `users/users.controller.ts` | `src/routers/user.router.ts` |
| `users/users.service.ts` | `src/services/user.service.ts` |
| `users/dto/*.dto.ts` | `src/schemas/*.schema.ts`（只用一次也可以把规则直接写在路由上） |
| `users/users.guard.ts` | `src/middleware/` 或 `@aomex/auth` |
| `main.ts` | `src/web.ts`（以及 `src/cli.ts`） |

一个 Module 里有多个 Controller 时，可以拆成多个 Router 文件，不必保留原来的 Module 边界。

## Controller 收成 Router 文件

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

aomex 必须 `ctx.send`。写成 `return data` 不会自动变成响应体。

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

自测：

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

你应分别看到带 `page: 2` 的列表、`page=abc` 的 422、`{"id":1}`、`/users/abc` 的 422、合法 POST 的 201，以及用户名或邮箱不合法时的 422。

| Nest 装饰器 | aomex |
| --- | --- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / … |
| `@Param('id')` | `params({ id: rule… })`，然后读 `ctx.params.id` |
| `@Query()` | `query({ … })`，然后读 `ctx.query` |
| `@Body()` | `body({ … })`，然后读 `ctx.body` |
| `@Headers('x-tenant')` | 在中间件里读 `ctx.request.headers`，再挂到 ctx |
| `@HttpCode(201)` | `ctx.send(201, data)` |
| `@Redirect()` | `ctx.redirect` |
| `@Header()` | `ctx.response.setHeader`（以类型提示为准） |

测试或特性开关时，可以 `routers([userRouter])` 只挂实例，不必扫目录。见 [接口路由](/zh/web/router)。

## Provider 改成服务层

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

aomex 没有按请求创建的依赖注入容器。做法是：业务类继承 `Service`，并 `export default class`；在 `src/services/index.ts` 用 `combineServices` 登记；路由里 `import { services } from '@/services'`，再 `await services.user.findAll()`。

Nest 的 `PrismaService` 不要放进 `combineServices`。若你创建项目时选了 Prisma，脚手架会生成模块级的 `export const prisma`，业务里直接：

```typescript
import { prisma } from '@/services/prisma.service';
```

连接怎么打开、关停，见 [服务层](/zh/core/service) 和 [Prisma](/zh/orm/prisma)。

为了你现在就能跑通，先写一个不连库的 Service。新建 `src/services/user.service.ts`：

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

打开 `src/services/index.ts`，保留原有键，并加上：

```typescript
user: () => import('./user.service.js'),
```

再把路由改成走服务层。将 `src/routers/user.router.ts` 整文件换成：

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
      return ctx.throw(404, '用户不存在');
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

再执行一遍上一节的 curl。`/users/99` 应是 404。`services.user` 的方法从外面调用时一律 `await`。

| Nest | aomex |
| --- | --- |
| `constructor(private x: X)` | `import { services }` + `await services.x` |
| `PrismaService` / 注入 `PrismaClient` | `import { prisma } from '@/services/prisma.service'`，不进 `combineServices` |
| 请求作用域 Provider | 一般不需要。requestId 这类字段用中间件挂到 ctx |
| `forwardRef` / 循环依赖 | 拆开模块，或延迟到真正调用时再 `await services.其他` |
| 测试时 `overrideProvider` | 见 [服务层](/zh/core/service) 的测试注入 |

正式代码里的工厂保持 `() => import('./user.service.js')`。不要写成已经把类加载进来的形式，否则按需加载会失效。

## Guard 和 Interceptor 改成 mount

| Nest | aomex |
| --- | --- |
| `@UseGuards(AuthGuard)` / 全局 Guard | `Router({ mount: [auth.authenticate('bearer')] })` |
| `@UseInterceptors` 改请求 | 中间件里 `await next()` 之前 |
| `@UseInterceptors` 改响应 | `await next()` 之后，或 envelope / 专用中间件 |
| `MiddlewareConsumer.forRoutes` | `WebApp` 或 `Router` 的 `mount` 数组顺序 |
| `@Public()` 跳过鉴权 | 拆一个不挂登录的公开 Router。到处 skip 时，类型仍可能显示成已登录 |

Guard 对到 [`@aomex/auth`](/zh/web/auth/)。先建 Auth 实例，再挂 `authenticate`。不要手写读 header 的中间件来冒充登录检查。脚手架默认会勾上 Bearer。创建时选了「无」的话：

```bash
pnpm add @aomex/auth
```

下面先用开发令牌，方便 curl。接上用户表后改 `onLoaded`。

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

未带令牌应是 401；带上开发令牌后，stats 为 200，danger 为 204。角色不够时是 403。只挂 `authorize`、忘了先 `authenticate` 时，运行时不会按你的预期工作。

Interceptor 若只是改请求或响应，用普通中间件即可。见 [中间件](/zh/core/middleware) · [自定义中间件](/zh/advanced/middleware)。扩展登录策略见 [自定义鉴权策略](/zh/advanced/auth-strategy)。

## DTO 收成 schema 文件

Nest 的 DTO 类对到 aomex 的 schema 文件。`ValidationPipe` 本身不必迁：mount 上的验证器会先检查，失败自动 **422**。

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

路由改为引用 schema：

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

再跑一遍：`/users?page=2` 应 200；`/users?page=abc` 应 422；合法 POST 应 201。

| Nest | aomex |
| --- | --- |
| `*.dto.ts` / DTO 类 | `src/schemas/*.schema.ts` 里的 `schema({ … })` |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]`，然后读 `ctx.query` |
| `@Body() dto: CreateUserDto` | `mount: [body(createUserSchema)]`，然后读 `ctx.body` |
| `@IsOptional()` | `.optional()` |
| `@Min` `@Max` | `.min` / `.max` |
| `@Type(() => Number)` | `rule.int()` / `rule.number()`（查询串会按规则转换） |
| 自定义 Pipe | [自定义验证器](/zh/advanced/validator) 或中间件 |
| `whitelist: true` | 只有声明过的键会进入 `ctx.query` / `ctx.body` |

见 [验证器](/zh/validators/) · [schema](/zh/validators/schema)。

## 响应和异常怎么写

| Nest | aomex |
| --- | --- |
| `return value` | `ctx.send(value)` |
| `@HttpCode(201)` + return | `ctx.send(201, value)` |
| `throw new NotFoundException()` | `ctx.throw(404, '…')` |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')` |
| `HttpException` + 自定义正文 | `ctx.throw` + [formatError](/zh/web/errors) 的 handler |
| `@Res()` 手动写响应对象 | 尽量继续用 `ctx.send` / `ctx.redirect`，类型和文档才能跟上 |

`GET /users/:id` 在接服务层那一节已经改成：找不到就 `return ctx.throw(404, '用户不存在')`。请继续用 `return`，这样后面的 `ctx.send(user)` 才能把 `user` 收窄成一定存在。

## Swagger、定时任务与脚本

Nest 里 `@ApiProperty`、`@ApiTags`、`@ApiBearerAuth` 常常和 DTO 平行维护。迁到 aomex 后，请求和响应形状来自 `rule` 与 [response()](/zh/web/response)；分组与文案见 [Tags](/zh/openapi/tags) · [Markdown 文案](/zh/openapi/markdown)；生成与落盘见 [生成 OpenAPI](/zh/openapi/)；文档页面可选 Swagger / Redoc / Scalar，见 [怎么选文档 UI](/zh/openapi/choose-ui)。不必再给每个字段贴一层 Swagger 装饰器。若创建项目时选了文档 UI，开发环境下按脚手架提示的地址打开即可。

| Nest | aomex |
| --- | --- |
| `@Cron` / ScheduleModule | Console + [Cron](/zh/console/cron) |
| 微服务 Transport | 不在本篇范围。HTTP 见 Web，长连接见 [WebSocket](/zh/websocket/) |
| 独立上下文跑脚本 | [Console 应用](/zh/console/) + 共用 services |

HTTP 迁完后，另开终端执行 `pnpm aomex hello`，确认指令入口可用。其它框架的对照见 [迁移指南总览](/zh/migrate/)。
