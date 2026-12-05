---
outline: deep
---

# Миграция с NestJS

Nest организует HTTP через Module, Controller, Provider и декораторы. При переносе на aomex ориентируйся на эту таблицу:

| Nest                                | aomex                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `AppModule` + `NestFactory.create`  | `new WebApp({ … })` + `listen`                                                                         |
| `@Controller` + `@Get` / `@Post`    | `Router` + `action` в `src/routers/*.router.ts`                                                     |
| `@Injectable` Provider              | `Service` + `combineServices`                                                                          |
| DTO (`*.dto.ts`) + `ValidationPipe` | [`src/schemas/*.schema.ts`](/ru/validators/schema) + `query()` / `body()` / `params()` в mount маршрута |
| Guard / Interceptor / Filter        | `middleware.web`, `auth.authenticate`, `formatError`                                                   |
| декораторы `@nestjs/swagger`            | валидаторы + `response()` + [генерация OpenAPI](/ru/openapi/)                                                   |

Для каждой фичи отдельный `*.module.ts` не нужен. Общая картина — [обзор миграции](/ru/migrate/). Если проекта aomex ещё нет — сначала [быстрая установка](/ru/starting/installation).

## Что сделаешь на этой странице

1. Уберёшь корневой Module, поднимешь сервис явным `WebApp`
2. Сожмёшь один Controller в один файл Router
3. Заменишь конструкторную инъекцию на `combineServices`
4. Сведёшь DTO в `*.schema.ts` и повесишь на `query()` / `body()`
5. Сопоставишь Guard, Interceptor, Exception Filter, Swagger

## Вход приложения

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

В aomex корневого Module нет: создаёшь приложение напрямую, маршруты сканируются из каталога; «глобальный prefix» — через `Router({ prefix })` у каждого или общий prefix:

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
| `useGlobalPipes`                            | каждая маршрут сама вешает `query`/`body` (или общий mount на Router) |
| `useGlobalFilters`                          | [formatError](/ru/web/errors) снаружи routers         |
| `useGlobalInterceptors` / `useGlobalGuards` | middleware / auth ближе к началу `WebApp.mount`                      |
| `ConfigModule`                              | [переменные окружения](/ru/core/env) + обычный config-модуль                 |
| lifecycle `onModuleDestroy`                  | `onDestroy` / `registerLifecycle` у Service            |

Полный список обязательных полей и shutdown — [вход Web-приложения](/ru/web/).

## Как сопоставить каталоги

| Обычно в Nest                   | Рекомендация aomex                                                   |
| --------------------------- | ------------------------------------------------------------ |
| `users/users.module.ts`     | обычно **не нужен**                                       |
| `users/users.controller.ts` | `src/routers/user.router.ts`                                 |
| `users/users.service.ts`    | `src/services/user.service.ts`                               |
| `users/dto/*.dto.ts` (DTO) | `src/schemas/*.schema.ts` (1:1; если один раз — можно inline `rule`) |
| `users/users.guard.ts`      | `src/middlewares/` или стратегия `@aomex/auth`                     |
| `main.ts`                   | `src/web.ts` (и `src/cli.ts`)                              |

Несколько Controller в одном Module можно разнести по нескольким файлам Router — границы Module 1:1 сохранять не обязательно.

## Маршруты: Controller → файл Router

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

Файл по домену; path-параметры / body — в mount:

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

| Декоратор Nest                              | aomex                                                         |
| ---------------------------------------- | ------------------------------------------------------------- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / …                                     |
| `@Param('id')`                           | `params({ id: rule… })` → `ctx.params.id`                     |
| `@Query()`                               | `query({ … })` → `ctx.query`                                  |
| `@Body()`                                | `body({ … })` → `ctx.body`                                    |
| `@Headers('x-tenant')`                   | middleware читает `ctx.request.headers` и вешает на ctx, или моделируй в слое валидации |
| `@HttpCode(201)`                         | `ctx.send(201, data)`                                         |
| `@Redirect()`                            | `ctx.redirect`                                                |
| `@Header()`                              | response headers API / middleware (по типам)                         |

В тестах или feature-флагах можно `routers([userRouter])` только с инстансами, без сканирования каталога. См. [маршруты API](/ru/web/router).

::: warning
В Nest `return value` становится телом ответа; в aomex **нужен** `ctx.send`. Один `return data` наружу сам не уйдёт.
:::

## DI: Provider → сервисный слой

Nest через конструктор:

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

В aomex **нет** request-scoped DI-контейнера. Делай так:

1. Бизнес-класс `extends Service`, `export default class`
2. `combineServices` регистрирует ленивые фабрики
3. Маршрут / middleware: `import { services } from '@/services'`, затем `await services.user.findAll()`

Nest-овский `PrismaService` **не** клади в `combineServices`. В scaffold — модульный top-level `export const prisma`, соединение через `registerLifecycle`; в бизнесе `import { prisma } from '@/services/prisma.service.js'`. См. `registerLifecycle` в [сервисном слое](/ru/core/service), [Prisma](/ru/plugins/prisma).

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
| `constructor(private x: X)` (бизнес-Service) | `import { services }` + `await services.x`                                                                 |
| `PrismaService` / инъекция `PrismaClient`       | `import { prisma } from '@/services/prisma.service.js'` (`registerLifecycle`, **не** в `combineServices`) |
| request-scoped Provider                         | обычно не нужен; requestId и т.п. — middleware на ctx                                                                  |
| `forwardRef` / циклические зависимости                     | разнеси модули или отложи `await services.другой`; не зависай взаимно в `onInit`                                             |
| `overrideProvider` в тестах                   | подставь фейковую фабрику в `combineServices` (см. док сервисного слоя)                                                             |

