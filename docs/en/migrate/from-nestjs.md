---
outline: deep
---

# Migrate from NestJS

Nest organizes HTTP with Modules, Controllers, Providers, and decorators. When moving to aomex, think in this mapping:

| Nest                                | aomex                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `AppModule` + `NestFactory.create`  | `new WebApp({ … })` + `listen`                                                                         |
| `@Controller` + `@Get` / `@Post`    | `Router` + `action` in `src/routers/*.router.ts`                                                       |
| `@Injectable` Provider              | `Service` + `combineServices`                                                                          |
| DTO (`*.dto.ts`) + `ValidationPipe` | [`src/schemas/*.schema.ts`](/en/validators/schema) + route mount `query()` / `body()` / `params()`     |
| Guard / Interceptor / Filter        | `middleware.web`, `auth.authenticate`, `formatError`                                                   |
| `@nestjs/swagger` decorators        | Validators + `response()` + [OpenAPI generation](/en/openapi/)                                         |

You do not need a `*.module.ts` for every feature. Shared mental model: [Migration guide overview](/en/migrate/). If you do not have an aomex project yet, start with [Quick install](/en/starting/installation).

## What this page walks you through

1. Drop the root Module; boot with an explicit `WebApp`
2. Collapse one Controller into one Router file
3. Replace constructor injection with `combineServices`
4. Fold DTOs into `*.schema.ts`, then mount on `query()` / `body()`
5. Map Guard, Interceptor, Exception Filter, and Swagger

## App entry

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

aomex has no root Module: create the app directly and scan routes. A “global prefix” is each `Router({ prefix })` or a shared prefix string:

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
| `useGlobalPipes`                            | Each route mounts its own `query`/`body` (or Router-level shared mount) |
| `useGlobalFilters`                          | [formatError](/en/web/errors) outside routers           |
| `useGlobalInterceptors` / `useGlobalGuards` | Early middleware / auth on `WebApp.mount`               |
| `ConfigModule`                              | [Environment variables](/en/core/env) + plain config modules |
| Lifecycle `onModuleDestroy`                 | Service `onDestroy` / `registerLifecycle`               |

Full required fields and shutdown: [Web app entry](/en/web/).

## Directory mapping

| Common Nest layout          | Suggested aomex landing                                          |
| --------------------------- | ---------------------------------------------------------------- |
| `users/users.module.ts`     | Usually **no** matching file                                     |
| `users/users.controller.ts` | `src/routers/user.router.ts`                                     |
| `users/users.service.ts`    | `src/services/user.service.ts`                                   |
| `users/dto/*.dto.ts` (DTO)  | `src/schemas/*.schema.ts` (1:1 fold; one-offs can inline `rule`) |
| `users/users.guard.ts`      | `src/middlewares/` or `@aomex/auth` strategies                   |
| `main.ts`                   | `src/web.ts` (and `src/cli.ts`)                                  |

Multiple Controllers in one Module can become multiple Router files—you do not have to keep Module boundaries 1:1.

## Routes: Controller → Router file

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

One file per domain; path params / body go on mount:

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

| Nest decorator                           | aomex                                                         |
| ---------------------------------------- | ------------------------------------------------------------- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / …                                     |
| `@Param('id')`                           | `params({ id: rule… })` → `ctx.params.id`                     |
| `@Query()`                               | `query({ … })` → `ctx.query`                                  |
| `@Body()`                                | `body({ … })` → `ctx.body`                                    |
| `@Headers('x-tenant')`                   | Middleware reads `ctx.request.headers` onto ctx, or model in validation as needed |
| `@HttpCode(201)`                         | `ctx.send(201, data)`                                         |
| `@Redirect()`                            | `ctx.redirect`                                                |
| `@Header()`                              | Response header APIs / middleware (follow type hints)         |

For tests or feature flags you can `routers([userRouter])` with instances only—no directory scan. See [HTTP routes](/en/web/router).

::: warning
In Nest, `return value` becomes the response body; in aomex you **must** `ctx.send`. A bare `return data` does not leave the process as a response.
:::

## DI: Provider → service layer

Nest injects via constructors:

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

aomex has **no** request-scoped DI container. Instead:

1. Business classes `extends Service`, `export default class`
2. Register lazy factories with `combineServices`
3. Routes / middleware `import { services } from '@/services'`, then `await services.user.findAll()`

Do **not** put Nest’s `PrismaService` into `combineServices`. The scaffold uses a module-top `export const prisma` with `registerLifecycle` for connections; business code `import { prisma } from '@/services/prisma.service.js'` directly. See `registerLifecycle` on [Service layer](/en/core/service) and [Prisma](/en/plugins/prisma).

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
| `constructor(private x: X)` (business Service) | `import { services }` + `await services.x`                                                              |
| `PrismaService` / injected `PrismaClient`   | `import { prisma } from '@/services/prisma.service.js'` (`registerLifecycle`, **not** in `combineServices`) |
| Request-scoped Provider                     | Usually unnecessary; hang requestId etc. on ctx via middleware                                             |
| `forwardRef` / circular deps                | Split modules or delay `await services.other`; avoid deadlocks in `onInit`                                 |
| Test `overrideProvider`                     | Inject fake factories in `combineServices` (see service-layer docs)                                        |

