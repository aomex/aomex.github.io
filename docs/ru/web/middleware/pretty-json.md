---
outline: deep
---

# Форматирование JSON

В разработке в браузере удобнее **JSON с отступами**, чем одна длинная строка. В проде по умолчанию выключайте — тело ответа сильно растёт (особенно на мобильных), публичному API не стоит раздувать body через query.

```bash
pnpm add @aomex/pretty-json
```

## На весь сайт в dev

`prettyJson()` после `await next()` превращает JSON-ответ в текст с отступами — в `WebApp.mount`. Локально включайте по окружению; в проде `enable: false`.

```typescript
import { prettyJson } from '@aomex/pretty-json';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:7]
    prettyJson({
      enable: process.env.NODE_ENV !== 'production', // [!code highlight]
      query: 'pretty',
    }),
    routers('./src/routers'),
  ],
});
```

Обычный WebMiddleware; на ctx новых полей нет. При Content-Type JSON тело становится `JSON.stringify(..., null, spaces)`; для объектного readable stream — потоковый stringify. По умолчанию `spaces: 2`; для 4 пробелов:

```typescript
prettyJson({
  enable: true,
  spaces: 4, // [!code highlight]
});
```

## В проде по запросу: только `?pretty`

Когда глобальное pretty в проде нельзя: `enable: false`, оставьте query — `/internal/debug/state?pretty` даст отступы. На публичных маршрутах не полагайтесь на это.

```typescript
prettyJson({
  enable: false,
  query: 'pretty', // [!code highlight]
});
```

| Среда | Рекомендация |
| --- | --- |
| Локально | `enable: true` или только `?pretty` |
| Прод | `enable: false`; публичные маршруты без раздувания через query |

Pretty на весь большой список может в разы увеличить тело; Postman тоже тормозит. С [Compress](/ru/web/middleware/compress) объём чуть сожмётся, но корень — удлинённое тело из‑за pretty.

## Дальше

- Форма JSON в API: [Ограничение ответа](/ru/web/response)
- Объём: [Compress](/ru/web/middleware/compress)
- UI документации в dev: [Swagger UI](/ru/openapi/swagger-ui)