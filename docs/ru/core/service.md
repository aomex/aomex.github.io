---
outline: deep
---

# Сервисный слой

Если в action маршрута и запрос к базе, и вызов стороннего API, и чтение/запись кэша, обработчик толстеет, а Web, Console и Cron не могут делить одну и ту же логику. **Сервисный слой (Service)** собирает эти бизнес-действия в класс и наружу отдаёт только обычные методы. Затем `combineServices` собирает типизированный мешок `services`, и везде вызываются одни и те же имена.

Дальше ты создашь `UserService`, добавишь его в `src/services/index.ts` и в маршруте вызовешь `await services.user.findById(1)`. Если проект уже поднят через [быструю установку](/ru/starting/installation), `src/services/` часто уже есть; если нет — иди по шагам с пустого файла. Слой сервисов лежит в `@aomex/common`, отдельный пакет не нужен.

## Сначала минимальный Service

**Создай** `src/services/user.service.ts`. Имя класса должно заканчиваться на `Service`, экспорт — `export default`: так загрузчику проще, и не нужно угадывать, какой класс модуль отдаёт.

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  private cache = new Map<number, { name: string }>();

  protected override async onInit(): Promise<void> {
    this.cache.set(1, { name: 'Ada' });
  }

  protected override async onDestroy(): Promise<void> {
    this.cache.clear();
  }

  async findById(id: number) {
    return this.cache.get(id) ?? null;
  }
}
```

`onInit` выполняется один раз, когда сервис впервые используется (или если имя есть в `eager` ниже). Подходит для прогрева и чтения конфига. `onDestroy` вызывают `WebApp` / `ConsoleApp` при остановке процесса: очистка локального кэша, освобождение ресурсов, которые держит этот сервис. Оба метода оставляй `protected` — маршруты их не видят. Бизнес наружу — обычные методы, например `findById`. Снаружи типы всегда считают результат Promise, поэтому пиши `await`.

Если сам сделаешь `new UserService()` в обход `combineServices`, остановка этот экземпляр не закроет, и удерживаемые ресурсы могут утечь.

## Собери мешок через combineServices

**Открой** `src/services/index.ts` (нет файла — создай). Каждое значение в `combineServices` должно быть асинхронной фабрикой. В проде — ленивая загрузка:

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  user: () => import('./user.service.js'), // [!code highlight]
});
```

`.js` в `./user.service.js` — запись TypeScript / Node ESM. Исходный файл по-прежнему `user.service.ts`.

Бизнес-код по необходимости делает `import { services } from '@/services'`. Мешок создаётся при первом import. Во входном файле не нужен второй «побочный import».

При остановке:

- Когда `WebApp` получает `SIGINT` / `SIGTERM` (и хвост shutdown), он уничтожает экземпляры, которые **уже загружены**, вызывает `onDestroy`, затем эмитит событие `exit` (сам `process.exit` не вызывает). См. [вход Web · shutdown](/ru/web/#shutdown).
- `ConsoleApp` делает то же при явном `await app.exit()`, а также при `SIGINT` / `SIGTERM` / `beforeExit`: уничтожает загруженные экземпляры, вызывает `onDestroy`, затем `exit`, без `process.exit`.

Вызов сервиса, который так и не был загружен, после начала остановки бросает ошибку.

## Вызови из маршрута

В файле маршрута импортируй мешок. Если в проекте уже есть [логирование](/ru/core/logger), можно вместе записать строку:

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { params } from '@aomex/web';
import { services } from '@/services';
import { logger } from '@/services/logger.service';

export const router = new Router();

router.get('/users/:id', {
  mount: [
    params({
      id: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id); // [!code focus:3]
    logger.info(`Пользователь запрошен ${user?.name ?? ''}`);
    ctx.send(user);
  },
});
```

У `await services.user.findById(1)` полное дополнение аргументов и результата. `onInit`, `onDestroy` и `private`-поля на `services.user` не появляются. Внутри класса по-прежнему `this.foo()`; между классами — `await services.other.foo()`.

## Как проверить, что получилось

Запусти из корня проекта:

```bash
pnpm start
```

Открой в браузере `http://localhost:3000/users/1` (порт — твой `PORT`). Если в `onInit` записано `{ name: 'Ada' }`, увидишь примерно:

```json
{ "name": "Ada" }
```

Если висит logger, в терминале ещё будет строка вроде «Пользователь запрошен Ada». `/users/2` вернёт `null`, если такого id нет в кэше.

## В тестах подмени реализацию

Прод откладывает загрузку, холодный старт легче:

```typescript
user: () => import('./user.service.js'),
```

В тестах, когда нужна подделка, можно написать асинхронную фабрику, которая возвращает класс:

```typescript
user: async () => {
  return FakeUserService;
},
```

В бизнес-коде не пиши `async () => { return UserService; }`. Класс уже в памяти вместе с текущим модулем, ленивая загрузка ничего не даёт. В проде всегда `() => import('./user.service.js')`; «вернуть класс напрямую» — только для тестов. Загрузчик также не принимает сам класс `UserService`: типы это отсекут.

## Готовность сразу при старте процесса: eager

По умолчанию сервисы ленивые: первый `await services.xxx` создаёт экземпляр и гоняет `onInit`. Имена в `eager` строятся до возврата `combineServices` — для бизнес-Service, которые должны быть готовы сразу при старте.

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  {
    user: () => import('./user.service.js'),
  },
  { eager: ['user'] }, // [!code highlight]
);
```

Локальные пробы и крошечный CLI могут обойтись без `eager`. Если в `onInit` A нужен `await services.user.xxx`, а `user` не в `eager`, инициализация отложится до первого бизнес-вызова, и на старте легко разъехаться по времени.

Клиент базы в этот мешок не клади. Скаффолд экспортирует его на уровне модуля (например `export const prisma`). Как управлять соединением: [Prisma](/ru/orm/prisma), [Drizzle](/ru/orm/drizzle), [Mongoose](/ru/orm/mongoose).

## Не в мешке, но отключить при остановке

Некоторые соединения — не класс вроде `UserService`, а клиент, экспортированный на уровне модуля. При старте нужно подключиться, при выходе процесса — отключиться. Тогда `registerLifecycle`: при вызове сразу выполняется `onInit`, при остановке `WebApp` / `ConsoleApp` — `onDestroy`. Импорт из `@aomex/common`, отдельный пакет не нужен.

Открой сгенерированный скаффолдом `src/services/prisma.service.ts`. Конец файла обычно уже такой (как создаётся клиент — [Prisma](/ru/orm/prisma)):

```typescript
// конец src/services/prisma.service.ts
import { registerLifecycle } from '@aomex/common';

await registerLifecycle({
  onInit: () => {
    return prisma.$connect();
  },
  onDestroy: () => {
    return prisma.$disconnect();
  },
});
```

Этот блок пиши в конец файла; `prisma` — клиент, который этот файл уже создал. Без скаффолда базы зарегистрируй ту же форму в своём файле клиента.

Если `onInit` падает, регистрация не вступает в силу, и при остановке `onDestroy` не вызовется. Если стартовый скрипт сам делает `await registerLifecycle(...)`, ошибка бросится. Отдельного метода «снять регистрацию» нет.

## В большом репозитории — несколько мешков по доменам

Бизнес можно разбить на несколько `combineServices` по доменам. На стороне бизнеса импортируй нужный мешок:

```typescript
// src/services/billing.ts
import { combineServices } from '@aomex/common';

export const billing = await combineServices({
  invoice: () => import('./invoice.service.js'),
});
```

```typescript
// src/services/identity.ts
import { combineServices } from '@aomex/common';

export const identity = await combineServices({
  user: () => import('./user.service.js'),
});
```

Во входе импортируй все мешки, которые будешь использовать: тогда они создадутся при старте, и сервисы из `eager` будут готовы. Если имя класса заканчивается на `Service`, помощники вроде [`createRemember`](/ru/core/cache#декоратор-кэша) берут имя без суффикса для ключей кэша (`UserService` → `User`).

Сервисы вызывают друг друга так: в классе `import { services } from '@/services'`, затем `await services.other.method()`.

Когда в бизнес-методе снова и снова «прочитать кэш, если нет — посчитать, записать», используй `@remember` со страницы [кэш](/ru/core/cache). Как держать маршруты тонкими — [маршруты API](/ru/web/router).