Keep factories as `() => import('...')`; do not write `async () => UserService` that synchronously references the class—lazy loading breaks. Details: [Service layer](/en/core/service).

## Guard / Interceptor / middleware → mount

| Nest                                 | aomex                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `@UseGuards(AuthGuard)` / global Guard | `Router({ mount: [auth.authenticate('bearer')] })` or `middleware.web` |
| `@UseInterceptors` mutating the request | Middleware **before** `await next()`                                 |
| `@UseInterceptors` mutating the response | **After** `await next()`, or envelope / dedicated middleware         |
| `MiddlewareConsumer.forRoutes`       | Order of `WebApp.mount` / `Router.mount` arrays                        |
| `@Public()` skipping auth            | Split a public Router; use `.skip` sparingly (types still look logged-in) |

Map Guards to [`@aomex/auth`](/en/plugins/auth): build an Auth instance, then mount `authenticate` (do not fake auth with a hand-rolled header-reading `middleware.web`):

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

Interceptors that reshape request/response stay ordinary `middleware.web`. Custom middleware and OpenAPI hooks: [Middleware](/en/core/middleware) · [Custom middleware](/en/advanced/middleware); extending strategies: [Custom auth strategy](/en/advanced/auth-strategy).

## Validation: DTO → schema

Nest DTO classes map to aomex **schema files**: `CreateUserDto` → a field table exported with `schema({ … })` under `src/schemas/`, then mounted on `query()` / `body()` / `params()`. You do not migrate `ValidationPipe` itself—validators on mount run first and fail with **400**.

Nest + class-validator:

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

aomex—same constraints as schema (group by domain in one `user.schema.ts`, or one file per DTO):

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
| `*.dto.ts` / DTO class         | `schema({ … })` in `src/schemas/*.schema.ts`         |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]` → `ctx.query`      |
| `@Body() dto: CreateUserDto`   | `mount: [body(createUserSchema)]` → `ctx.body`       |
| `@IsOptional()`                | `.optional()`                                        |
| `@Min` `@Max`                  | `.min` / `.max`                                      |
| `@Type(() => Number)`          | `rule.int()` / `rule.number()` (query strings convert per rule) |
| Custom Pipe                    | [Custom validators](/en/advanced/validator) or middleware |
| `whitelist: true`              | Only declared keys enter `ctx.query` / `ctx.body`    |

See [Validators](/en/validators/) · [schema](/en/validators/schema).

## Responses and exceptions

| Nest                             | aomex                                                   |
| -------------------------------- | ------------------------------------------------------- |
| `return value`                   | `ctx.send(value)`                                       |
| `@HttpCode(201)` + return        | `ctx.send(201, value)`                                  |
| `throw new NotFoundException()`  | `ctx.throw(404, '…')`                                   |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')`                                   |
| `HttpException` + custom body    | `ctx.throw` + [formatError](/en/web/errors) handler     |
| `@Res()` writing res by hand     | Avoid when possible; use `ctx.send` / `ctx.redirect` for types and docs |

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

## Swagger → OpenAPI generation

In Nest, `@ApiProperty`, `@ApiTags`, `@ApiBearerAuth` are maintained alongside DTOs. After moving to aomex:

- Request/response shapes come from `rule` and [response()](/en/web/response)
- Grouping and copy: [Tags](/en/openapi/tags) · [Markdown copy](/en/openapi/markdown)
- Generate and write to disk: [Generate OpenAPI](/en/openapi/)
- UI choices Swagger / Redoc / Scalar: [Choosing a docs UI](/en/openapi/choose-ui)

You do not need another Swagger decorator layer per field.

## Schedules and microservices

| Nest                                               | aomex                                                        |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `@Cron` / ScheduleModule                           | Console + [Cron](/en/plugins/cron)                           |
| Microservice transports                            | Out of scope here; HTTP/WS: Web · [WebSocket](/en/websocket/) |
| Standalone `NestFactory.createApplicationContext` scripts | [Console app](/en/console/) + shared services           |

## Next steps

1. [Service layer](/en/core/service) — replace Module Providers
2. [HTTP routes](/en/web/router) — split Controllers by file
3. [schema](/en/validators/schema) · [Validators](/en/validators/) — fold DTOs into `*.schema.ts`
4. [Authentication](/en/plugins/auth) — replace Guards
5. [Generate OpenAPI](/en/openapi/) — replace hand-written `@nestjs/swagger` decorators
6. [Migration guide overview](/en/migrate/)
