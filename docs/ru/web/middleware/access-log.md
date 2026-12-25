---
outline: deep
---

# Access log

После выкладки API нужно знать: какой IP ударил в какой путь, какой статус вернулся, сколько это заняло. Такая запись «одна строка на HTTP-запрос» и есть access log. [`access_log`](https://nginx.org/en/docs/http/ngx_http_log_module.html) у Nginx делает то же самое; middleware в приложении берите, когда впереди нет reverse proxy, или когда в логе нужны поля, которые видны только внутри Node (id пользователя, тенант).

`httpAccessLog()` из `@aomex/access-log` пишет одну строку после окончания каждого HTTP-запроса. Эта страница только про HTTP. У вас уже есть работающее [Web-приложение](/ru/web/), в `src/web.ts` уже есть `logger`, и хотя бы один маршрут, чтобы сверять путь. В проде, если впереди уже Nginx / шлюз, в первую очередь смотрите access log на краю.

В корне проекта выполните:

```bash
pnpm add @aomex/access-log
```

Для записи в файл ещё нужен уже стоящий в проекте `@aomex/logger` (скаффолд обычно его уже поставил). Если `import { FileTransport } from '@aomex/logger'` не находит пакет, выполните `pnpm add @aomex/logger`.

## Повесьте перед маршрутами — в терминале должна появиться строка

Поставьте `httpAccessLog()` **перед** `routers`. Строка пишется после того, как остальная логика запроса закончилась, включая 404 и 422 валидации. Слишком поздно — часть ранних выходов не попадёт в лог, а длительность не совпадёт с тем «весь сайт», который вы хотели видеть.

```typescript
// src/web.ts
import { httpAccessLog } from '@aomex/access-log';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    httpAccessLog(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Без опций логи идут в **консоль текущего процесса**. В одной строке по порядку: IP, метод, путь, статус, длительность, размер ответа. После `pnpm start` в корне проекта ударьте реальный маршрут:

```bash
curl -s http://localhost:3000/users
```

В терминале, где крутится `src/web.ts`, должно появиться примерно:

```text
::ffff:127.0.0.1 GET /users 200 12ms 48b
```

Цифры меняются. Цвет статуса разный: 2xx ближе к зелёному, 4xx — к жёлтому, 5xx — к красному. Путь в терминале может быть серым. В файлах и у сборщиков считайте это обычным текстом.

Нарочно запросите несуществующий путь: строка всё равно должна появиться, статус 404. Если терминал молчит, сначала проверьте, не повесили ли middleware после `routers`, или не выключили ли логи (`disabled` ниже).

Если повесить **после** `routers`, многие запросы уже закончились, access log middleware не доходит до хода, и терминал тих, будто пакет не ставили.

Access log подходит смотреть трафик и длительность. Это **не** единственный аудит оформления заказа или смены прав. Для таких действий всё равно нужны бизнес-логи или таблица аудита, см. [логи](/ru/core/logger).

## Какие поля в строке: `format`

`format` — шаблон этой строки. По умолчанию он эквивалентен:

```text
[ip] [method] [url] [statusCode] [duration] [contentLength]
```

Имена в квадратных скобках заменяются реальными значениями текущего запроса. Собирайте их через `HttpAccessLogToken`, чтобы не ошибиться в скобках или имени.

| Token | Что попадает в лог |
| --- | --- |
| `HttpAccessLogToken.ip` | IP клиента |
| `HttpAccessLogToken.method` | HTTP-метод, например `GET` |
| `HttpAccessLogToken.url` | Путь (включая query string) |
| `HttpAccessLogToken.statusCode` | Код статуса |
| `HttpAccessLogToken.duration` | Время обработки |
| `HttpAccessLogToken.contentLength` | Размер ответа |
| `HttpAccessLogToken.contentType` | Content-Type ответа |

Меняйте `format`, когда прод должен совпасть с порядком полей сборщика, или когда хотите видеть Content-Type. Без настройки локально хватает строки по умолчанию.

```typescript
// src/web.ts
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
    HttpAccessLogToken.contentType, // [!code highlight]
  ].join(' '),
}),
```

Снова `curl`: строка должна заканчиваться типом вроде `application/json`, а не размером по умолчанию. Если в `format` есть своё имя (например `[userId]` в следующем разделе), а в `customTokens` нет функции с тем же именем, квадратные скобки останутся в логе как есть.

## Писать в файл: `transports`

`transports` решает, куда уходит строка. Каждый элемент — экземпляр выхода из `@aomex/logger`, а не форма `{ transport, level }`, как при `new Logger`.

- По умолчанию: один консольный выход. Локально без опций логи видны в терминале, который запустил приложение.
- Меняйте, когда нужна запись на диск, отдельный файл от бизнес-логов или передача сборщику.
- Пустой массив `[]`: ничего не пишется, это выключение. Берите это или `disabled` ниже, когда впереди уже Nginx и приложение не должно писать ещё раз.

Пишите в отдельный файл access log:

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';
import { FileTransport } from '@aomex/logger';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
  ].join(' '),
  transports: [new FileTransport({ file: './logs/access.log' })], // [!code focus:2]
}),
```

