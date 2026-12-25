---
outline: deep
---

# Асинхронная трассировка

Лог доступа скажет только, что этот запрос занял 800ms. Чтобы найти, **какие await съели время**, нужно собрать отрезки этого запроса в дерево. Этим занимается `@aomex/async-trace`: удобно разбирать медленные интерфейсы и резать цепочку IO внутри Service. Для обычного CRUD по умолчанию пакет не нужен.

Если нужна стандартная сквозная трассировка через несколько сервисов, бери [OpenTelemetry](https://opentelemetry.io/docs/) (общепринятая схема трасс и метрик). Этот пакет легче: покрывает только дерево асинхронных вызовов внутри текущего процесса Node и не заменяет распределённый tracing. Лог доступа пишет только суммарное время, см. [лог доступа](/ru/web/middleware/access-log); эта страница режет внутренние шаги. Если в проекте уже есть [логирование](/ru/core/logger), колбэк медленных запросов можно сразу писать туда.

## Установка

Выполни из корня проекта. Peer — `@aomex/common`:

```bash
pnpm add @aomex/async-trace @aomex/common
```

Если при создании проекта ты отметил async-trace, скаффолд обычно уже поставил пакет, и в `src/middleware/trace.md.ts` уже есть колбэк медленных запросов (по умолчанию пишет только дольше 1 секунды). Если нет — повесь с нуля ниже.

## Оберни весь запрос

`traceMiddleware` открывает корневой узел на каждый запрос. Первый аргумент — метка дерева; она попадает в текст `toStack`. Второй аргумент необязателен: колбэк после окончания запроса, удобно логировать только медленные и отдавать их логгеру.

**Создай** (или открой файл скаффолда) `src/middleware/trace.md.ts`:

```typescript
// src/middleware/trace.md.ts
import { asyncTrace, traceMiddleware } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

export const httpSlowTrace = traceMiddleware('request', (record) => {
  if (record.duration > 500) { // [!code focus:4]
    logger.warn(asyncTrace.toStack([record]));
  }
});
```

Открой `src/web.ts`, повесь middleware в `mount` **перед** `routers`, чтобы весь маршрут оказался в этом дереве:

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { httpSlowTrace } from '@/middleware/trace.md';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    httpSlowTrace,
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`traceMiddleware` — mixin middleware, его можно сразу класть в Web `mount`; на `mount` команд Console вешается так же. Если медленна только одна группа API и не хочешь платить за весь сайт, повесь на `mount` этого [Router](/ru/web/router). Порядок middleware — [Web-приложение](/ru/web/); рукописный middleware — [свой middleware](/ru/advanced/middleware).

После монтирования в запросе доступен `ctx.asyncTrace.record` (поля смотри по подсказкам типов). Корневая запись появляется только после окончания последующей работы, поэтому не считай, что в начале action уже есть полная длительность. Если рассчитываешь на `ctx.asyncTrace` без middleware, в типах и рантайме корневой записи не будет: либо повесь middleware, либо используй только локальный `traceBlock`.

В проде полный стек без порога стоит рантайма. В колбэке пиши лог по `duration` или выборке. Пример выше пишет только запросы дольше 500 миллисекунд.

## Как проверить, что получилось

Сначала запусти:

```bash
pnpm start
```

Возьми интерфейс, который может быть медленным (или временно `await` ожидание дольше 500ms в action) и отправь запрос. В терминале должно появиться примерно:

```text
request: 812ms
    loadUser: 640ms
```

Если медленных запросов нет, дерево не печатается. Слишком низкий порог засорит лог; слишком высокий — при разборе проблемы ничего не увидишь.

## Разрежь горячие места в Service

Весь запрос показывает только суммарное время. Чтобы увидеть, какой запрос к базе медленный, оберни этот await в Service через `traceBlock`. После вложенности `toStack` печатает структуру с отступами. Первый аргумент — метка, второй — асинхронная функция, необязательный третий колбэк получает запись этого отрезка.

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';
import { traceBlock } from '@aomex/async-trace';

export default class UserService extends Service {
  async loadUser(id: number) {
    return traceBlock('loadUser', async () => { // [!code focus:6]
      const profile = await db.profile.find(id);
      const prefs = await db.prefs.find(id);
      return { profile, prefs };
    });
  }
}
```

Если после завершения хочешь сам обработать запись этого отрезка, передай третий колбэк:

```typescript
import { traceBlock } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

await traceBlock(
  'loadUser',
  async () => {
    return db.user.find(id);
  },
  (record) => {
    logger.debug(`loadUser ${record.duration}ms`); // [!code highlight]
  },
);
```

Возвращаемое значение `traceBlock` — то, что ты `return` во втором аргументе. Используй так же, как прямой `await` этой логики.

## Декоратор на методе класса

Когда в методе класса несколько await, декоратор чище, чем рукописный `traceBlock`. Метод должен быть **async**. Без метки по умолчанию похоже на `ClassName.methodName`. Если у класса есть имя без суффикса `Service`, берётся короткое имя — на стеке проще узнать.

```typescript
import { Service } from '@aomex/common';
import { traceMethod } from '@aomex/async-trace';

export default class UserService extends Service {
  @traceMethod() // [!code highlight]
  async load() {
    return [];
  }
}
```

Метка фиксированной строкой:

```typescript
@traceMethod('load-user')
async load() {
  return [];
}
```

Собрать метку из аргументов или после метода посмотреть длительность отрезка:

```typescript
import { Service } from '@aomex/common';
import { traceMethod } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

export default class UserService extends Service {
  @traceMethod( // [!code focus:8]
    (id: number) => {
      return `load-user:${id}`;
    },
    (record) => {
      logger.debug(`${record.label} ${record.duration}ms`);
    },
  )
  async load(id: number) {
    return db.user.find(id);
  }
}
```

`@traceMethod` оборачивает только этот вызов метода. Последующие `await` `traceBlock` / `asyncTrace.run` внутри метода становятся его детьми.

## Открой дочерний узел в уже открытом дереве: run

`asyncTrace.run(label, callback)` открывает дочерний узел в уже открытом дереве. Можно использовать и отдельно, если общесайтовый `traceMiddleware` не вешал, а нужно разрезать один кусок логики. Колбэк получает `id` дочернего узла — его можно сверить с `getRecord`.

```typescript
import { Router } from '@aomex/web';
import { asyncTrace } from '@aomex/async-trace';

export const router = new Router();

router.get('/report', {
  action: async (ctx) => {
    const data = await asyncTrace.run('build-report', async () => { // [!code focus:8]
      const summary = await loadSummary();
      const details = await asyncTrace.run('load-details', async () => {
        return loadDetails();
      });
      return { summary, details };
    });
    ctx.send(data);
  },
});
```

Возвращаемое значение `run` — возвращаемое значение колбэка. Если колбэк бросает, у записи отрезка появляется `error`, и исключение продолжает всплывать.

## Напечатай записи с отступами: toStack

После окончания запроса или в колбэке медленного пути, когда запись уже есть, `toStack` печатает текст с отступами. Первый аргумент — массив записей. Второй — число пробелов на уровень, по умолчанию `4`. Третий — текущая глубина; обычно не передают.

```typescript
import { asyncTrace, type AsyncTraceRecord } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

function logSlow(record: AsyncTraceRecord) {
  if (record.duration > 500) {
    logger.warn(asyncTrace.toStack([record], 2)); // [!code highlight]
  }
}
```

Отступ по умолчанию — 4 пробела:

```typescript
logger.warn(asyncTrace.toStack([record]));
```

В записи обычно есть `id`, `label`, `start`, `end`, `duration` (миллисекунды), `parent`, `children`, `error`. При разборе часто хватает смотреть `duration` и `label`.

## Достань запись по id: getRecord

Колбэк `run` получает `id` этого отрезка. Пока дерево ещё не собрано, `asyncTrace.getRecord(id)` возвращает эту запись. Если достали **корневую**, она снимается из внутреннего списка, чтобы записи не копились. В повседневной работе чаще используют колбэки `traceMiddleware` / `traceBlock` / `traceMethod` и сами `getRecord` не вызывают.

```typescript
import { asyncTrace } from '@aomex/async-trace';

await asyncTrace.run('once', async (id) => {
  const current = asyncTrace.getRecord(id);
  return current.label;
});
```

`asyncTrace.records` — список записей, ещё не собранных в дерево. Фреймворк приводит его в порядок на выходе. Бизнес-код не должен опираться на него для сохранения.

Лог доступа пишет суммарное время; трассировка режет внутренние шаги. Чтобы в логах был `requestId`, см. [логирование · withBindings](/ru/core/logger#контекст-запроса-withbindings). Этот пакет не заменяет OpenTelemetry и другой распределённый trace. Для связи между сервисами по-прежнему нужна стандартная схема.
