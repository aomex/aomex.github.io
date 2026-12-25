---
outline: deep
---

# Статические ресурсы

Каталог на диске (dist, public, архивы) отдаётся по HTTP; при промахе — `next()` к API. Только указанный `root`, не корень проекта и не `node_modules`.

```bash
pnpm add @aomex/serve-static
```

## Перед маршрутами

Статика **до** бизнес-роутов: сначала файл, потом API. `root` обязателен.

```typescript
import { serveStatic } from '@aomex/serve-static';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    serveStatic({ root: './public' }), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

Обычный WebMiddleware: файл найден — отдача; иначе дальше. Traversal, `..`, NUL, dotfiles — отказ (внутри пакета).

::: warning
`root: '.'` или каталог с `node_modules` — риск утечки путей.
:::

Для каталога по умолчанию **`index.html`**; другое имя — **`indexFile`**; без индекса — `false`:

```typescript
serveStatic({
  root: './public',
  indexFile: 'app.html', // [!code highlight]
});
```

```typescript
serveStatic({
  root: './downloads',
  indexFile: false, // [!code highlight]
});
```

Если в сборке есть `file.js.br` / `file.js.gz`, **`useCompressedFile`** по умолчанию `true` — при совпадении `Accept-Encoding` отдаётся предсжатый файл. Edge уже сжимает или файлов нет — выключите:

```typescript
serveStatic({
  root: './dist',
  useCompressedFile: false, // [!code highlight]
});
```

## Долгий кэш для chunk с hash

JS/CSS с content hash — длинный `cacheControl`; `index.html` не ставьте `immutable` — пользователи застрянут на старой оболочке.

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    // [!code highlight]
    maxAge: 86_400_000,
    immutable: true,
  },
});
```

По умолчанию `maxAge: 0`. HTML — каждый раз revalidate через **`noCache`**:

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    noCache: true, // [!code highlight]
  },
});
```

## Префикс URL ≠ путь на диске

CDN отдаёт `/assets/...` из `./dist` — `formatPath` срежет префикс:

```typescript
serveStatic({
  root: './dist',
  formatPath: (pathname) => {
    // [!code highlight]
    const trimmed = pathname.replace(/^\/assets/, '');
    return trimmed || '/';
  },
});
```

## API + SPA fallback

Deep link в SPA: после routers отдать `index.html`. `send` из того же пакета.

```typescript
import { middleware } from '@aomex/common';
import { send, serveStatic } from '@aomex/serve-static';

mount: [
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
  middleware.web(async (ctx) => {
    const ok = await send(ctx, {
      root: './dist',
      formatPath: () => {
        // [!code highlight]
        return '/index.html';
      },
    });
    if (!ok) {
      ctx.throw(404);
    }
  }),
];
```

| Среда | Рекомендация                                                  |
| ---- | ------------------------------------------------------------- |
| Прод | Большой трафик — CDN/Nginx; Node — запасной или внутренняя сеть |
| Локально | `serveStatic` на артефакт Vite                        |

## Дальше

- Условный кэш: [ETag](/ru/web/middleware/etag)
- Сжатие: [Compress](/ru/web/middleware/compress)
- Сборка WebApp: [Точка входа](/ru/web/)