# Middleware

HTTP-запрос обычно не прыгает сразу в вашу бизнес-функцию. Сначала можно записать requestId, разобрать CORS, написать access log, а после обработчика зафиксировать длительность. Слой функций, который «делает работу, когда запрос входит, и ещё может закрыть хвосты после следующей логики», и есть **middleware**.

В aomex middleware — это функция. Её аргументы — `ctx` текущего запроса и `next`. `next` значит «передать дальше middleware и маршрутам». Вызывать его обязательно, иначе запрос не пойдёт дальше. Свой код можно писать до и после вызова. Последующий бизнес всё ещё может читать поля, которые вы повесили на `ctx`, например `ctx.requestId`.

У вас уже есть работающее [Web-приложение](/ru/web/). Точка входа — `src/web.ts`, и есть хотя бы один маршрут, например `/users` из [маршрутов API](/ru/web/router). Проекты из скаффолда уже зависят от `@aomex/common`. Если собирали с нуля, в корне проекта выполните:

```bash
pnpm add @aomex/common
```

Middleware на командах Console пишется так же; меняется только сцена — [Console-приложение](/ru/console/). Эта страница проходит шаги на Web.

## Сначала напишите middleware с requestId

Создайте в проекте `src/middleware/request-id.md.ts` (скаффолд кладёт middleware в `src/middleware/`, имя файла заканчивается на `.md.ts`). `middleware.mixin` значит «не привязан к одному виду приложения»; его можно вешать и на Web, и на Console. В generic объявите поля, которые добавите на `ctx`:

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{ // [!code focus:6]
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

`crypto.randomUUID()` есть в самом Node, отдельный пакет не нужен. Каждый запрос получает новый id.

Следующие middleware и бизнес выполняются только после `await next()`. Если проверка личности не прошла и вы хотите оборвать запрос, `next` можно не вызывать, но не пропускайте его случайно. Обязательно **`await next()`**: без `await` последующие асинхронные ошибки легко становятся никому не пойманными Promise, и запрос трудно разобрать.

Если только присвоить `ctx.requestId` в рантайме и не написать generic `middleware.mixin<{ ... }>`, программа может всё ещё работать, но TypeScript считает, что `ctx.requestId` нет, и редактор его не дополняет. При переименовании поле проще пропустить.

## Повесьте на всё приложение

Откройте `src/web.ts`. `mount` — упорядоченный список middleware и маршрутов. Чем ближе к началу массива, тем раньше запрос доходит; вокруг `await next()` этот слой оборачивает всё, что стоит после него. CORS, requestId на весь сайт, access log — то, что «нужно каждому запросу», кладите в `mount` у `WebApp`.

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

После того как глобальный `mount` повесил поля на `ctx`, сделайте вывод типов, как в [точке входа приложения](/ru/web/), чтобы в бизнесе стабильно работало дополнение:

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

Потом прочитайте поле в action маршрута. Откройте любой GET в своём `src/routers`, например:

```typescript
// src/routers/user.router.ts (фрагмент)
import { logger } from '@/services/logger.service';

router.get('/users', { // [!code focus:6]
  action: async (ctx) => {
    logger.info(`запрос ${ctx.requestId}`);
    ctx.send({ ok: true });
  },
});
```

Запустите приложение и запросите `/users`. В терминале, где крутится `src/web.ts`, должна появиться строка лога с UUID. Запросите ещё раз: UUID должен смениться. Если `ctx.requestId` даёт ошибку типа, проверьте: middleware в `mount` и написан ли `declare module` выше.

Поля, которые объявили несколько middleware, сливаются на один `ctx`. Порядок всё равно важен: поздний middleware читает только поля, повешенные раньше. Если поставить `withRequestId` **после** `routers`, маршрут выполнится раньше, чем появится поле.

В `WebApp.mount` можно вешать и готовые вещи, например [CORS](/ru/web/middleware/cors) и [access log](/ru/web/middleware/access-log). Это тоже middleware, просто функцию писать самим не нужно.

## Общее для группы URL: `Router.mount`

Когда все API под `/admin` должны сначала войти, не нужно повторять проверку на каждом маршруте и не нужно гонять через вход все публичные API сайта. Задайте этому `Router` `prefix` и `mount`; это влияет только на пути, зарегистрированные в **этом файле**.

Ниже предполагается, что вы уже собрали экземпляр `auth` по странице [Аутентификация](/ru/web/auth/) и экспортировали его из `@/middleware/auth.md` (путь берите из своего проекта):

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({ // [!code focus:4]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ users: 0 });
  },
});
```

Запрос `GET /admin/stats` без token должен дать 401. С валидным token должен выполниться action. Публичные API того же проекта кладите на **другой** Router без auth-`mount`. Не вешайте ряд skip на цепочку проверки внутри одного Router.

`prefix` добавляется перед каждым путём в этом файле, поэтому полный путь выше — `/admin/stats`.

## Только на одном маршруте

Собственный `mount` маршрута выполняется только перед этой action. Подходит, когда: только этот маршрут должен проверять body / query, только этому маршруту нужны более жёсткие права, или исключение стоит рядом с публичными API на том же Router.

Для обычной проверки лучше готовые `query()` / `body()`. Полное описание `body()` — в [теле запроса](/ru/web/body).

```typescript
// src/routers/auth.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/login', { // [!code focus:11]
  mount: [
    body({
      email: rule.email(),
      password: rule.string(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ token: 'demo-token', email: ctx.body.email });
  },
});
```

Отправьте неверный JSON — должен быть 422, action не выполнится. Когда поля валидны, в action `ctx.body.email` уже строка. Если пропустить `mount` маршрута и читать `ctx.body` только в action, типы и рантайм не сойдутся.

Три слоя можно сложить: сначала `WebApp.mount`, потом `mount` этого Router, потом `mount` этого маршрута, и только потом `action`. Если любой слой забыл `await next()`, следующие слои не выполнятся.

## Обойти часть запросов через skip

Health check не должен ходить в проверку входа; в тестах access log можно выключить. Не копируйте весь список `mount`. На **уже созданном middleware** вызовите цепочкой `.skip(...)`: когда условие истинно, логика этого middleware не выполняется, запрос сразу уходит дальше.

Можно передать функцию (считается на каждом запросе) или сразу `true` / `false` (фиксируется при старте).

```typescript
// src/web.ts (фрагмент)
import { httpAccessLog } from '@aomex/access-log';
import { auth } from '@/middleware/auth.md';

