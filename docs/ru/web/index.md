---
outline: deep
---

# Вход Web-приложения

HTTP-сервер стартует из `src/web.ts`: вы вызываете `new WebApp({ ... })`, заполняете обязательные пункты на весь сайт и вешаете маршруты. Когда браузер или другой клиент стучится на порт, запрос попадает в написанные вами интерфейсы.

Эта страница про **настройку всего сайта**. Как отдельный интерфейс делает `send` / `throw` / `redirect` — на странице [ограничение ответа](/ru/web/response). Как разнести URL по файлам — на странице [маршруты API](/ru/web/router).

На машине уже должен стоять Node. Если проекта ещё нет, сначала сгенерируйте его по [быстрой установке](/ru/starting/installation): внутри уже будут `src/web.ts`, `src/services/logger.service.ts` и `src/routers/`. Алиас пути `@/` указывает на `src/`; если алиаса нет, замените `@/` на относительный путь, например `./services/logger.service.js`. Куда класть запросы к базе и кэш — на странице [слой сервисов](/ru/core/service). Demo на этой странице используют только данные в памяти.

Если проект создаёте сами, в **корне проекта** выполните:

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

`@aomex/web` даёт `WebApp` и маршруты; `@aomex/logger` — логи; в разработке TypeScript можно запускать напрямую через `tsx`.

## Запустить /hello

Сначала слушайте порт 3000 и повесьте один маршрут `/hello`.

Если logger ещё нет, создайте `src/services/logger.service.ts`:

```typescript
// src/services/logger.service.ts
import { Logger, ConsoleTransport } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport() }],
});
```

Потом создайте `src/routers/hello.router.ts`. Имя файла — `*.router.ts`, и нужно экспортировать экземпляр с именем `router`, иначе `routers('./src/routers')` его не найдёт:

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

Затем напишите вход `src/web.ts`. `logger`, `language`, `proxyIP` обязательны: без любого из них компилятор выдаст ошибку. `mount` необязателен, но чтобы отдавать интерфейсы наружу, маршруты нужно повесить туда.

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({ // [!code focus:6]
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000, () => {
  console.log('HTTP-сервер запущен');
});

declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

`declare module` сначала вставьте как есть: он даёт TypeScript увидеть поля, которые глобальный middleware вешает в контекст запроса (дальше коротко ctx). Сейчас своих полей ещё нет, но запись не сломает ничего; если пропустить, а позже на ctx повесить поле, в рантайме значение будет, а в типах — нет.

Проект из генератора запускайте через `pnpm start`. Если собираете с нуля по этой странице, в корне проекта выполните:

```bash
node --import tsx/esm --watch src/web.ts
```

В терминале должно появиться «HTTP-сервер запущен». Откройте в браузере [http://localhost:3000/hello](http://localhost:3000/hello), должно быть:

```json
{ "ok": true }
```

Несуществующий путь (например `/no-such`) даст **404** и кусок чистого текста: такого маршрута ещё нет.

Без `logger` / `language` / `proxyIP` проверка типов не пройдёт. Если забыть `app.listen(3000)`, в процессе останется только объект App, браузер до него не достучится. Если в `mount` нет `routers('./src/routers')`, или файл маршрута не называется `*.router.ts`, или нет `export const router`, процесс поднимется, но любой путь даст 404.

Поля ниже пишутся в `new WebApp({ ... })`. Маршрут отвечает только за «что делает этот путь»; эти поля — за «как работает весь сайт».

## logger

`logger` — экземпляр логгера. Ошибки проверки, непогашенные исключения и ваши `logger.info(...)` по умолчанию пишутся сюда. В бизнес-коде просто `import { logger } from '@/services/logger.service'`; `ctx.logger` — тот же экземпляр, он нужен middleware, у которого есть только ctx.

При каждом `new WebApp` его нужно передать. Без него проверка типов не пройдёт.

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});
```

Куда писать — в консоль или в файл, как фильтровать уровни — на странице [логи](/ru/core/logger). Кэш — на странице [кэш](/ru/core/cache).

Если передать `undefined` или временно `new` другой logger, вход и бизнес будут писать каждый своё, и при разборе ошибки один и тот же запрос не сойдётся.

## language

`language` задаёт, **на каком языке писать ошибки проверки body() / query() и встроенные подсказки фреймворка**. Это тексты фреймворка, не locale библиотеки компонентов фронта и не ваши бизнес-фразы. Многоязычность бизнеса — на странице [продвинутое: i18n приложения](/ru/advanced/i18n). Console умеет только один зафиксированный язык, см. [вход Console-приложения](/ru/console/#language).

Код языка пишите с дефисом: `ru-RU`, `en-US`. Не пишите `zh_CN`. Формы вроде `zh_CN`, `zh-cn` приводятся к каноническому коду.

| Какой эффект нужен | `mode` | Что ещё обязательно написать |
| --- | --- | --- |
| Весь сайт на одном языке | `'fixed'` | `language`: код языка |
| Переключать по заголовку запроса | `'dynamic'` | `fallback`: запасной язык, если не совпало; `header` необязателен |

### Один язык на весь сайт: `mode: 'fixed'`

Внутренняя админка или сервис на одном языке — этот вариант. Обязательно пишите `language`, не пишите `header` / `fallback`.

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'fixed', // [!code highlight]
    language: 'ru-RU',
  },
  proxyIP: { mode: 'detect' },
});
```

