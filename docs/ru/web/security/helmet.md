---
outline: deep
---

# Безопасные заголовки Helmet

Для ответов браузеру — набор разумных HTTP security-заголовков (clickjacking, MIME-sniffing и т.д.). Чистый JSON API — по желанию; для H5, админки и док-сайта обычно вешают по умолчанию и ужесточают CSP под реальные ресурсы.

Основано на [helmet](https://github.com/helmetjs/helmet); опции совпадают с HelmetOptions, подробности в [документации helmet](https://helmetjs.github.io/).

```bash
pnpm add @aomex/helmet
```

## Полный набор по умолчанию в WebApp

Без аргументов `helmet()` добавляет набор заголовков upstream; для HTML, док-сайта и админки часто в `WebApp.mount`; только JSON API можно не подключать.

```typescript
import { helmet } from '@aomex/helmet';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    helmet(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

Вместе с [CORS](/ru/web/middleware/cors) оба — **до** routers; заголовки можно и на прокси, в приложении проще переключать по окружению.

Обычный WebMiddleware, без полей на ctx. В DevTools → Network в ответе будут `X-Content-Type-Options`, `X-Frame-Options` и др. (набор зависит от defaults и поднастроек).

## CSP и ветвление по окружению

С фронтенд-страницами ужесточите `contentSecurityPolicy` поверх дефолтов: whitelist CDN и скриптов. Если Swagger / ReDoc не стартуют из‑за inline, в dev или на маршрутах документации временно `contentSecurityPolicy: false`.

CSP в проде (скелет, подставьте свои ресурсы):

```typescript
helmet({
  contentSecurityPolicy: {
    // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      scriptSrc: ["'self'"],
    },
  },
});
```

Меньше трения локально, жёстче на проде:

```typescript
const security =
  process.env.NODE_ENV === 'production'
    ? helmet()
    : helmet({ contentSecurityPolicy: false }); // [!code highlight]

mount: [security, cors(), routers('./src/routers')];
```

| Среда                     | Рекомендация                                               |
| ------------------------ | ---------------------------------------------------------- |
| Прод (админка / H5)      | Включить, CSP по списку ресурсов фронта                    |
| Прод (только JSON)       | По желанию; если заголовки на шлюзе — можно не дублировать |
| Локально                 | Для док-сайта / Swagger — `contentSecurityPolicy: false`   |

Строгий CSP из шаблона без CDN/скриптов — белый экран и ошибки CSP в консоли. Отключить CSP в проде ради удобства расширяет поверхность inline. Helmet **не заменяет** [CORS](/ru/web/middleware/cors).

## Другие заголовки

Опции `helmet()` как у [helmet](https://helmetjs.github.io/). Для чистого JSON API можно отключить cross-origin isolation или ужесточить Referrer без смены CSP:

```typescript
// [!code focus:6]
helmet({
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  referrerPolicy: { policy: 'no-referrer' },
  xFrameOptions: { action: 'deny' },
});
```

Любой подпункт можно передать `false` и выключить целиком. Проверьте заголовки в Network.

## Дальше

- Кросс-домен: [CORS](/ru/web/middleware/cors)
- CSRF при cookie-логине: [CSRF](/ru/web/security/csrf)
- UI OpenAPI: [Swagger UI](/ru/openapi/swagger-ui), [Redoc UI](/ru/openapi/redoc-ui)
- Где вешать middleware: [Middleware](/ru/core/middleware)