const authMaybe = auth.authenticate('bearer').skip((ctx) => { // [!code focus:6]
  return ctx.request.pathname === '/health';
});

const accessLogMaybe = httpAccessLog().skip(process.env['NODE_ENV'] === 'test');

mount: [
  accessLogMaybe,
  authMaybe,
  routers('./src/routers'),
],
```

Запрос `/health` пропустит проверку в `authMaybe`. Когда `NODE_ENV` равен `test`, слой access log ничего не пишет. Чтобы временно выключить слой, `.skip(true)` близко к удалению из `mount`, но строка остаётся в коде и её легко вернуть.

`.skip()` **не** меняет типы. После пропуска проверки `ctx.auth` в проверке типов всё ещё выглядит как «уже вошёл»; action должен сам обработать ветку без входа. Когда публичных API много, отдельный Router без проверки проще не пропустить, чем повесить ряд `skip` на цепочку входа.

Если функция `skip` забыла `return`, условие всегда пустое, middleware выполняется как обычно, и health check всё ещё может вернуть 401.

## Считать, что верхний слой уже отработал: `dependsOn`

Некоторый middleware сам никого не логинит, но функции нужен `ctx.userId`, а `userId` повесил **другой** middleware. Хотите, чтобы редактор дополнял эти поля, и не хотите внутри этого middleware снова гонять верхний слой. Тогда `middleware.dependsOn(верхний)`.

`dependsOn` **влияет только на типы**. В рантайме он **не** вызывает переданный middleware. Верхний слой по-прежнему выполняется, потому что вы поставили его раньше в массиве `mount`.

Сначала подготовьте верхний слой, который пишет `userId` (в примере это заголовок; в реальном проекте берите результат проверки входа):

```typescript
// src/middleware/with-user.md.ts
import { middleware } from '@aomex/common';

export const withUser = middleware.mixin<{ userId: number }>(async (ctx, next) => {
  ctx.userId = Number(ctx.request.headers['x-user-id']);
  await next();
});
```

Потом напишите зависимый middleware:

```typescript
// src/middleware/load-profile.md.ts
import { middleware } from '@aomex/common';
import { withUser } from '@/middleware/with-user.md';

export const loadProfile = middleware // [!code focus:7]
  .dependsOn(withUser)
  .mixin(async (ctx, next) => {
    const userId = ctx.userId;
    ctx.send({ userId, name: 'Ada' });
    await next();
  });
```

Внутри `loadProfile` дополнение должно показывать `ctx.userId`. При монтировании верхний слой всё равно ставьте раньше, иначе в рантайме `ctx.userId` пустой, а типы думают, что он есть:

```typescript
router.get('/me', {
  mount: [withUser, loadProfile], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

Пришлите в запросе `x-user-id: 1`. Если `loadProfile` уже вызвал `ctx.send`, следующая action может не отправить ответ ещё раз так, как вы ждёте; этот demo только показывает типы и порядок. В реальном бизнесе middleware готовит данные, а action пишет итоговый ответ.

`dependsOn` может принять фабрику или фабрику, которая возвращает Promise. Фабрика тоже **не** вызывается в рантайме, чтобы повесить верхний слой; она только говорит TypeScript, как верхний слой выглядит. Цепочку можно писать несколько раз, поля складываются:

```typescript
middleware
  .dependsOn(() => {
    return withUser;
  })
  .dependsOn(async () => {
    return withRequestId;
  })
  .mixin(async (ctx, next) => {
    await next();
  });
```

`Middleware.Infer<typeof loadProfile>` **не** включает поля, одолженные у `dependsOn`. Снаружи этот middleware по-прежнему выглядит как «сам не добавил поля на `ctx`». Одолженные типы влияют только на функцию, которую вы пишете для этого middleware, и на `ctx`, который виден в сразу следующем `.skip((ctx) => { ... })`. Ещё один `skip` в цепочке — и этих одолженных полей уже нет.

Если забыли повесить верхний слой и написали только `dependsOn`, компиляция пройдёт, а в рантайме поле будет `undefined`. Сначала сверьте порядок `mount`, потом типы.

В повседневной работе лучше готовые query, body, cors и проверки входа. Когда в рантайме нужно что-то сделать и ещё поменять контракт для OpenAPI или справки CLI, см. [свой middleware](/ru/advanced/middleware). Текст 422 при ошибке проверки — в [теле запроса](/ru/web/body) и [строке запроса](/ru/web/query).