Если сменить на `language: 'en-US'`, те же ошибки проверки станут на английском.

### Переключать по заголовку запроса: `mode: 'dynamic'`

Публичный API для разных клиентов — этот вариант. Обязательно пишите `fallback`. Если `header` не указан, по умолчанию читается `accept-language`.

| `header` | Как понимать этот заголовок | Когда использовать |
| --- | --- | --- |
| `'accept-language'` (по умолчанию) | Список языков браузера по предпочтению | Браузер, обычный HTTP-клиент |
| свой заголовок вроде `'x-language'` | Коды языков через запятую | Приложение со своим договорённым заголовком языка |

По языку браузера:

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic', // [!code highlight]
    header: 'accept-language',
    fallback: 'ru-RU', // [!code highlight]
  },
  proxyIP: { mode: 'detect' },
});
```

Свой заголовок:

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic',
    header: 'x-language', // [!code highlight]
    fallback: 'ru-RU',
  },
  proxyIP: { mode: 'detect' },
});
```

Для проверки сначала специально отправьте запрос, который не пройдёт валидацию (на маршруте должен быть повешен query, см. [строка запроса](/ru/web/query)). Например:

```bash
curl -H 'Accept-Language: en-US' 'http://localhost:3000/users?page=0'
```

Если у `page` объявлен `min(1)`, увидите английский текст ошибки; без этого заголовка вернётся китайский из `fallback`.

::: warning
Язык настраивайте на `new WebApp`. Если менять язык только в позднем middleware, предыдущие body() / query() уже могли ответить ошибкой на тогдашнем языке.
:::

Если указан `dynamic`, но нет `fallback`, проверка типов не пройдёт. Если код языка не приводится к каноническому, клиент всё равно увидит запасной язык.

## proxyIP

`proxyIP` решает, какой адрес попадёт в `ctx.request.ip`. Лимит запросов, антифрод и аудит читают это поле: ошиблись в настройке — узнали не того человека.

| Какой эффект нужен | `mode` | Что ещё обязательно написать |
| --- | --- | --- |
| Локально, тесты, лишь бы заработало | `'detect'` | ничего |
| Прод, доверять только своему обратному прокси | `'specify'` | `header`, `hops` |

### Сначала запустить локально: `mode: 'detect'`

Локальный запуск через `tsx` или юнит-тесты — этот вариант. Фреймворк смотрит обычные заголовки прокси (например `X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP`); если их нет, берёт адрес прямого соединения.

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
На публичном проде не оставляйте `detect` надолго: клиент может сам прислать эти заголовки, и лимит с аудитом узнают не того человека. Перед выкладкой переключите на `specify` и доверяйте только заголовкам, которые пишет ваш обратный прокси.
:::