После нескольких запросов откройте `logs/access.log` в корне проекта: строки того же формата должны быть на месте. Если каталога нет, файловый выход попробует его создать. Неверный путь или нет права на запись — запрос всё ещё может пройти, но файл останется пустым; смотрите логи ошибок.

Можно отдать сразу в несколько выходов, например консоль и файл:

```typescript
import { ConsoleTransport, FileTransport } from '@aomex/logger';

httpAccessLog({
  transports: [ // [!code focus:4]
    new ConsoleTransport(),
    new FileTransport({ file: './logs/access.log' }),
  ],
}),
```

Выключение пустым массивом:

```typescript
httpAccessLog({
  transports: [],
}),
```

Когда в проде есть Nginx, **в первую очередь** берите `access_log` шлюза. Файлы в приложении включайте, только если нужны свои поля или впереди нет reverse proxy, и держите их в другом файле, чем бизнес-логи, чтобы поиск не смешивал. Другие варианты файлового выхода — в [логах](/ru/core/logger).

## Выключить весь слой: `disabled`

Когда `disabled` равен `true`, middleware пропускает запрос дальше и не пишет access log.

- По умолчанию: `false`.
- Нужен в тестах или когда при отладке хотите ненадолго замолчать и не удалять строку из `mount`.
- Эффект тот же, что у `transports: []`: логов нет. Выберите одно.

```typescript
httpAccessLog({
  disabled: true,
}),
```

Снова `curl`: в терминале не должно появиться новой строки access log. Бизнес-API по-прежнему должны отвечать как обычно. Если хотите выключать по окружению, используйте `process.env` через скобки, например `disabled: process.env['NODE_ENV'] === 'test'`.

## Добавить бизнес-поля: `customTokens`

В строке по умолчанию нет id пользователя. Лог пишется после того, как отработали более поздние middleware и маршруты, поэтому если проверка, стоящая глубже, уже записала личность в `ctx`, здесь её можно прочитать.

`customTokens` — это «имя → функция». Функция получает полный `ctx` и должна вернуть строку (можно `async`). В `format` то же имя пишите в квадратных скобках: функция `userId` в шаблоне становится `[userId]`.

Сначала настройте [аутентификацию](/ru/web/auth/) и держите auth middleware **внутри** access log (глобальный access log снаружи, `authenticate` на маршруте позже). У публичных API без входа пишите заполнитель вроде `-`, чтобы в логе не было `undefined`.

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: `${HttpAccessLogToken.method} ${HttpAccessLogToken.url} [userId] ${HttpAccessLogToken.statusCode}`,
  customTokens: { // [!code focus:6]
    userId: (ctx) => {
      const data = ctx.auth?.bearer?.data as { id?: number } | undefined;
      return String(data?.id ?? '-');
    },
  },
}),
```

С валидным Bearer ударьте приватный API: в логе должен быть числовой id. Публичный API без token должен показать `-`. Форма `ctx.auth.bearer.data` — это то, что вы возвращаете из `onLoaded` стратегии; замените `id` выше на имя своего поля.

Из своей функции не возвращайте объект. Нужно несколько бизнес-полей — напишите несколько token, каждый возвращает строку.

Часто вместе с [временем ответа](/ru/web/middleware/response-time): `X-Response-Time` в ответе — для браузера и шлюза, `duration` в логе — для агрегации у сборщика. Логи соединений и сообщений realtime-каналов — на странице [Access log (WebSocket)](/ru/websocket/access-log), не смешивайте две записи в одной точке входа.
