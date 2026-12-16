---
outline: deep
---

# Вход Web-приложения

Поднять HTTP-сервис: заполни обязательные поля в `new WebApp`, подключи маршруты через `routers('./src/routers')`. На этой странице — только **конфигурация уровня приложения**: что делает каждое поле и вложенные свойства, когда менять, что будет при ошибке. Как в маршруте вызывать `send` / `throw` / `redirect`, см. [ограничение ответа](/ru/web/response).

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')], // [!code highlight]
});

app.listen(3000, () => {
  console.log('HTTP server started');
});

declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

Пропуск **logger, language, proxyIP** в `new WebApp({ ... })` — сразу ошибка компиляции. `mount`, `shutdown`, `body`, `envelope` необязательны: без них — дефолты фреймворка или пустая очередь. Бизнес-сервисы: [сервисный слой](/ru/core/service).

::: warning
Если в глобальном `mount` через `middleware.web` повесили поля на `ctx`, а `declare module` выше не написали — в рантайме значения есть, в типах нет, в бизнес-коде придётся везде писать `as`.
:::

```bash
node --import tsx/esm --watch src/web.ts
```

Открой в браузере [http://localhost:3000](http://localhost:3000). Команду запуска лучше положить в `package.json` scripts, чтобы команда пользовалась `pnpm start`.

Все поля ниже настраиваются в `new WebApp({ ... })`. Маршруты отвечают за «что делать на пути»; здесь — «как крутится весь сайт».

## logger

`logger` — экземпляр [`Logger`](/ru/core/logger) (`new Logger({ transports })`). В коде — `import { logger } from '@/services/logger.service'`; `ctx.logger` — **та же ссылка**, для сторонних и внутренних middleware.

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
});
```

Подключение к транспортам — ленивое при первой записи; при остановке App уничтожается через внутренний жизненный цикл. Непойманные исключения **по умолчанию** тоже пишутся в этот logger (обычно **не** нужно слушать [app.on('error')](#apponerror) только ради логов). Кэш — [`Caching`](/ru/core/cache).

## language

Язык **сообщений при ошибках `body()` / `query()` и встроенных подсказок фреймворка**. Это не locale Ant Design / Day.js и не бизнес-переводы — бизнес-i18n см. [продвинутую i18n](/ru/advanced/i18n).

В объекте такие вложенные свойства:

| Свойство   | Когда нужно               | Назначение                                                     |
| ---------- | ------------------------- | -------------------------------------------------------------- |
| `mode`     | обязательно               | `'fixed'` — один язык на весь сайт; `'dynamic'` — по заголовку |
| `language` | только `fixed`            | код языка (например `zh-CN`)                                   |
| `header`   | только `dynamic`, необяз. | какой заголовок читать; по умолчанию `accept-language`         |
| `fallback` | только `dynamic`, обяз.   | если заголовка нет или язык неизвестен                         |

Коды с дефисом: `zh-CN`, `en-US` (не `zh_CN`). Алиасы вроде `zh_CN`, `zh-cn` нормализуются к каноническому коду.

### mode: 'fixed'

Внутренняя админка, одноязычный SaaS — заголовки не читать. Обязательно укажи `language`, без `header` / `fallback`.

```typescript
language: {
  mode: 'fixed', // [!code highlight]
  language: 'zh-CN',
},
```

### mode: 'dynamic'

Публичный API для разных клиентов, согласование по запросу. Обязателен `fallback`; `header` можно опустить (по умолчанию `accept-language`).

`header` задаёт, откуда брать язык и как разбирать:

| `header`                     | Разбор                                 | Когда использовать            |
| ---------------------------- | -------------------------------------- | ----------------------------- |
| `'accept-language'` (дефолт) | сортировка по `q` (RFC)                | браузеры, стандартные клиенты |
| `'x-language'` и свой        | через запятую, `q` обычно игнорируется | свой заголовок приложения     |

По Accept-Language:

```typescript
language: {
  mode: 'dynamic', // [!code highlight]
  header: 'accept-language',
  fallback: 'zh-CN', // [!code highlight]
},
```

Свой заголовок:

```typescript
language: {
  mode: 'dynamic',
  header: 'x-language', // [!code highlight]
  fallback: 'zh-CN',
},
```

Проверка:

```bash
curl -H 'Accept-Language: en-US' http://localhost:3000/users
```

::: warning
Не выставляй язык в позднем middleware — к тому моменту `body()` / `query()` могли уже отдать ошибку на языке по умолчанию; тексты фреймворка покрывает только `WebApp.language`. В Console можно только зашить строки — [вход Console](/ru/console/#language).
:::

## proxyIP

Заполняет `ctx.request.ip`. Rate limit, риск-контроль, аудит читают это поле — ошибка конфигурации значит «не того человека».

| Свойство | Когда нужно             | Назначение                                                                        |
| -------- | ----------------------- | --------------------------------------------------------------------------------- |
| `mode`   | обязательно             | `'detect'` — типичные proxy-заголовки; `'specify'` — строго по заголовку и `hops` |
| `header` | только `specify`, обяз. | какой заголовок с IP прокси                                                       |
| `hops`   | только `specify`, обяз. | число reverse proxy перед приложением (какой сегмент из заголовка брать)          |

### mode: 'detect'

Локально `tsx`, unit-тесты; неясно, есть ли reverse proxy — сначала завести. Фреймворк смотрит `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP` и т.п. — **клиент может подделать**, только для dev / тестов.

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
В публичном проде не оставляй надолго `detect`: клиент подделывает типичные заголовки, лимиты и аудит ошибутся. На проде — `specify` и доверие только заголовкам своего прокси.
:::

### mode: 'specify'

Для публичного прода. Обязательны и `header`, и `hops`.

Частые значения `header`:

| `header`                                                  | Откуда обычно                                                     |
| --------------------------------------------------------- | ----------------------------------------------------------------- |
| `x-forwarded-for`                                         | Nginx / Caddy дописывает (самый частый)                           |
| `x-real-ip`                                               | прокси перезаписывает (`proxy_set_header X-Real-IP $remote_addr`) |
| `cf-connecting-ip`                                        | Cloudflare orange cloud, реальный IP клиента                      |
| `forwarded` / `true-client-ip` / `fastly-client-ip` и др. | другие CDN / платформы                                            |

Можно указать свой заголовок от вашего прокси.

`hops` — число reverse proxy перед Node, должно совпадать с топологией:

| `hops` | Смысл                                                                                               |
| ------ | --------------------------------------------------------------------------------------------------- |
| `0`    | игнор proxy-заголовков, `request.ip` = `socket.remoteAddress` (напрямую; за прокси часто IP прокси) |
| `1`    | один Nginx / Caddy дописывает `X-Forwarded-For`                                                     |
| `2`    | CDN и свой Nginx, оба дописывают                                                                    |

Берётся **n** сегментов справа из заголовка, затем крайний слева валидный IP — защита от подделки слева. Неверный `hops` даёт внутренний адрес предыдущего hop или узел CDN — поедут алерты вроде «вход с другого региона».

```typescript
proxyIP: {
  mode: 'specify', // [!code highlight]
  header: 'x-forwarded-for', // [!code highlight]
  hops: 1, // [!code highlight]
},
```

Сверка с топологией:

| Топология                      | Настройка                                 |
| ------------------------------ | ----------------------------------------- |
| Node напрямую в сеть / dev     | `detect` или `specify` с `hops: 0`        |
| Один Nginx → Node              | `specify` + `x-forwarded-for`, `hops: 1`  |
| CDN + свой Nginx               | `x-forwarded-for`, `hops: 2` (по факту)   |
| Только Cloudflare orange cloud | `specify` + `cf-connecting-ip`, `hops: 1` |

```typescript
proxyIP: {
  mode: 'specify',
  header: 'cf-connecting-ip', // [!code highlight]
  hops: 1,
},
```

## mount

`mount` — глобальная очередь middleware: каждый запрос идёт по массиву в порядке (луковица, до и после `await next()`). CORS, auth на весь сайт, access log и интерфейсы из `routers('./src/routers')` — сюда.

Каждый элемент — токен middleware: `middleware.web(...)`, `formatError(...)`, `routers(...)` и т.д. **Порядок важен** — кто раньше в массиве, тот раньше входит и позже выходит; обычно auth / логи в начале, `routers(...)` ближе к концу.

Логику только для группы URL — в [Router](/ru/web/router) или mount одного маршрута, не всё в WebApp.

```typescript
import { middleware } from '@aomex/common';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:9]
    middleware.web(async (ctx, next) => {
      // [!code highlight]
      const start = Date.now();
      await next();
      const cost = Date.now() - start;
      const { method, url } = ctx.request;
      logger.info(`${method} ${url} ${cost}ms`);
    }),
    routers('./src/routers'),
  ],
});
```

После того как глобальный middleware повесил поля на `ctx` (например `ctx.tenant`), в entry обязательно допиши `declare module '@aomex/web' { namespace WebApp { interface Props ... } }`, иначе типы в бизнес-коде их не увидят. Если на маршруте висит [response()](/ru/web/response), форма body в `ctx.send` / `ctx.throw` сужается по объявлению.

Без `mount` — пустая очередь: процесс поднимется, маршрутов нет, в браузере сработает поведение «не найдено» по умолчанию.

## shutdown

На `SIGTERM` / `SIGINT` (например `docker stop`, Ctrl+C, rolling в K8s) WebApp делает **graceful shutdown**: хуки `onShutdown` параллельно с `server.close()` → по таймауту принудительный разрыв → уничтожение зарегистрированных мешков `combineServices` и `registerLifecycle` → событие **`exit`**. Когда ресурсы освобождены чисто, процесс должен **выйти сам**; **по возможности не** форсируй выход через `process.exit` в [app.on('exit')](#apponexit) — зависание значит, что какая-то логика ещё не закончилась.

| Свойство  | Обяз. | Назначение                                                            | По умолчанию |
| --------- | ----- | --------------------------------------------------------------------- | ------------ |
| `timeout` | нет   | лимит ожидания текущих запросов; по истечении — `closeAllConnections` | `5000` (мс)  |

`timeout` — только **число миллисекунд** (например `10_000`), не строка `'10s'`. Локально редко меняют; на проде с upload, long poll и медленными запросами увеличь под худший кейс.

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
});
```