### Строгое значение на проде: `mode: 'specify'`

Нужно одновременно указать `header` и `hops`.

Частые значения `header`:

| `header` | Типичный источник |
| --- | --- |
| `x-forwarded-for` | Nginx / Caddy дописывает (самый частый случай) |
| `x-real-ip` | Обратный прокси перезаписывает (например `proxy_set_header X-Real-IP $remote_addr`) |
| `cf-connecting-ip` | IP клиента, который Cloudflare orange cloud пробрасывает дальше |
| `forwarded` / `true-client-ip` / `fastly-client-ip` и т.п. | Договорённости других CDN / платформ |

Можно указать и своё имя заголовка, которое пишет ваш обратный прокси.

`hops` — «сколько слоёв обратного прокси впереди», должно совпадать с реальным деплоем:

| `hops` | Смысл |
| --- | --- |
| `0` | Не смотреть заголовки прокси, `ctx.request.ip` равен адресу прямого соединения. Если перед Node ещё есть прокси, чаще прочитается IP самого прокси |
| `1` | Один слой Nginx / Caddy дописал `X-Forwarded-For` |
| `2` | Например CDN и свой Nginx оба дописывают |

Один слой Nginx проксирует на Node:

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: {
    mode: 'specify',
    header: 'x-forwarded-for', // [!code highlight]
    hops: 1, // [!code highlight]
  },
});
```

Трафик только через Cloudflare orange cloud, и Node напрямую видит `CF-Connecting-IP`:

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: {
    mode: 'specify',
    header: 'cf-connecting-ip', // [!code highlight]
    hops: 1,
  },
});
```

По топологии:

| Ваш деплой | Как настроить |
| --- | --- |
| Локально напрямую / машина разработчика | `detect`, или `specify` и `hops: 0` |
| Один слой Nginx → Node | `specify` + `x-forwarded-for`, `hops: 1` |
| CDN + свой Nginx | `x-forwarded-for`, `hops` поставьте равным реальному числу слоёв (часто `2`) |
| Только Cloudflare orange cloud | `specify` + `cf-connecting-ip`, `hops: 1` |

Проверка: в action маршрута `ctx.send({ ip: ctx.request.ip })`, локально должны увидеть адрес вроде `127.0.0.1` или `::1`.

Если в `hops` не хватает слоя, можно прочитать внутренний адрес предыдущего прыжка; если слой лишний — кусок, который клиент сам подделал. Напоминания о входе с другого места и лимит по IP тогда съедут.

## mount

`mount` — список middleware на весь сайт. Каждый запрос проходит массив **с начала к концу**: ближние к началу первыми встречают запрос; если у middleware после `await next()` ещё есть код, этот кусок выполнится после того, как отработает следующая логика.

Каждый элемент списка — один middleware, например ваш `middleware.web(...)`, [formatError](/ru/web/errors) и интерфейсы, которые находит `routers('./src/routers')`. **Порядок важен**: аутентификацию и журнал доступа обычно ставят вперёд, `routers(...)` — ближе к концу.

Логику, которая нужна только одной группе URL, вешайте в mount у [Router](/ru/web/router) или отдельного маршрута, не складывайте всё в WebApp.

Без `mount` список пустой: процесс поднимется, но маршрутов нет, браузер получит только 404.

Добавьте на существующий вход слой «одна строка лога о длительности». Замените `src/web.ts` на:

```typescript
// src/web.ts
import { middleware } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    middleware.web(async (ctx, next) => { // [!code ++]
      const start = Date.now(); // [!code ++]
      await next(); // [!code ++]
      const cost = Date.now() - start; // [!code ++]
      const { method, url } = ctx.request; // [!code ++]
      logger.info(`${method} ${url} ${cost}ms`); // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000, () => {
  console.log('HTTP-сервер запущен');
});
```

Снова откройте `/hello` — в терминале должна появиться строка вроде `GET /hello 2ms`.

Если какой-то глобальный middleware повесил поле на ctx (например `ctx.tenant`), `declare module '@aomex/web'` во входном файле нужно оставить, и `WebApp.Infer<typeof app>` должен указывать на **этот** `app`. Если на маршруте повешен [response()](/ru/web/response), форма `ctx.send` / `ctx.throw` сузится по объявлению.

