---
outline: deep
---

# Асинхронная трассировка

Журнал доступа покажет только «этот запрос занял 800 ms». Чтобы увидеть **какие await съели время**, соберите дерево внутри запроса — удобно для медленных маршрутов и разбора цепочки IO в Service. Для обычного CRUD по умолчанию не обязательно; для полноценного распределённого трейсинга смотрите OpenTelemetry — этот пакет легче и ориентирован на отладку внутри приложения.

```bash
pnpm add @aomex/async-trace
```

## Обёртка на весь запрос

Добавьте `traceMiddleware` в `WebApp.mount` (или в mount группы Router): на каждый запрос создаётся корневой узел; второй аргумент — колбэк после завершения запроса, удобно логировать только медленные.

```typescript
import { asyncTrace, traceMiddleware } from '@aomex/async-trace';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:8]
    traceMiddleware('request', (record) => {
      if (record.duration > 500) {
        void asyncTrace.toStack([record]);
      }
    }),
    routers('./src/routers'),
  ],
});
```

После подключения в Web-контекст мержатся **AsyncTraceMiddlewareProps**: в запросе доступны `ctx.asyncTrace.record` (точные поля — по подсказкам типов). Без middleware корня не будет ни в типах, ни в runtime — либо повесьте middleware, либо используйте только локальный `traceBlock`.

`traceMiddleware` — **mixin**-middleware, не эксклюзивная фабрика `middleware.web`, но его можно ставить в Web mount; то же для Console / command mount. Если медленна только одна группа API, повесьте на mount этого Router.

::: warning
В проде полный стек без порога и сэмплинга даёт накладные расходы; в колбэке фильтруйте по duration или сэмплируйте перед отправкой в систему логов.
:::

## Разбор горячих точек в Service

По всему запросу видна только суммарная длительность; чтобы выяснить «какой запрос к БД тормозит», оберните await в `traceBlock`. При вложенности `toStack` выводит отступы.

```typescript
import { traceBlock } from '@aomex/async-trace';

async loadUser(id: number) {
  return traceBlock('loadUser', async () => { // [!code focus:5]
    const profile = await db.profile.find(id);
    const prefs = await db.prefs.find(id);
    return { profile, prefs };
  });
}
```

В методах класса с несколькими await декоратор удобнее ручного `traceBlock`; без label по умолчанию что-то вроде `ClassName.methodName` — проще читать стек:

```typescript
import { traceMethod } from '@aomex/async-trace';

class UserService {
  @traceMethod() // [!code highlight]
  async load() {
    return [];
  }
}
```

`asyncTrace.run(label, callback)` открывает дочерний узел в уже запущенном дереве; можно без глобального `traceMiddleware`, только для участка логики (колбэк получает `id` дочернего узла для сверки с `getRecord`):

```typescript
import { asyncTrace } from '@aomex/async-trace';

router.get('/report', {
  action: async (ctx) => {
    const data = await asyncTrace.run('build-report', async () => {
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

После завершения запроса или в колбэке медленного пути, получив `AsyncTraceRecord[]`, выведите `toStack` с отступами в лог (второй аргумент — пробелы на уровень, по умолчанию `4`):

```typescript
traceMiddleware('request', (record) => {
  if (record.duration > 500) {
    void logger.warn(asyncTrace.toStack([record]));
  }
});
```

В записи обычно есть label, duration, parent / children, error — для отладки часто хватает duration и label.

Дополняет [@aomex/access-log](/ru/web/middleware/access-log): журнал доступа — суммарное время, трассировка — шаги. Не заменяет OpenTelemetry для межсервисных trace; между сервисами — стандартные решения.

## См. также

- Порядок middleware: [Web-приложение](/ru/web/)、[Свои middleware](/ru/advanced/middleware)
- requestId в логах: [Логгер · withBindings](/ru/core/logger#контекст-запроса-withbindings)