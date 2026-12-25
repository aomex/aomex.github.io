---
outline: deep
---

# Миграция с NestJS

[NestJS](https://docs.nestjs.com/) собирает HTTP через Module, Controller, Provider и декораторы. При переносе на aomex можно мыслить по этой таблице:

| Nest | aomex |
| --- | --- |
| `AppModule` + `NestFactory.create` | `new WebApp({ … })` + `listen` |
| `@Controller` + `@Get` / `@Post` | `Router` + `action` в `src/routers/*.router.ts` |
| Provider с `@Injectable` | `Service` + `combineServices` |
| DTO (`*.dto.ts`) + `ValidationPipe` | [`src/schemas/*.schema.ts`](/ru/validators/schema) + `query()` / `body()` / `params()` в mount маршрута |
| Guard / Interceptor / Filter | Middleware, `auth.authenticate`, `formatError` |
| Декораторы `@nestjs/swagger` | Валидаторы + `response()` + [генерация OpenAPI](/ru/openapi/) |

Для каждой функции не нужно заново создавать `*.module.ts`. Порядок по всему репозиторию — в [обзоре миграции](/ru/migrate/).

Сначала создайте проект aomex по [быстрой установке](/ru/starting/installation), на главной должно быть `Hello World`, Docker оставьте запущенным. Потом откройте старый проект Nest и зафиксируйте один Controller, например `UsersController`. Генератор уже написал обязательные пункты в `src/web.ts`. При переносе Controller сначала добавляйте файлы маршрутов, не переписывайте весь вход сразу.

## Убрать корневой Module и поднять сервер через WebApp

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

В aomex нет корневого Module. Приложение создаётся напрямую, маршруты вешаются сканированием каталога. «Глобальный префикс» становится `Router({ prefix: '/api/...' })` у каждого файла.

В `src/web.ts` генератора обычно уже повешен `formatError` (единый JSON ошибок). Ниже минимальный вход для сопоставления; в работе им файл генератора не перекрывайте:

```typescript
// Только для сопоставления. В работе правьте src/web.ts, который сгенерировал каркас.
import { formatError, routers, WebApp } from '@aomex/web';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:19]
  language: { mode: 'fixed', language: 'ru-RU' },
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
| `useGlobalPipes` | Каждый маршрут сам вешает `query` / `body` (или это пишется в `Router({ mount })`) |
| `useGlobalFilters` | [formatError](/ru/web/errors) снаружи от routers |
| `useGlobalInterceptors` / `useGlobalGuards` | Middleware / аутентификация ближе к началу `mount` у `WebApp` |
| `ConfigModule` | [Переменные окружения](/ru/core/env) + обычный модуль конфига |
| `onModuleDestroy` | Хук освобождения Service или `registerLifecycle` |

После `pnpm start` на главной по-прежнему `Hello World`. Полный список обязательных пунктов и остановка — на странице [вход Web-приложения](/ru/web/).

## Как сопоставить каталоги

| Обычно в Nest | Рекомендация в aomex |
| --- | --- |
| `users/users.module.ts` | Обычно отдельный файл не нужен |
| `users/users.controller.ts` | `src/routers/user.router.ts` |
| `users/users.service.ts` | `src/services/user.service.ts` |
| `users/dto/*.dto.ts` | `src/schemas/*.schema.ts` (если правило нужно один раз, можно писать прямо на маршруте) |
| `users/users.guard.ts` | `src/middleware/` или `@aomex/auth` |
| `main.ts` | `src/web.ts` (и `src/cli.ts`) |

Если в одном Module несколько Controller, можно разнести их по нескольким файлам Router и не сохранять границу старого Module.

## Controller свернуть в файл Router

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

В aomex обязательно `ctx.send`. `return data` само не станет телом ответа.

Создайте `src/routers/user.router.ts`:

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

Проверка:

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

Должны соответственно увидеть список с `page: 2`, 422 на `page=abc`, `{"id":1}`, 422 на `/users/abc`, 201 на корректный POST и 422, если имя или почта неверные.

| Декоратор Nest | aomex |
| --- | --- |
| `@Get` `@Post` `@Put` `@Patch` `@Delete` | `router.get` / `post` / … |
| `@Param('id')` | `params({ id: rule… })`, затем читать `ctx.params.id` |
| `@Query()` | `query({ … })`, затем читать `ctx.query` |
| `@Body()` | `body({ … })`, затем читать `ctx.body` |
| `@Headers('x-tenant')` | В middleware читать `ctx.request.headers` и вешать на ctx |
| `@HttpCode(201)` | `ctx.send(201, data)` |
| `@Redirect()` | `ctx.redirect` |
| `@Header()` | `ctx.response.setHeader` (ориентируйтесь на подсказки типов) |

Для тестов или feature flag можно `routers([userRouter])` повесить только экземпляры, без сканирования каталога. См. [маршруты API](/ru/web/router).

## Provider заменить слоем сервисов

Nest опирается на инъекцию через конструктор:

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

В aomex нет контейнера DI, который создаёт зависимости на каждый запрос. Делается так: бизнес-класс наследует `Service` и пишется `export default class`; в `src/services/index.ts` регистрируете через `combineServices`; в маршруте `import { services } from '@/services'`, затем `await services.user.findAll()`.

`PrismaService` из Nest не кладите в `combineServices`. Если при создании проекта выбран Prisma, генератор создаст модульный `export const prisma`, в бизнесе просто:

```typescript
import { prisma } from '@/services/prisma.service';
```

Как открывается и закрывается соединение — [слой сервисов](/ru/core/service) и [Prisma](/ru/orm/prisma).

Чтобы можно было сразу прогнать, сначала напишите Service без базы. Создайте `src/services/user.service.ts`:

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

Откройте `src/services/index.ts`, оставьте существующие ключи и добавьте:

```typescript
user: () => import('./user.service.js'),
```

Потом перепишите маршруты так, чтобы они шли через слой сервисов. Замените весь файл `src/routers/user.router.ts` на:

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
      return ctx.throw(404, 'Пользователь не найден');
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

Снова выполните curl из прошлого раздела. `/users/99` должен дать 404. Методы `services.user` снаружи всегда вызывайте с `await`.

| Nest | aomex |
| --- | --- |
| `constructor(private x: X)` | `import { services }` + `await services.x` |
| `PrismaService` / инъекция `PrismaClient` | `import { prisma } from '@/services/prisma.service'`, в `combineServices` не класть |
| Provider с областью запроса | Обычно не нужен. Поля вроде requestId вешайте на ctx через middleware |
| `forwardRef` / циклическая зависимость | Разделить модули или отложить до реального вызова и тогда `await services.другое` |
| `overrideProvider` в тестах | См. тестовую подмену на странице [слой сервисов](/ru/core/service) |

В рабочем коде фабрика остаётся `() => import('./user.service.js')`. Не пишите форму, где класс уже загружен, иначе загрузка по необходимости перестанет работать.

## Guard и Interceptor переписать на mount

| Nest | aomex |
| --- | --- |
| `@UseGuards(AuthGuard)` / глобальный Guard | `Router({ mount: [auth.authenticate('bearer')] })` |
| `@UseInterceptors` меняет запрос | В middleware до `await next()` |
| `@UseInterceptors` меняет ответ | После `await next()`, либо envelope / отдельный middleware |
| `MiddlewareConsumer.forRoutes` | Порядок массива `mount` у `WebApp` или `Router` |
| `@Public()` пропускает аутентификацию | Вынести публичный Router без входа. Если везде skip, типы всё ещё могут показывать, что пользователь вошёл |

Guard сопоставляется с [`@aomex/auth`](/ru/web/auth/). Сначала создайте экземпляр Auth, потом повесьте `authenticate`. Не пишите middleware, который читает header и выдаёт себя за проверку входа. Генератор по умолчанию отмечает Bearer. Если при создании выбрали «нет»:

```bash
pnpm add @aomex/auth
```

Ниже сначала токен разработки, чтобы было удобно curl. После подключения таблицы пользователей поменяйте `onLoaded`.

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

Без токена должно быть 401; с токеном разработки stats — 200, danger — 204. Если роли не хватает — 403. Если повесить только `authorize` и забыть сначала `authenticate`, в рантайме это будет работать не так, как вы ожидаете.

Если Interceptor только меняет запрос или ответ, достаточно обычного middleware. См. [middleware](/ru/core/middleware) · [свой middleware](/ru/advanced/middleware). Расширение стратегий входа — [своя стратегия аутентификации](/ru/advanced/auth-strategy).

## DTO свернуть в файл schema

Классы DTO из Nest сопоставляются с файлами schema в aomex. Сам `ValidationPipe` переносить не нужно: валидаторы в mount проверяют первыми, при ошибке автоматически **422**.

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

Создайте `src/schemas/user.schema.ts`:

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

Маршруты начинают ссылаться на schema:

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

Снова прогоните: `/users?page=2` должен дать 200; `/users?page=abc` — 422; корректный POST — 201.

| Nest | aomex |
| --- | --- |
| `*.dto.ts` / класс DTO | `schema({ … })` в `src/schemas/*.schema.ts` |
| `@Query() query: ListUsersDto` | `mount: [query(listUsersSchema)]`, затем читать `ctx.query` |
| `@Body() dto: CreateUserDto` | `mount: [body(createUserSchema)]`, затем читать `ctx.body` |
| `@IsOptional()` | `.optional()` |
| `@Min` `@Max` | `.min` / `.max` |
| `@Type(() => Number)` | `rule.int()` / `rule.number()` (строка запроса преобразуется по правилу) |
| Свой Pipe | [свой валидатор](/ru/advanced/validator) или middleware |
| `whitelist: true` | В `ctx.query` / `ctx.body` попадают только объявленные ключи |

См. [валидаторы](/ru/validators/) · [schema](/ru/validators/schema).

## Как писать ответ и исключения

| Nest | aomex |
| --- | --- |
| `return value` | `ctx.send(value)` |
| `@HttpCode(201)` + return | `ctx.send(201, value)` |
| `throw new NotFoundException()` | `ctx.throw(404, '…')` |
| `throw new ForbiddenException()` | `ctx.throw(403, '…')` |
| `HttpException` + своё тело | `ctx.throw` + handler у [formatError](/ru/web/errors) |
| Ручная запись в объект ответа через `@Res()` | По возможности оставляйте `ctx.send` / `ctx.redirect`, иначе типы и документация не успеют |

`GET /users/:id` в разделе про слой сервисов уже переписан: если пользователя нет — `return ctx.throw(404, 'Пользователь не найден')`. Продолжайте писать `return`, чтобы следующий `ctx.send(user)` сузил `user` до точно существующего.

## Swagger, Cron и скрипты

В Nest `@ApiProperty`, `@ApiTags`, `@ApiBearerAuth` часто ведутся параллельно с DTO. После переноса на aomex форма запроса и ответа берётся из `rule` и [response()](/ru/web/response); группировка и тексты — [Tags](/ru/openapi/tags) · [тексты Markdown](/ru/openapi/markdown); генерация и запись на диск — [генерация OpenAPI](/ru/openapi/); страницу документации можно выбрать Swagger / Redoc / Scalar, см. [как выбрать UI документации](/ru/openapi/choose-ui). Не нужно снова вешать слой декораторов Swagger на каждое поле. Если при создании проекта выбрали UI документации, в разработке откройте адрес из подсказки генератора.

| Nest | aomex |
| --- | --- |
| `@Cron` / ScheduleModule | Console + [Cron](/ru/console/cron) |
| Transport микросервисов | Вне этой статьи. HTTP — Web, долгие соединения — [WebSocket](/ru/websocket/) |
| Скрипты в отдельном контексте | [Приложение Console](/ru/console/) + общие services |

После переноса HTTP откройте ещё один терминал и выполните `pnpm aomex hello`, чтобы убедиться, что вход команд доступен. Сопоставление с другими фреймворками — в [обзоре миграции](/ru/migrate/).