Если поставить `routers(...)` перед аутентификацией, последующая проверка может не достать уже совпавший маршрут. Если middleware забыл `await next()`, запрос остановится на этом слое: браузер крутится или не получает бизнес-результат. Подробности — на странице [middleware](/ru/core/middleware).

## shutdown

Когда процесс получает `SIGTERM` / `SIGINT` (`docker stop`, Ctrl+C, скользящий релиз оркестратора), WebApp сначала по возможности ждёт, пока доработают уже обрабатываемые запросы, и только потом закрывает порт. Этот отрезок называют корректной остановкой.

| Подсвойство | Обязательно | Что делает | По умолчанию |
| --- | --- | --- | --- |
| `timeout` | нет | Верхняя граница ожидания текущих запросов, единица — **миллисекунды**; по истечении незавершённые соединения обрываются принудительно | `5000` (5 секунд) |

`timeout` пишите числом, например `10_000` значит 10 секунд, не пишите `'10s'`. Локально почти не меняют. На проде, если есть загрузка, long polling, медленные запросы, увеличьте по худшему времени одного запроса.

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
  mount: [routers('./src/routers')],
});
```

Во время остановки новые запросы не принимаются. Балансировщик должен сначала снять этот экземпляр, потом слать сигнал остановки. Если повешен WebSocket, `attach` во [входе WebSocket-приложения](/ru/websocket/) тоже осушит соединения, вторую привязку к сигналам писать не нужно. Масштабирование несколькими процессами — **один из трёх**: `pm2-runtime` / `clusterListen` / реплики оркестратора, см. [несколько процессов и масштабирование](/ru/advanced/cluster).

Слишком короткий `timeout` оборвёт медленные запросы. Если передать `'10s'` строкой, тип не подойдёт. Если после остановки процесс так и не выходит, значит ещё живы соединения, таймеры или сервисы: сначала проверьте освобождение на странице [слой сервисов](/ru/core/service), не вызывайте сразу `process.exit`.

## Перед остановкой осушить дополнительные соединения: `onShutdown`

`app.onShutdown(хук)` регистрирует кусок завершения, который нужно сделать в момент начала остановки, например сначала перестать принимать новые WebSocket-рукопожатия. Он идёт вместе с закрытием HTTP-сервера. Возвращаемое значение — функция отмены регистрации.

Пишите это, только если в том же процессе сами повесили дополнительные долгие соединения и перед закрытием порта нужно предупредить другую сторону. Для обычного HTTP можно не писать. Не закрывайте здесь базу и Redis: это должно происходить после того, как запросы закончились, в логике освобождения сервисов, см. [слой сервисов](/ru/core/service). Замените `drainMyLongConnections` ниже своей функцией осушения:

```typescript
const stopExtra = app.onShutdown(async () => {
  await drainMyLongConnections();
});
```

Если в хуке заранее оборвать базу, ещё обрабатываемые HTTP-запросы внезапно упадут.

## body

Перед интерфейсом загрузки или webhook с большим JSON сначала проверьте, хватает ли лимита по умолчанию. Здесь ограничивается размер тела запроса **на весь сайт**; это другой слой, чем [body()](/ru/web/body) на маршруте («какой формы поля»): слишком большой пакет отвергается ещё до проверки полей.

| Подсвойство | Что делает |
| --- | --- |
| `payload` | Нефайловое тело: JSON, пары ключ-значение формы, чистый текст. Весь пакет читается в память |
| `formData` | Загрузка `multipart/form-data` |

Оба необязательны; если не писать, берутся значения по умолчанию ниже.

### payload

Подходящие Content-Type: `application/json`, `application/*+json`, `application/csp-report`, `application/x-www-form-urlencoded`, `text/*`.

| Подсвойство | Что делает | По умолчанию | Если превысить |
| --- | --- | --- | --- |
| `maxSize` | Верхняя граница размера всего пакета. Число — байты, можно писать `'2mb'` | `'2mb'` | HTTP **413** |

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: {
      maxSize: '1mb', // [!code highlight]
    },
  },
  mount: [routers('./src/routers')],
});
```

Ошибка проверки поля — **422**, слишком большой пакет — **413**. Если поменять только маршрут и не трогать `body.payload` на уровне приложения, огромный JSON всё ещё может отвергнуться на разборе, или наоборот лимит 2mb по умолчанию окажется слишком большим.

### formData

Управляет multipart-загрузкой. Если body() на маршруте объявил файловое поле, с лимитом здесь **берётся более строгий**. Как писать загрузку — на странице [загрузка файлов](/ru/web/attach).

| Подсвойство | Что делает | По умолчанию |
| --- | --- | --- |
| `maxFileSize` | Верхняя граница размера одного файла (байты или `'20mb'`) | `50mb` (`52428800` байт) |
| `maxFiles` | Сколько файлов разрешено в одном запросе | `10` |
| `maxFields` | Сколько всего текстовых полей + файловых полей | `100` |

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb',
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

Если на поле аватара стоит `maxSize('2mb')`, а на уровне приложения `maxFileSize` всё ещё 50mb, действует более строгие 2mb. Наоборот: поле разрешает 20mb, приложение даёт только 10mb — больше 10mb будет **413**.

## envelope

Если команде нужно, чтобы **успех и ошибка шли в одной JSON-обёртке**, а внешний HTTP всегда был **200** (настоящий код состояния пишется в body), настройте `envelope` на `new WebApp`. В маршрутах по-прежнему обычные `send` / `throw`, фреймворк оборачивает ответ до передачи клиенту. Сами в `mount` ещё один слой класть не нужно.

| Подсвойство | Обязательно | Что делает |
| --- | --- | --- |
| `content` | да | Как выглядит обёртка: встроенные слоты или `envelope.slot` собирают итоговый JSON |
| `description` | нет | Текст пояснения, который попадёт в OpenAPI |

Листья `content` могут быть только встроенным слотом или `envelope.slot`, можно вкладывать обычные объекты. Не кладите напрямую `rule.string()`: у такой записи нет источника значения в рантайме.

| Встроенный слот | Что это в рантайме |
| --- | --- |
| `envelope.success` | Был ли исходный код состояния меньше 400 |
| `envelope.payload` | Тело ответа до обёртки |
| `envelope.statusCode` | HTTP-код до обёртки (после записи внешний слой всё равно 200) |

Назвать поле `data`, `result` или `payload` решаете вы: повесьте встроенный слот на нужный ключ. Часто используют вместе с [formatError](/ru/web/errors). Если отдельный статус нужно отдать как есть, пишите `response({ skipEnvelope: true })`. Свои слоты и какие ответы не оборачиваются — на странице [обёртка тела ответа](/ru/web/envelope).

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:9]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
    description:
      'Единая бизнес-обёртка: success — успех или нет, statusCode — код прикладного уровня, data — полезная нагрузка',
  },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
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
```

После настройки откройте `/hello`: HTTP по-прежнему 200, body примерно такое:

```json
{ "success": true, "statusCode": 200, "data": { "ok": true } }
```

Если настроить только `envelope` и не повесить `formatError`, ошибочный ответ всё равно попадёт в обёртку, но в `data` часто окажется кусок чистого текста, а не ожидаемый `{ code, message }`. Если клиент смотрит только HTTP-код, бизнес-ошибку он примет за успех.

## listen, http, https

Только `listen` реально привязывает сервис к порту. Без этого вызова снаружи не достучаться. `app.listen(3000)` идёт по открытому HTTP и равносилен сначала `app.http({})`, потом `listen`.

`http(options)` / `https(options)` создают объект Node-сервера, который ещё не начал слушать. `options` совпадают с документацией Node, например таймаут keep-alive. Фреймворк сам заполняет свои типы запроса/ответа; эти два пункта трогать не нужно и не следует.

| Метод | Что обычно меняют | Что делает |
| --- | --- | --- |
| `http` | `keepAliveTimeout`, `headersTimeout` и т.п. | Keep-alive соединения и ожидание заголовков, единица миллисекунды, смысл как в [Node HTTP](https://nodejs.org/api/http.html) |
| `https` | `key`, `cert` (или `pfx` и т.п.) | Закрытый ключ и сертификат TLS; без них HTTPS не поднимется |

Локальная разработка — достаточно `app.listen(3000)`. Если впереди Nginx с keep-alive, keep-alive у Node часто ставят чуть больше, чем у обратного прокси:

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

Если в том же процессе нужно повесить WebSocket или самим держать Server и потом `listen`, сначала `app.http({})`, см. [вход WebSocket-приложения](/ru/websocket/).

На проде чаще Nginx / Caddy завершают TLS и проксируют на HTTP у Node — тогда обязательно поставьте [proxyIP](#proxyip) в `specify`. Сертификат во входе читают только если Node сам отдаёт HTTPS наружу:

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({ // [!code focus:4]
    key: fs.readFileSync(path.resolve('ca', 'cert.key')),
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

Если путь к сертификату или права неверные, процесс упадёт при старте, а не на первом запросе.

Можно несколько раз вызвать `http()` / `https()` и получить несколько портов; они делят одну остановку по сигналу. Масштабирование несколькими процессами сюда не накладывайте, см. [несколько процессов и масштабирование](/ru/advanced/cluster).

## app.on('error') {#apponerror}

Если интерфейс или middleware не погасил ошибку, фреймворк шлёт событие `error`. По умолчанию ошибки, детали которых клиенту показывать не стоит (часто 5xx без пометки, что их можно раскрыть), пишутся в переданный вами [logger](/ru/core/logger). Повседневно хватает консоли или файла, **не нужно** слушать `error` ещё раз только ради отчёта.

У колбэка два аргумента:

| Аргумент | Смысл |
| --- | --- |
| `err` | Непогашенная ошибка этого запроса, с `statusCode`, `message`, `code` и т.п. |
| `ctx` | Текущий запрос: можно взять путь, заголовки и т.п. |

Слушайте только если нужен побочный путь **не связанный с записью лога**, например счётчик по пути. Большинство входов можно не писать. Если всё же слушаете, не пишите в колбэке ещё один набор логов ошибок и тем более не меняйте тело ответа.

```typescript
app.on('error', (err, ctx) => {
  metrics.increment('http_error', {
    path: ctx.request.pathname,
    status: String(err.statusCode),
  });
});
```

Замените `metrics.increment` своей функцией счётчика.

::: warning
Не меняйте тело ответа в `app.on('error')`: к этому моменту ответ часто уже пишется. Единая JSON-форма ошибок на весь сайт — [formatError](/ru/web/errors); если успех и ошибка должны быть в одной обёртке, а внешний HTTP всегда 200 — [обёртка тела ответа](/ru/web/envelope).
:::

## app.on('exit')

После остановки фреймворк шлёт событие `exit` с аргументом `code`: чистое завершение — `0`; сбой хука остановки или освобождения сервисов — `1`. Фреймворк **не** вызывает за вас `process.exit`. Когда соединения, таймеры и освобождение сервисов закрыты, цикл событий опустеет, и процесс выйдет сам.

Если всё же слушаете, это уместно только в редких случаях, когда процесс нужно явно завершить по коду выхода. Не складывайте в колбэк бизнес-очистку: её место в логике освобождения Service.

```typescript
app.on('exit', (code) => {
  process.exit(code);
});
```

Если используете [clusterListen](/ru/advanced/cluster#clusterlisten), как выходят рабочие процессы — на той странице.

::: warning
По возможности не опирайтесь на прослушивание `exit` и принудительный `process.exit`. Если после Ctrl+C или `SIGTERM` процесс завис, значит ещё не закончилась логика или дескрипторы (не закрытая база / Redis, неочищенный `setInterval` и т.п.). Сначала проверьте эти шаги освобождения.
:::

Как разнести интерфейсы по файлам и зарегистрировать GET / POST, дальше смотрите [маршруты API](/ru/web/router).