Фабрики держи как `() => import('...')`; не пиши `async () => UserService` с синхронной ссылкой на класс — ленивая загрузка сломается. Подробнее — [сервисный слой](/ru/core/service).

## Guard / Interceptor / middleware → mount

| Nest                                 | aomex                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `@UseGuards(AuthGuard)` / глобальный Guard | `Router({ mount: [auth.authenticate('bearer')] })` или `middleware.web` |
| `@UseInterceptors` меняет запрос            | в middleware **до** `await next()`                                       |
| `@UseInterceptors` меняет ответ            | **после** `await next()`, или envelope / отдельный middleware                      |
| `MiddlewareConsumer.forRoutes`       | порядок массивов `WebApp.mount` / `Router.mount`                               |
| `@Public()` пропускает auth                 | вынеси «публичный Router»; осторожнее с рядом `.skip` (типы всё ещё как «залогинен»)                  |

Guard сопоставляй с [`@aomex/auth`](/ru/plugins/auth): сначала инстанс Auth, затем `authenticate` (не маскируй auth самописным `middleware.web`, который читает header):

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

Interceptor, меняющий запрос/ответ, — обычный `middleware.web`. Свои middleware и хуки OpenAPI — [middleware](/ru/core/middleware) · [кастомный middleware](/ru/advanced/middleware); расширение стратегий — [кастомная стратегия auth](/ru/advanced/auth-strategy).

## Валидация: DTO → schema

DTO-классы Nest соответствуют **файлам schema** aomex: `CreateUserDto` → таблица полей через `schema({ … })` в `src/schemas/`, затем в `query()` / `body()` / `params()`. Сам `ValidationPipe` переносить не нужно — валидаторы в mount проверяют заранее, при ошибке автоматически **400**.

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

aomex — те же ограничения как schema (по домену в одном `user.schema.ts` или 1:1 файл на DTO):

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
| `*.dto.ts` / DTO-класс            | `schema({ … })` в `src/schemas/*.schema.ts`       |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]` → `ctx.query`      |
| `@Body() dto: CreateUserDto`   | `mount: [body(createUserSchema)]` → `ctx.body`       |
| `@IsOptional()`                | `.optional()`                                        |
| `@Min` `@Max`                  | `.min` / `.max`                                      |
| `@Type(() => Number)`          | `rule.int()` / `rule.number()` (query string конвертируется по правилу) |
| кастомный Pipe                    | [кастомный валидатор](/ru/advanced/validator) или middleware      |
| `whitelist: true`              | в `ctx.query` / `ctx.body` попадают только объявленные ключи            |

См. [валидаторы](/ru/validators/) · [schema](/ru/validators/schema).

## Ответ и исключения

| Nest                             | aomex                                                   |
| -------------------------------- | ------------------------------------------------------- |
| `return value`                   | `ctx.send(value)`                                       |
| `@HttpCode(201)` + return        | `ctx.send(201, value)`                                  |
| `throw new NotFoundException()`  | `ctx.throw(404, '…')`                                   |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')`                                   |
| `HttpException` + кастомное body    | `ctx.throw` + handler [formatError](/ru/web/errors)  |
| `@Res()` и ручная запись res              | по возможности избегай; `ctx.send` / `ctx.redirect` сохраняют типы и документацию |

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

## Swagger → генерация OpenAPI

В Nest `@ApiProperty`, `@ApiTags`, `@ApiBearerAuth` поддерживаются параллельно с DTO. После перехода на aomex:

- форма запроса/ответа — из `rule` и [response()](/ru/web/response)
- группировка и тексты — [Tags](/ru/openapi/tags) · [Markdown-тексты](/ru/openapi/markdown)
- генерация и выгрузка на диск — [генерация OpenAPI](/ru/openapi/)
- UI: Swagger / Redoc / Scalar — [как выбрать UI документации](/ru/openapi/choose-ui)

Отдельный слой Swagger-декораторов на каждое поле больше не нужен.

## Расписание и микросервисы

| Nest                                               | aomex                                                        |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `@Cron` / ScheduleModule                           | Console + [Cron](/ru/plugins/cron)                           |
| Transport микросервисов                                   | вне этой колонки; HTTP/WS — Web · [WebSocket](/ru/websocket/) |
| отдельный `NestFactory.createApplicationContext` для скриптов | [Console-приложение](/ru/console/) + общие services                 |

## Дальше

1. [Сервисный слой](/ru/core/service) — вместо Module Provider
2. [Маршруты API](/ru/web/router) — Controller по файлам
3. [schema](/ru/validators/schema) · [валидаторы](/ru/validators/) — DTO → `*.schema.ts`
4. [Аутентификация](/ru/plugins/auth) — вместо Guard
5. [Генерация OpenAPI](/ru/openapi/) — вместо ручных декораторов `@nestjs/swagger`
6. [Обзор миграции](/ru/migrate/)