Во время shutdown новые запросы не принимаются — балансировщик сначала снимает инстанс, потом шлёт сигнал. При подключённом WebSocket `WebsocketApp.attach` регистрирует хук shutdown и параллельно с `server.close` сливает соединения — отдельно вешать сигналы не нужно.

## body

Перед upload или большими JSON webhook проверь, хватает ли дефолта; иначе ужесточи или ослабь на уровне приложения. Это лимиты **парсинга тела на весь сайт**, отдельно от [body()](/ru/web/body) на маршруте.

| Свойство   | Назначение                                                    |
| ---------- | ------------------------------------------------------------- |
| `payload`  | не-файловое тело (JSON / urlencoded / text); целиком в память |
| `formData` | лимиты для `multipart/form-data`                              |

Оба необязательны; без них — дефолты ниже.

### payload

Content-Type: `application/json`, `application/*+json`, `application/csp-report`, `application/x-www-form-urlencoded`, `text/*`.

| Свойство  | Назначение                               | Дефолт  | При превышении |
| --------- | ---------------------------------------- | ------- | -------------- |
| `maxSize` | максимум размера тела; байты или `'2mb'` | `'2mb'` | HTTP **413**   |

```typescript
body: {
  payload: {
    maxSize: '1mb', // [!code highlight]
  },
},
```

