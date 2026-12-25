---
outline: deep
---

# ETag

Тег сущности для успешных GET/HEAD/QUERY: при `If-None-Match` и неизменном содержимом — **304**, экономия трафика. Подходит для полустатичных конфигов и версий; сильно персонализированные списки реже выигрывают.

```bash
pnpm add @aomex/etag
```

## На весь WebApp

В `WebApp.mount` повесьте `etag()` — успешные GET/HEAD/QUERY получат ETag; клиент с `If-None-Match` при совпадении получит 304. В action по-прежнему `ctx.send`.

```typescript
import { etag } from '@aomex/etag';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    etag(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

В action — `ctx.send(data)`; при совпадении и «свежести» middleware отдаст 304 с пустым телом.

Обычный WebMiddleware, без новых полей на ctx. Первый ответ с ETag; повтор с тем же `If-None-Match` → **304**. Уже есть заголовок Etag, не 2xx, не GET/HEAD/QUERY — обычно не переписывается.

::: tip
При глобальном [конверте ответа](/ru/web/envelope) оболочка меняет body и внешний статус на 200; фреймворк **снимает старый ETag**, чтобы хеш не относился к телу до оболочки. Для условного кэша убедитесь, что digest считается после оболочки, или используйте `skipEnvelope` на этом выходе.
:::

## Полустатичные API

Публичный конфиг, версия — достаточно повесить на весь сайт; в action как обычно читаете БД и `send`:

```typescript
router.get('/api/config', {
  action: async (ctx) => {
    ctx.send(await loadPublicConfig());
  },
});
```

Динамический JSON при семантической эквивалентности — слабая валидация (`weak: true`; по умолчанию строгая; `ReadStream` часто слабый). Сильно персональные «заказы пользователя» не обязаны быть на всём сайте.

```typescript
mount: [
  etag({ weak: true }), // [!code highlight]
  routers('./src/routers'),
],
```

## Статика и сжатие

Со статикой и compress ETag обычно **раньше**, чтобы digest соответствовал содержимому до финальной записи (проверяйте 304 и размер):

```typescript
mount: [
  etag(), // [!code highlight]
  compress(),
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
],
```

Локально, если 304 мешает отладке JSON — снимите middleware или жёсткое обновление; для условных запросов включите снова:

```typescript
mount: [
  ...(process.env.NODE_ENV === 'production' ? [etag()] : []),
  routers('./src/routers'),
],
```

| Среда | Рекомендация                                              |
| ---- | --------------------------------------------------------- |
| Прод | Статика и полустатичные API — да; персональный API — по ситуации |
| Локально | Если мешает 304 — выключите или hard refresh          |

Большой трафик можно отдать CDN; ETag в приложении — когда сами управляете семантикой 304. На каждый уникальный ответ при глобальном ETag — лишний CPU на digest.

## Дальше

- Сжатие: [Compress](/ru/web/middleware/compress)
- Каталог на диске: [Статические файлы](/ru/web/middleware/serve-static)
- Форма ответа: [Ограничение ответа](/ru/web/response)