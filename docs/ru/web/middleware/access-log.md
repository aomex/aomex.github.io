---
outline: deep
---

# Журнал доступа

Хотите в приложении видеть «кто вызвал какой маршрут и сколько это заняло»? Используйте `httpAccessLog()` из `@aomex/access-log`. По завершении запроса пишется одна строка.

**В проде в первую очередь используйте Nginx `access_log`** (или встроенный лог шлюза). Пакет подходит для локальной разработки, когда нет обратного прокси, и когда в строку нужны **userId / tenant / traceId** — поля, доступные только после входа в Node.

```bash
pnpm add @aomex/access-log
```

## До routers

Ставьте `httpAccessLog()` **перед** `routers`. После полного прохода цепочки middleware пишется строка; 404 и ошибки валидации 422 тоже попадают. Если повесить слишком поздно, длительность и ранние выходы не совпадут с желаемым «аудитом всего сайта».

```typescript
import { httpAccessLog } from '@aomex/access-log';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    httpAccessLog(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

Без опций строки идут в консоль примерно в combined-стиле: ip, method, url, statusCode, duration, contentLength. Для локального прямого доступа этого достаточно; чтобы искать медленные маршруты, добавьте [время ответа](/ru/web/middleware/response-time).

::: warning
Если повесить **после** routers, длительность всей цепочки и ранние 404 могут не совпасть с «аудитом всего сайта».
:::

## Формат и запись в файл

Чтобы выровнять порядок полей под ELK / Loki или писать в файл, используйте `format` + `transports`. `format` лучше собирать из `HttpAccessLogToken`, а не вручную набирать плейсхолдеры — их легко опечатать.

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
    HttpAccessLogToken.contentType,
  ].join(' '),
  transports: [new FileTransport({ file: './logs/access.log' })], // [!code highlight]
});
```

Если уже есть Nginx или нужно временно отключить журнал доступа на уровне приложения, не оставляйте вывод в консоль по умолчанию — достаточно одного из вариантов ниже (middleware сразу вызовет `next()`, строк не будет):

```typescript
httpAccessLog({ transports: [] });
```

```typescript
httpAccessLog({ disabled: true });
```

В проде с Nginx **сначала** шлюзовой `access_log`; слой приложения для записи на диск / отправки в коллектор включайте только ради своих token или когда прокси нет — и отделяйте от бизнес-логов.

## Добавить userId

Строка пишется **после** `await next()`, поэтому `ctx.auth` от внутренней авторизации обычно уже доступен. Через `customTokens` добавляйте бизнес-поля в `format`; колбэк получает полный `WebContext`.

```typescript
httpAccessLog({
  format: `${HttpAccessLogToken.method} ${HttpAccessLogToken.url} [userId] ${HttpAccessLogToken.statusCode}`,
  customTokens: { // [!code highlight]
    userId: (ctx) => {
      return String(ctx.auth?.bearer?.data?.userId ?? '-');
    },
  },
});
```

Часто сочетают с [временем ответа](/ru/web/middleware/response-time): заголовок `X-Response-Time` — для клиента / шлюза, duration в логе — для платформы сбора.

Журнал доступа подходит для просмотра трафика и задержек; **не** используйте его как единственный аудит чувствительных операций — оформление заказов, смена прав и т.п. пишите в бизнес-лог или таблицу аудита.

## Дальше

- Время в заголовке ответа: [Время ответа](/ru/web/middleware/response-time)
- Журнал доступа WebSocket (соединения / сообщения): [Журнал доступа (WebSocket)](/ru/websocket/access-log)
- Уровни / requestId: [Логгер](/ru/core/logger)