::: tip
Перед открытым webhook или большим JSON смотри квоту по умолчанию: тело целиком в памяти, превышение — **413**, это не **422** валидации полей; часто мало менять только маршрут без `body.payload` на уровне app.
:::

### formData

Multipart upload. Если на маршруте `body()` объявляет файлы, действует **более строгий** из лимитов здесь и на маршруте. Подробнее — [загрузка файлов](/ru/web/attach).

| Свойство      | Назначение                                         | Дефолт                   |
| ------------- | -------------------------------------------------- | ------------------------ |
| `maxFileSize` | максимум размера одного файла (байты или `'20mb'`) | `50mb` (`52428800` байт) |
| `maxFiles`    | максимум файлов в одном запросе                    | `10`                     |
| `maxFields`   | суммарный лимит текстовых и файловых полей         | `100`                    |

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: {
    // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb', // [!code highlight]
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

## envelope

Когда успех и ошибка должны иметь **одну JSON-оболочку**, внешний HTTP всегда **200** (реальный код в body) — настрой `envelope` в `new WebApp`. В маршрутах по-прежнему `send` / `throw`, оболочка накладывается перед записью.

| Свойство      | Обяз. | Назначение                                                              |
| ------------- | ----- | ----------------------------------------------------------------------- |
| `content`     | да    | дерево структуры: встроенные слоты / `envelope.slot` для итогового JSON |
| `description` | нет   | текст для OpenAPI                                                       |

Листья `content` — только встроенные слоты или `envelope.slot`, можно вкладывать обычные объекты; не пиши сразу `rule.string()` — нет источника значений в рантайме.

| Встроенный слот       | В рантайме                                                |
| --------------------- | --------------------------------------------------------- |
| `envelope.success`    | был ли исходный код `< 400`                               |
| `envelope.payload`    | body до оболочки                                          |
| `envelope.statusCode` | HTTP-код до оболочки (снаружи после записи всё равно 200) |

Имя поля `data`, `result` или `payload` — на твой выбор: повесь слот на нужный ключ. Часто вместе с [formatError](/ru/web/errors). Голый ответ для отдельного статуса — `response({ skipEnvelope: true })`. Полные правила (свой slot, автопропуск редиректа / 204 / SSE и т.д.) — [обёртка ответа](/ru/web/envelope).

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  envelope: {
    // [!code focus:9]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
    description:
      'Единая бизнес-оболочка: success — успех/ошибка, statusCode — прикладной код, data — полезная нагрузка',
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

После `envelope` фреймворк сам вставляет оболочку во внешнее кольцо глобального middleware (генерация OpenAPI тоже сводится к оболочке с 200). Отдельный mount для оболочки писать не нужно.

## listen, http, https

`listen` реально биндит HTTP к порту; без вызова снаружи доступен только объект App. `app.listen(port)` эквивалентно `app.http({}).listen(port)`, plain HTTP.

`http(options)` / `https(options)` создают Node `http.Server` / `https.Server` (ещё без listen). `options` как в нативном Node; фреймворк подставляет свой `IncomingMessage` / `ServerResponse` — их переопределять не нужно и не стоит.

Часто меняют:

| Метод   | Типичные опции             | Назначение                                 |
| ------- | -------------------------- | ------------------------------------------ |
| `http`  | `keepAliveTimeout` и др.   | keep-alive, таймауты (мс, как в доке Node) |
| `https` | `key`, `cert` (или `pfx`…) | TLS; без них HTTPS не поднимется           |

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

Если в том же процессе нужен WebSocket или свой контроль над `Server` — сначала `app.http({})`, потом `listen` (см. [вход WebSocket](/ru/websocket/)).

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({
    key: fs.readFileSync(path.resolve('ca', 'cert.key')), // [!code highlight]
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

На проде TLS чаще на Nginx / Caddy с прокси на Node HTTP — настрой `proxyIP` точно.

Повторные вызовы `http()` / `https()` создают несколько Server с общим shutdown по сигналам; зарегистрированные services / lifecycle уничтожаются при закрытии последнего Server. Масштаб — **один из** `pm2-runtime` / `clusterListen` / replicas: [кластер и масштаб](/ru/advanced/cluster).

## app.on('error')

Непойманные в action / middleware исключения — фреймворк делает `emit('error', err, ctx)` и **по умолчанию** решает по `expose`, писать ли `logger.error` (публичные 4xx с `expose: true` не засоряют лог). Повседневная наблюдаемость — через переданный [logger](/ru/core/logger) и его транспорты (консоль, файл, SentryTransport и т.д.): **не** нужно слушать `error` ещё раз только ради отчётов.

Аргументы колбэка:

| Параметр | Смысл                                                           |
| -------- | --------------------------------------------------------------- |
| `err`    | непойманный `HttpError` (`statusCode`, `expose`, `code` и т.д.) |
| `ctx`    | контекст текущего запроса (path, headers и т.п.)                |

Когда слушать: нужны **побочные эффекты вне логов** (метрики по пути, счётчики circuit breaker). На большинстве entry можно не писать; если слушаешь — не дублируй «логирование ошибок» вручную и тем более не меняй тело ответа.

::: warning
**Не меняй тело ответа здесь** — обычно уже поздно, легко конфликтовать с отправленным ответом. Единый JSON ошибок — [formatError](/ru/web/errors); одна оболочка success/ошибка с внешним HTTP 200 — [обёртка ответа](/ru/web/envelope).
:::

## app.on('exit')

После завершения shutdown фреймворк делает `emit('exit', code)`, но **не** вызывает за тебя `process.exit`. Когда цикл событий пуст (соединения, таймеры, `onDestroy` / `registerLifecycle` убраны), процесс **выйдет сам** — это нормальный путь.

Если всё же повесил слушатель, он уместен только в редких сценариях «нужно принудительно завершить процесс с кодом выхода»; не складывай бизнес-очистку в колбэк — очистка должна быть в Service `onDestroy` / `registerLifecycle`.

```typescript
app.on('exit', (code) => {
  // code: 0 при чистом завершении; 1 если onShutdown или destroy сервисов failed
  process.exit(code);
});
```

С [clusterListen](/ru/advanced/cluster#clusterlisten) соглашения по выходу workers — на той странице.

::: warning
**По возможности не** слушай `exit` и не форсируй `process.exit`. Если после Ctrl+C / `SIGTERM` процесс висит, значит ещё не закончилась логика или хендлы (незакрытый DB / Redis, живой `setInterval`, не дождались `onDestroy` сервиса). Сначала разбери жизненный цикл, а не маскируй это `process.exit`.
:::

## Дальше

- [Маршруты](/ru/web/router): URL и HTTP-глаголы по файлам; в action — `send` / `throw` / `redirect`
- [Ограничение ответа](/ru/web/response): коды и форма body, сужение типов и OpenAPI
- [query](/ru/web/query) / [params](/ru/web/params) / [body](/ru/web/body): тройка валидации входа
- [SSE](/ru/web/sse): `ctx.sse` / stream / reconnect
- [Формат ошибок](/ru/web/errors): JSON после `ctx.throw`
- [Обёртка ответа](/ru/web/envelope): единая JSON-оболочка, HTTP 200 снаружи
- [Кластер](/ru/advanced/cluster): один из `pm2-runtime` / `clusterListen` / replicas
