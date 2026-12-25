---
outline: deep
---

# Сжатие ответов

Для крупного JSON и отчётных API — gzip / br / zstd и т.д., если клиент прислал `Accept-Encoding`, чтобы снизить трафик.

**В проде сжатие лучше на Nginx (или CDN)** — меньше CPU в Node, проще рядом со статикой и TLS. В приложении вешайте `@aomex/compress`, только если ходите напрямую в Node без прокси или шлюз не умеет нужное кодирование. Маленькие ответы и уже сжатые ресурсы (картинки, видео) пропускайте — иначе CPU впустую.

```bash
pnpm add @aomex/compress
```

## На весь WebApp

Убедитесь, что на границе **нет** второго сжатия того же ответа, затем добавьте `compress()` в `WebApp.mount`. Сжатие после `await next()` по `Accept-Encoding`; в action по-прежнему `ctx.send`, без проверок gzip вручную.

```typescript
import { compress } from '@aomex/compress';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    compress(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

`compress()` принимает CompressProps: на маршруте можно принудительно вкл/выкл через `ctx.needCompress` (поле появится после подключения). В ответе будет `Content-Encoding`; потоковые типы вроде `text/event-stream` обычно пропускаются, чтобы не буферить весь поток. По умолчанию тип смотрит compressible (включая `application/octet-stream`) — бинарную раздачу на octet-stream без сжатия отключите через `filter` ниже или `ctx.needCompress = false`.

Типичный порядок mount: журнал доступа / время ответа → compress → маршруты (сжатию нужен финальный body). Приоритет алгоритмов, если клиент поддерживает всё: **zstd → br → gzip → deflate**.

## Порог для больших списков

По умолчанию body меньше ~`1024` байт не сжимается. Для экспорта и длинных списков поднимите `threshold`, например `'4kb'`; число без единицы — байты.

```typescript
compress({ threshold: '4kb' }); // [!code highlight]
```

Только gzip, без Brotli (экономия CPU или br на edge):

```typescript
compress({
  threshold: '4kb',
  br: false, // [!code highlight]
  zstd: false,
});
```

Только JSON, без картинок — **`filter`** (аргумент — строка Content-Type). На одном маршруте `ctx.needCompress` перекрывает filter:

```typescript
compress({
  threshold: '2kb',
  filter: (contentType) => {
    // [!code highlight]
    return contentType.includes('json') || contentType.startsWith('text/');
  },
});
```

## SSE: сжатие обязательно выключить

Если забыть выключить сжатие на потоке, буферизация сломает realtime. В action установите `ctx.needCompress = false`:

```typescript
router.get('/events', {
  action: async (ctx) => {
    ctx.needCompress = false; // [!code highlight]
    ctx.send(sseStream);
  },
});
```

| Среда              | Рекомендация                                                |
| ------------------ | ----------------------------------------------------------- |
| Локально → Node    | Можно `compress()` и смотреть размер                        |
| Прод с Nginx / CDN | **Сжатие на границе**; в приложении не дублировать          |
| Edge не сжимает    | Тогда `compress()` в приложении и отключите модуль на шлюзе |

::: tip
В Nginx часто `gzip on;` (и при необходимости Brotli). Выберите **одно** место — шлюз или приложение.
:::

::: warning
Двойное сжатие (шлюз + приложение) редко уменьшает размер, зато растут задержка и CPU.
:::

С [ETag](/ru/web/middleware/etag) проверьте порядок и реальные запросы на 304 и размер.

## Дальше

- Условное кэширование: [ETag](/ru/web/middleware/etag)
- Предсжатая статика: [Статические файлы](/ru/web/middleware/serve-static)
- Время в заголовке: [Время ответа](/ru/web/middleware/response-time)
