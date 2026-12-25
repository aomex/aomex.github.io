---
outline: deep
---

# Migrate from NestJS

[NestJS](https://docs.nestjs.com/) organizes HTTP with Modules, Controllers, Providers, and decorators. When you move to aomex, you can think in this table:

| Nest | aomex |
| --- | --- |
| `AppModule` + `NestFactory.create` | `new WebApp({ … })` + `listen` |
| `@Controller` + `@Get` / `@Post` | `Router` + `action` in `src/routers/*.router.ts` |
| `@Injectable` Provider | `Service` + `combineServices` |
| DTO (`*.dto.ts`) + `ValidationPipe` | [`src/schemas/*.schema.ts`](/en/validators/schema) + `query()` / `body()` / `params()` on the route mount |
| Guard / Interceptor / Filter | Middleware, `auth.authenticate`, `formatError` |
| `@nestjs/swagger` decorators | Validators + `response()` + [Generate OpenAPI](/en/openapi/) |

You do not need a new `*.module.ts` for every feature. Whole-repo order: [Migration overview](/en/migrate/).

Create an aomex project with [Quick install](/en/starting/installation) first. The home page should show `Hello World`, and Docker should stay running. Then open the original Nest project and pick one Controller, for example `UsersController`. The scaffold already wrote the required items in `src/web.ts`. When you migrate a Controller, add a route file first. Do not rewrite the whole entry at the start.

## Drop the root Module and start with WebApp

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

aomex has no root Module. You create the app directly, and routes mount by scanning a directory. A “global prefix” becomes each `Router({ prefix: '/api/...' })`.

The scaffold `src/web.ts` usually already mounts `formatError` (unified error JSON). The minimal entry below is for comparison. Do not overwrite the scaffold file with it day to day:

```typescript
// Comparison only. Day to day, edit the scaffold-generated src/web.ts.
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:19]
  language: { mode: 'fixed', language: 'en-US' },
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
| `useGlobalPipes` | Each route mounts its own `query` / `body` (or you write them on `Router({ mount })`) |
| `useGlobalFilters` | [formatError](/en/web/errors) outside routers |
| `useGlobalInterceptors` / `useGlobalGuards` | Middleware / auth near the front of `WebApp` `mount` |
| `ConfigModule` | [Environment variables](/en/core/env) + ordinary config modules |
| `onModuleDestroy` | Service teardown hooks, or `registerLifecycle` |

After `pnpm start`, the home page is still `Hello World`. Full required fields and shutdown: [Web app entry](/en/web/).

## How directories map

| Common in Nest | Suggested in aomex |
| --- | --- |
| `users/users.module.ts` | Usually no matching file |
| `users/users.controller.ts` | `src/routers/user.router.ts` |
| `users/users.service.ts` | `src/services/user.service.ts` |
| `users/dto/*.dto.ts` | `src/schemas/*.schema.ts` (if used once, you can write the rules on the route) |
| `users/users.guard.ts` | `src/middleware/` or `@aomex/auth` |
| `main.ts` | `src/web.ts` (and `src/cli.ts`) |

If one Module has several Controllers, you can split them into several Router files. You do not have to keep the old Module boundary.

## Collapse a Controller into a Router file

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

aomex must `ctx.send`. Writing `return data` does not automatically become the response body.

Create `src/routers/user.router.ts`:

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

Check:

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

You should see a list with `page: 2`, 422 for `page=abc`, `{"id":1}`, 422 for `/users/abc`, 201 for a valid POST, and 422 when the username or email is invalid.

| Nest decorator | aomex |
| --- | --- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / … |
| `@Param('id')` | `params({ id: rule… })`, then read `ctx.params.id` |
| `@Query()` | `query({ … })`, then read `ctx.query` |
| `@Body()` | `body({ … })`, then read `ctx.body` |
| `@Headers('x-tenant')` | Read `ctx.request.headers` in middleware, then attach onto ctx |
| `@HttpCode(201)` | `ctx.send(201, data)` |
| `@Redirect()` | `ctx.redirect` |
| `@Header()` | `ctx.response.setHeader` (follow type hints) |

For tests or feature flags, you can `routers([userRouter])` and mount instances only, without scanning a directory. See [HTTP routes](/en/web/router).

## Turn Providers into the service layer

Nest uses constructor injection:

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

aomex has no per-request DI container. The approach: business classes extend `Service` and `export default class`; register them in `src/services/index.ts` with `combineServices`; in routes `import { services } from '@/services'`, then `await services.user.findAll()`.

Do not put Nest’s `PrismaService` into `combineServices`. If you picked Prisma when you created the project, the scaffold generates a module-level `export const prisma`. In business code, import it directly:

```typescript
import { prisma } from '@/services/prisma.service';
```

How connections open and shut down: [Service layer](/en/core/service) and [Prisma](/en/orm/prisma).

So you can run this now, first write a Service that does not talk to the database. Create `src/services/user.service.ts`:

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

Open `src/services/index.ts`, keep the existing keys, and add:

```typescript
user: () => import('./user.service.js'),
```

Then change the routes to go through the service layer. Replace the whole `src/routers/user.router.ts` with:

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
      return ctx.throw(404, 'User not found');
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

Run the curl commands from the previous section again. `/users/99` should be 404. Methods on `services.user` are always `await`ed from the outside.

| Nest | aomex |
| --- | --- |
| `constructor(private x: X)` | `import { services }` + `await services.x` |
| `PrismaService` / inject `PrismaClient` | `import { prisma } from '@/services/prisma.service'`, not in `combineServices` |
| Request-scoped Provider | Usually unnecessary. Fields such as requestId attach onto ctx with middleware |
| `forwardRef` / circular dependency | Split modules, or delay until the real call with `await services.other` |
| `overrideProvider` in tests | Test injection on [Service layer](/en/core/service) |

In real code, keep factories as `() => import('./user.service.js')`. Do not write a form that already loaded the class, or on-demand loading will not work.

## Turn Guards and Interceptors into mount

| Nest | aomex |
| --- | --- |
| `@UseGuards(AuthGuard)` / global Guard | `Router({ mount: [auth.authenticate('bearer')] })` |
| `@UseInterceptors` that change the request | Before `await next()` in middleware |
| `@UseInterceptors` that change the response | After `await next()`, or envelope / dedicated middleware |
| `MiddlewareConsumer.forRoutes` | Order of the `mount` array on `WebApp` or `Router` |
| `@Public()` skip auth | Split a public Router that does not mount login. If you skip everywhere, types may still look signed-in |

Guards map to [`@aomex/auth`](/en/web/auth/). Create an Auth instance first, then mount `authenticate`. Do not hand-write middleware that reads headers to fake a login check. The scaffold checks Bearer by default. If you picked “none” at create time:

```bash
pnpm add @aomex/auth
```

Use a development token below so curl is easy. After you connect a user table, change `onLoaded`.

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

Without a token you should get 401. With the development token, stats is 200 and danger is 204. If the role is too low, you get 403. If you only mount `authorize` and forget `authenticate` first, runtime will not behave as you expect.

If an Interceptor only changes the request or response, ordinary middleware is enough. See [Middleware](/en/core/middleware) · [Custom middleware](/en/advanced/middleware). Extending login strategies: [Custom auth strategy](/en/advanced/auth-strategy).

## Collapse DTOs into schema files

Nest DTO classes map to aomex schema files. You do not migrate `ValidationPipe` itself: validators on mount check first, and failure returns **422** automatically.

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

Create `src/schemas/user.schema.ts`:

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

Change the routes to reference the schema:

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

Run again: `/users?page=2` should be 200; `/users?page=abc` should be 422; a valid POST should be 201.

| Nest | aomex |
| --- | --- |
| `*.dto.ts` / DTO class | `schema({ … })` in `src/schemas/*.schema.ts` |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]`, then read `ctx.query` |
| `@Body() dto: CreateUserDto` | `mount: [body(createUserSchema)]`, then read `ctx.body` |
| `@IsOptional()` | `.optional()` |
| `@Min` `@Max` | `.min` / `.max` |
| `@Type(() => Number)` | `rule.int()` / `rule.number()` (query strings convert according to the rule) |
| Custom Pipe | [Custom validator](/en/advanced/validator) or middleware |
| `whitelist: true` | Only declared keys enter `ctx.query` / `ctx.body` |

See [Validators](/en/validators/) · [schema](/en/validators/schema).

## How to write responses and exceptions

| Nest | aomex |
| --- | --- |
| `return value` | `ctx.send(value)` |
| `@HttpCode(201)` + return | `ctx.send(201, value)` |
| `throw new NotFoundException()` | `ctx.throw(404, '…')` |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')` |
| `HttpException` + custom body | `ctx.throw` + the handler on [formatError](/en/web/errors) |
| `@Res()` writing the response object by hand | Prefer `ctx.send` / `ctx.redirect`, so types and docs can keep up |

`GET /users/:id` was already changed in the service-layer section: if the user is missing, `return ctx.throw(404, 'User not found')`. Keep using `return`, so the later `ctx.send(user)` can narrow `user` to definitely present.

## Swagger, Cron, and scripts

In Nest, `@ApiProperty`, `@ApiTags`, and `@ApiBearerAuth` are often maintained in parallel with DTOs. After you move to aomex, request and response shapes come from `rule` and [response()](/en/web/response). Grouping and copy: [Tags](/en/openapi/tags) · [Markdown copy](/en/openapi/markdown). Generation and writing to disk: [Generate OpenAPI](/en/openapi/). Docs pages can be Swagger / Redoc / Scalar: [How to choose a docs UI](/en/openapi/choose-ui). You no longer paste a Swagger decorator on every field. If you picked a docs UI when you created the project, open the URL the scaffold printed in development.

| Nest | aomex |
| --- | --- |
| `@Cron` / ScheduleModule | Console + [Cron](/en/console/cron) |
| Microservice Transport | Out of scope for this page. HTTP is Web; long-lived connections: [WebSocket](/en/websocket/) |
| Running scripts in a standalone context | [Console app](/en/console/) + shared services |

After HTTP is migrated, open another terminal and run `pnpm aomex hello` to confirm the command entry works. Comparisons for other frameworks: [Migration overview](/en/migrate/).
